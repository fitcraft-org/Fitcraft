import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { LeftoversInput, Meal, MealAnswersInput, MealPhotoInput, PhotoIssue, PreciseFoodEstimate } from '@fitcraft/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { AppError, badRequest, notFound, unavailable } from '../../common/errors';
import { type Database, InjectDb } from '../../db/db.module';
import { aiFoodEstimates, foods, healthProfiles } from '../../db/schema';
import { FoodService } from '../food/food.service';
import { FoodMatcher } from '../food/match';
import { displayName } from '../food/names';
import { composeEstimate, type EstimateFood, type StoredItem, type StoredMeal } from '../food/meal-estimate';
import { serverIssues } from '../food/photo-check';
import { judgePortion, type FoodPortionFacts } from '../food/portion';
import { buildQuestions, fatSaid, REF_FOODS, validAnswers, type QuestionItem, type RefFoodKey } from '../food/questions';
import { AiService } from './ai.service';
import type { MealRecognition } from './meal-prompt';
import { AI_PROVIDER, type AiProvider } from './provider';

/** A usual portion is used once it has been confirmed this many times and the photo is hard to read. */
const PERSONAL_MIN_TIMES = 2;
/** Range around a usual portion. */
const PERSONAL_SPREAD = 0.2;

/**
 * Precise meal photos: the AI recognises the foods and describes each
 * portion; FitCraft matches the foods (`FoodMatcher`), works out the grams
 * (`judgePortion`), uses the member's usual portion when the photo is
 * ambiguous, asks up to three tap questions and composes the estimate with
 * nutrients from the food database (`composeEstimate`). Nothing is saved to
 * the diary here: the member saves through `POST /food-entries`.
 */
@Injectable()
export class MealPhotoService {
  private readonly logger = new Logger('MealPhoto');

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider | null,
    private readonly ai: AiService,
    private readonly food: FoodService,
    private readonly matcher: FoodMatcher,
  ) {}

  async photo(userId: string, input: MealPhotoInput): Promise<PreciseFoodEstimate> {
    const provider = this.mealProvider();
    await this.ai.checkQuota(userId, 'food_photo');
    const [profile] = await this.db.select({ dietPref: healthProfiles.dietPref }).from(healthProfiles).where(eq(healthProfiles.userId, userId));

    let recognised: Awaited<ReturnType<NonNullable<AiProvider['recognizeMeal']>>>;
    try {
      recognised = await provider.recognizeMeal!({ images: input.images, note: input.note, dietPref: profile?.dietPref });
    } catch (err) {
      this.logger.error(`Meal recognition failed: ${(err as Error).message}`);
      throw unavailable('ai_failed', 'We could not analyse this meal right now. You can add it manually.');
    }
    await this.ai.recordUsage(userId, 'food_photo', recognised.usage.inputTokens, recognised.usage.outputTokens);

    const issues = input.images.flatMap((i) => serverIssues(i.base64));
    const stored = await this.build(recognised.result, { userId, meal: input.meal ?? null, input: 'photo', extraIssues: issues });
    const [row] = await this.db
      .insert(aiFoodEstimates)
      .values({ ownerId: userId, inputType: 'photo', model: recognised.usage.model, output: stored })
      .returning({ id: aiFoodEstimates.id });
    return this.compose(row!.id, stored);
  }

  /** Applies tap answers to an earlier estimate: no AI call, no quota. */
  async answers(userId: string, id: string, input: MealAnswersInput): Promise<PreciseFoodEstimate> {
    const stored = await this.own(userId, id);
    stored.answers = { ...stored.answers, ...validAnswers(stored.questions, input.answers) };
    await this.db.update(aiFoodEstimates).set({ output: stored }).where(eq(aiFoodEstimates.id, id));
    return this.compose(id, stored);
  }

  /** Scales an earlier estimate to what was eaten, from a photo of what is left (one AI call). */
  async leftovers(userId: string, id: string, input: LeftoversInput): Promise<PreciseFoodEstimate> {
    const stored = await this.own(userId, id);
    if (stored.notFood || !stored.items.length) throw badRequest('nothing_to_compare', 'This estimate has no foods to compare with');
    const provider = this.provider;
    if (!provider) throw unavailable('ai_unavailable', 'FitCraft AI is not available yet.');
    if (!provider.compareLeftovers) throw new AppError(HttpStatus.NOT_IMPLEMENTED, 'not_supported', 'Leftover photos are not available yet.');
    await this.ai.checkQuota(userId, 'food_photo');

    const current = await this.compose(id, { ...stored, eaten: null });
    let res: Awaited<ReturnType<NonNullable<AiProvider['compareLeftovers']>>>;
    try {
      res = await provider.compareLeftovers({ image: input.image, items: current.items.map((i) => ({ name: i.name, grams: i.estGrams })) });
    } catch (err) {
      this.logger.error(`Leftover comparison failed: ${(err as Error).message}`);
      throw unavailable('ai_failed', 'We could not compare the photos right now.');
    }
    await this.ai.recordUsage(userId, 'food_photo', res.usage.inputTokens, res.usage.outputTokens);
    if (res.result.notFood) throw badRequest('not_food', "We couldn't see the plate. Take a photo of what's left on it.");
    const left = new Map(res.result.left.map((l) => [l.index, l.fraction]));
    // An item the model didn't mention is taken as eaten.
    stored.eaten = stored.items.map((_, i) => Math.round((1 - (left.get(i) ?? 0)) * 100) / 100);
    await this.db.update(aiFoodEstimates).set({ output: stored }).where(eq(aiFoodEstimates.id, id));
    return this.compose(id, stored);
  }

  // ---------------------------------------------------------------- pipeline (also used by the eval harness)

  /**
   * From the model's description to a stored estimate: match each item,
   * judge its grams, use the member's usual portion when the photo is
   * ambiguous, and choose the questions.
   */
  async build(recognition: MealRecognition, o: { userId: string | null; meal: Meal | null; input: 'photo' | 'text'; extraIssues?: PhotoIssue[] }): Promise<StoredMeal> {
    const items: StoredItem[] = [];
    const matches = await Promise.all(recognition.items.map((it) => this.matcher.match(it.names, it.localName, it.kind, it.preparation)));
    const ids = [...new Set(matches.flatMap((m) => (m.foodId ? [m.foodId, ...m.alternatives] : m.alternatives)))];
    const byId = await this.foodsById(ids);
    const usual = o.userId ? await this.food.usualPortions(o.userId, matches.flatMap((m) => (m.foodId ? [m.foodId] : []))) : new Map();

    recognition.items.forEach((it, i) => {
      const m = matches[i]!;
      const food = m.foodId ? (byId.get(m.foodId) ?? null) : null;
      const facts: FoodPortionFacts | null = food
        ? { name: food.name, densityGPerMl: food.densityGPerMl ?? null, typicalPieceG: food.typicalPieceG ?? null, servingG: food.servingG ?? null, measures: food.measures }
        : null;
      const portion = judgePortion(
        { kind: it.kind, vessel: it.vessel, fill: it.fill, sizeVsPlate: it.sizeVsPlate, heightCm: it.heightCm, count: it.count, pieceSize: it.pieceSize, diameterCm: it.diameterCm, volumeMl: it.volumeMl, grams: it.grams, statedGrams: it.statedGrams ?? null, confidence: it.confidence },
        facts,
      );
      let grams = portion.grams;
      let basis = portion.basis;
      let personalDefault = false;
      const mine = m.foodId ? usual.get(m.foodId) : undefined;
      if (mine && mine.times >= PERSONAL_MIN_TIMES && portion.ambiguous && portion.method !== 'count' && portion.method !== 'stated') {
        const g = Math.round(mine.grams);
        grams = { low: Math.round(g * (1 - PERSONAL_SPREAD)), likely: g, high: Math.round(g * (1 + PERSONAL_SPREAD)) };
        basis = `your usual portion, about ${g} g`;
        personalDefault = true;
      }
      items.push({
        // A clean name for what members read; the database name stays on the matched food.
        name: displayName(it.names[0]!),
        localName: it.localName,
        preparation: it.preparation,
        kind: it.kind,
        names: it.names,
        foodId: m.foodId,
        matchScore: m.score,
        alternativeIds: m.alternatives,
        grams,
        basis,
        household: personalDefault ? null : portion.household,
        personalDefault,
        // A description can only tell the cooking fat in words; otherwise the model's level is a guess.
        fatLevel: o.input === 'text' && !fatSaid(`${it.names.join(' ')} ${it.preparation ?? ''}`) ? 'unknown' : it.fat,
        confidence: it.confidence,
      });
    });

    const refs = await this.refFoods();
    const qItems: QuestionItem[] = items.map((it, index) => {
      const f = it.foodId ? byId.get(it.foodId) : undefined;
      return {
        index,
        name: it.name,
        kind: it.kind,
        foodName: f?.name ?? null,
        dataSource: f?.dataSource ?? null,
        foodCategory: f?.category ?? null,
        preparation: it.preparation,
        fatLevel: it.fatLevel,
        grams: it.grams,
        confidence: it.confidence,
        kcal: f ? (f.per100g.kcal * it.grams.likely) / 100 : 0,
        sugarPer100: f?.per100g.sugarG ?? null,
      };
    });
    const notFood = recognition.notFood || recognition.items.length === 0;
    return {
      v: 2,
      input: o.input,
      meal: o.meal,
      notFood,
      items,
      photoIssues: [...new Set([...recognition.photo.issues, ...(o.extraIssues ?? [])])],
      questions: notFood ? [] : buildQuestions(qItems, new Set(refs.keys())),
      answers: {},
      eaten: null,
      recognition,
    };
  }

  /** The response for a stored estimate, with foods read fresh from the database. */
  async compose(id: string, stored: StoredMeal): Promise<PreciseFoodEstimate> {
    const ids = [...new Set(stored.items.flatMap((i) => [...(i.foodId ? [i.foodId] : []), ...i.alternativeIds]))];
    const [byId, refs] = await Promise.all([this.foodsById(ids), this.refFoods()]);
    return composeEstimate(id, stored, byId, refs);
  }

  // ---------------------------------------------------------------- internals

  private mealProvider(): AiProvider {
    if (!this.provider) throw unavailable('ai_unavailable', 'FitCraft AI is not available yet.');
    // The app falls back to /ai/food/estimate on 501.
    if (!this.provider.recognizeMeal) throw new AppError(HttpStatus.NOT_IMPLEMENTED, 'not_supported', 'Precise meal photos are not available yet.');
    return this.provider;
  }

  private async own(userId: string, id: string): Promise<StoredMeal> {
    const [row] = await this.db
      .select({ output: aiFoodEstimates.output })
      .from(aiFoodEstimates)
      .where(and(eq(aiFoodEstimates.id, id), eq(aiFoodEstimates.ownerId, userId)));
    const out = row?.output as StoredMeal | undefined;
    if (!out || out.v !== 2) throw notFound('Estimate');
    return out;
  }

  private async foodsById(ids: string[]): Promise<Map<string, EstimateFood & { densityGPerMl: number | null; typicalPieceG: number | null; servingG: number | null }>> {
    if (!ids.length) return new Map();
    const rows = await this.db.select().from(foods).where(inArray(foods.id, ids));
    const dtos = new Map((await this.food.withMeasures(rows)).map((f) => [f.id, f]));
    return new Map(
      rows.map((r) => [
        r.id,
        { ...dtos.get(r.id)!, dataSource: r.dataSource, sourceRef: r.sourceRef, category: r.category, densityGPerMl: r.densityGPerMl, typicalPieceG: r.typicalPieceG, servingG: r.servingG },
      ]),
    );
  }

  /** The reference foods answers use (oil, ghee, sugar, milks), when they are in the database. */
  private async refFoods(): Promise<Map<RefFoodKey, EstimateFood>> {
    const refs = Object.entries(REF_FOODS) as [RefFoodKey, string][];
    const rows = await this.db.select().from(foods).where(inArray(foods.sourceRef, refs.map(([, r]) => r)));
    const dtos = new Map((await this.food.withMeasures(rows)).map((f) => [f.id, f]));
    const out = new Map<RefFoodKey, EstimateFood>();
    for (const [key, ref] of refs) {
      const row = rows.find((r) => r.sourceRef === ref);
      if (row) out.set(key, { ...dtos.get(row.id)!, dataSource: row.dataSource, sourceRef: row.sourceRef });
    }
    return out;
  }
}
