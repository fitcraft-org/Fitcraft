import { Injectable } from '@nestjs/common';
import {
  addDays,
  localDateOf,
  MEALS,
  type CreateFoodEntryInput,
  type DaySummary,
  type Food,
  type FoodEntry,
  type Meal,
  type UpdateFoodEntryInput,
  type UsualMeal,
  type WaterLogInput,
} from '@fitcraft/shared';
import { nutrientsForGrams, sumNutrients } from '@fitcraft/nutrition';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { badRequest, notFound } from '../../common/errors';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, aiFoodEstimates, foodEntries, foodMeasures, foods, targets, userFoodPortions, users, waterLogs } from '../../db/schema';
import { sourceId, sourceLabel } from './sources';

type FoodRow = typeof foods.$inferSelect;
type EntryRow = typeof foodEntries.$inferSelect;

const OFF_FIELDS = 'product_name,product_name_en,brands,nutriments,serving_quantity,serving_size,ingredients_analysis_tags';

interface OffProduct {
  product_name?: string;
  product_name_en?: string;
  brands?: string;
  serving_quantity?: number;
  serving_size?: string;
  ingredients_analysis_tags?: string[];
  nutriments?: Record<string, number | undefined>;
}

@Injectable()
export class FoodService {
  constructor(@InjectDb() private readonly db: Database) {}

  // ---------------------------------------------------------------- catalogue

  async search(q: string): Promise<Food[]> {
    const term = q.trim();
    if (term.length < 2) return [];
    const like = `%${term.replace(/[%_\\]/g, '\\$&')}%`;
    const rows = await this.db
      .select()
      .from(foods)
      .where(
        sql`${foods.name} ilike ${like}
          or ${foods.name} % ${term}
          or exists (select 1 from unnest(${foods.localNames}) ln where ln ilike ${like})`,
      )
      .orderBy(sql`greatest(similarity(${foods.name}, ${term}), case when ${foods.name} ilike ${term + '%'} then 1 else 0 end) desc`)
      .limit(25);
    return this.withMeasures(rows);
  }

  /**
   * Packaged food by barcode. Unknown codes are looked up once in Open Food
   * Facts (open database, ODbL) and stored, so later scans are local.
   */
  async byBarcode(code: string): Promise<Food> {
    const [row] = await this.db.select().from(foods).where(eq(foods.barcode, code));
    if (row) return (await this.withMeasures([row]))[0]!;
    const imported = await this.importFromOpenFoodFacts(code);
    if (!imported) throw notFound('Food');
    return (await this.withMeasures([imported]))[0]!;
  }

  private async importFromOpenFoodFacts(code: string): Promise<FoodRow | null> {
    let product: OffProduct | undefined;
    try {
      const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OFF_FIELDS}`, {
        headers: { 'User-Agent': 'FitCraft/1.0 (https://fitcraft.app)' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { status?: number; product?: OffProduct };
      if (body.status !== 1) return null;
      product = body.product;
    } catch {
      return null; // Network trouble reads as "not found"; the member can search by name instead.
    }
    const n = product?.nutriments ?? {};
    const kcal = n['energy-kcal_100g'] ?? (n['energy_100g'] != null ? n['energy_100g'] / 4.184 : undefined);
    const name = (product?.product_name_en || product?.product_name || '').trim();
    if (!product || !name || kcal == null || !Number.isFinite(kcal)) return null;
    const brand = product.brands?.split(',')[0]?.trim();
    const tags = product.ingredients_analysis_tags ?? [];
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

    const [inserted] = await this.db
      .insert(foods)
      .values({
        name: brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} (${brand})` : name,
        dataSource: 'off',
        sourceRef: code,
        barcode: code,
        isVegetarian: tags.includes('en:non-vegetarian') ? false : tags.includes('en:vegetarian') ? true : null,
        kcalPer100g: Math.round(kcal),
        proteinPer100g: num(n.proteins_100g),
        carbsPer100g: num(n.carbohydrates_100g),
        fatPer100g: num(n.fat_100g),
        fiberPer100g: num(n.fiber_100g),
      })
      .onConflictDoNothing({ target: foods.barcode })
      .returning();
    const row = inserted ?? (await this.db.select().from(foods).where(eq(foods.barcode, code)))[0];
    if (!row) return null;
    if (inserted) {
      const serving = typeof product.serving_quantity === 'number' && product.serving_quantity > 0 ? product.serving_quantity : null;
      await this.db.insert(foodMeasures).values([
        { foodId: row.id, label: '100 g', grams: 100, isDefault: !serving },
        ...(serving ? [{ foodId: row.id, label: `1 serving${product.serving_size ? ` (${product.serving_size})` : ''}`, grams: serving, isDefault: true }] : []),
      ]);
    }
    return row;
  }

  async recent(userId: string): Promise<Food[]> {
    const recentIds = await this.db
      .select({ foodId: foodEntries.foodId, last: sql<Date>`max(${foodEntries.createdAt})` })
      .from(foodEntries)
      .where(and(eq(foodEntries.ownerId, userId), sql`${foodEntries.foodId} is not null`))
      .groupBy(foodEntries.foodId)
      .orderBy(desc(sql`max(${foodEntries.createdAt})`))
      .limit(15);
    const ids = recentIds.map((r) => r.foodId!).filter(Boolean);
    if (!ids.length) return [];
    const rows = await this.db.select().from(foods).where(inArray(foods.id, ids));
    const ordered = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is FoodRow => !!r);
    return this.withMeasures(ordered);
  }

  // ---------------------------------------------------------------- diary

  async createEntry(userId: string, input: CreateFoodEntryInput): Promise<{ entry: FoodEntry; created: boolean }> {
    const existing = await this.entryByKey(userId, input.idempotencyKey);
    if (existing) return { entry: this.toEntry(existing), created: false };

    let name = input.customName ?? '';
    let nutrients = input.nutrients;
    let isEstimate = input.isEstimate;

    if (input.foodId) {
      const [food] = await this.db.select().from(foods).where(eq(foods.id, input.foodId));
      if (!food) throw badRequest('unknown_food', 'That food is no longer available');
      name = food.name;
      // Database foods: nutrients are always derived on the server from grams.
      nutrients = nutrientsForGrams(this.per100g(food), input.grams);
      // Selecting a reviewed food does not remove the estimate flag of an AI-identified portion.
      isEstimate = input.isEstimate || input.source === 'photo_ai' || input.source === 'text_ai';
    } else if (input.source === 'search') {
      throw badRequest('food_required', 'Choose a food from the list');
    }

    const [row] = await this.db
      .insert(foodEntries)
      .values({
        ownerId: userId,
        idempotencyKey: input.idempotencyKey,
        localDate: input.localDate,
        meal: input.meal,
        eatenAt: input.eatenAt ? new Date(input.eatenAt) : null,
        foodId: input.foodId,
        name,
        quantity: input.quantity,
        unit: input.unit,
        grams: input.grams,
        kcal: nutrients.kcal,
        proteinG: nutrients.proteinG,
        carbsG: nutrients.carbsG,
        fatG: nutrients.fatG,
        fiberG: nutrients.fiberG ?? null,
        source: input.source,
        isEstimate,
        aiEstimateId: input.aiEstimateId,
        note: input.note,
      })
      .onConflictDoNothing({ target: [foodEntries.ownerId, foodEntries.idempotencyKey] })
      .returning();
    if (row) {
      if (input.aiEstimateId && input.foodId && (input.source === 'photo_ai' || input.source === 'text_ai')) {
        await this.learnPortion(userId, input.aiEstimateId, input.foodId, input.grams);
      }
      return { entry: this.toEntry(row), created: true };
    }
    const raced = await this.entryByKey(userId, input.idempotencyKey);
    return { entry: this.toEntry(raced!), created: false };
  }

  async updateEntry(userId: string, id: string, input: UpdateFoodEntryInput): Promise<FoodEntry> {
    const [current] = await this.db
      .select()
      .from(foodEntries)
      .where(and(eq(foodEntries.id, id), eq(foodEntries.ownerId, userId)));
    if (!current) throw notFound('Food entry');

    const patch: Partial<typeof foodEntries.$inferInsert> = {
      meal: input.meal,
      localDate: input.localDate,
      eatenAt: input.eatenAt === undefined ? undefined : input.eatenAt === null ? null : new Date(input.eatenAt),
      quantity: input.quantity,
      unit: input.unit,
      note: input.note,
    };
    const grams = input.grams ?? current.grams;
    if (input.grams != null) patch.grams = input.grams;

    if (current.foodId && (input.grams != null || input.nutrients)) {
      const [food] = await this.db.select().from(foods).where(eq(foods.id, current.foodId));
      if (food) Object.assign(patch, this.nutrientColumns(nutrientsForGrams(this.per100g(food), grams)));
    } else if (input.nutrients) {
      Object.assign(patch, this.nutrientColumns(input.nutrients));
    } else if (input.grams != null && current.grams > 0) {
      // Custom entry resized without new nutrients: scale proportionally.
      const f = grams / current.grams;
      const scale = (v: number | null) => (v == null ? null : Math.round(v * f * 10) / 10);
      Object.assign(patch, {
        kcal: Math.round(current.kcal * f),
        proteinG: scale(current.proteinG),
        carbsG: scale(current.carbsG),
        fatG: scale(current.fatG),
        fiberG: scale(current.fiberG),
      });
    }

    const changes = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    if (Object.keys(changes).length === 0) throw badRequest('nothing_to_update', 'Nothing to update');
    const [row] = await this.db
      .update(foodEntries)
      .set(changes)
      .where(and(eq(foodEntries.id, id), eq(foodEntries.ownerId, userId)))
      .returning();
    return this.toEntry(row!);
  }

  async deleteEntry(userId: string, id: string) {
    const res = await this.db
      .delete(foodEntries)
      .where(and(eq(foodEntries.id, id), eq(foodEntries.ownerId, userId)))
      .returning({ id: foodEntries.id });
    if (!res.length) throw notFound('Food entry');
  }

  async addWater(userId: string, input: WaterLogInput): Promise<boolean> {
    const rows = await this.db
      .insert(waterLogs)
      .values({ ownerId: userId, ...input })
      .onConflictDoNothing({ target: [waterLogs.ownerId, waterLogs.idempotencyKey] })
      .returning({ id: waterLogs.id });
    return rows.length > 0;
  }

  async deleteWater(userId: string, id: string) {
    const res = await this.db
      .delete(waterLogs)
      .where(and(eq(waterLogs.id, id), eq(waterLogs.ownerId, userId)))
      .returning({ id: waterLogs.id });
    if (!res.length) throw notFound('Water log');
  }

  async day(userId: string, localDate: string): Promise<DaySummary> {
    const [entries, water, acts, tgts] = await Promise.all([
      this.db
        .select()
        .from(foodEntries)
        .where(and(eq(foodEntries.ownerId, userId), eq(foodEntries.localDate, localDate)))
        .orderBy(asc(foodEntries.createdAt)),
      this.db
        .select({ id: waterLogs.id, ml: waterLogs.ml, createdAt: waterLogs.createdAt })
        .from(waterLogs)
        .where(and(eq(waterLogs.ownerId, userId), eq(waterLogs.localDate, localDate)))
        .orderBy(asc(waterLogs.createdAt)),
      this.db
        .select({
          id: activities.id,
          sport: activities.sport,
          title: activities.title,
          movingSeconds: activities.movingSeconds,
          distanceM: activities.distanceM,
          kcalEstimate: activities.kcalEstimate,
          kcalMethod: activities.kcalMethod,
          source: activities.source,
        })
        .from(activities)
        .where(and(eq(activities.ownerId, userId), eq(activities.localDate, localDate), isNull(activities.deletedAt)))
        .orderBy(asc(activities.startedAt)),
      this.db
        .select({ metric: targets.metric, value: targets.value, provenance: targets.provenance })
        .from(targets)
        .where(eq(targets.ownerId, userId)),
    ]);

    const views = entries.map((e) => this.toEntry(e));
    const toTotals = (list: FoodEntry[]) => sumNutrients(list);
    const byMeal = Object.fromEntries(MEALS.map((m) => [m, toTotals(views.filter((e) => e.meal === m))])) as Record<
      Meal,
      DaySummary['food']['totals']
    >;
    const kcalKnown = acts.filter((a) => a.kcalEstimate != null);
    const measured = kcalKnown.filter((a) => a.kcalMethod === 'device').length;
    const kcalSource = !kcalKnown.length ? null : measured === kcalKnown.length ? 'device' : measured === 0 ? 'estimate' : 'mixed';

    return {
      localDate,
      food: { entries: views, byMeal, totals: toTotals(views), isEmpty: views.length === 0 },
      water: {
        totalMl: water.reduce((s, w) => s + w.ml, 0),
        logs: water.map((w) => ({ id: w.id, ml: w.ml, createdAt: w.createdAt.toISOString() })),
      },
      activity: {
        items: acts.map(({ kcalMethod: _m, ...a }) => a),
        movingMinutes: Math.round(acts.reduce((s, a) => s + a.movingSeconds, 0) / 60),
        kcalEstimate: kcalKnown.length ? kcalKnown.reduce((s, a) => s + (a.kcalEstimate ?? 0), 0) : null,
        kcalSource,
      },
      targets: tgts,
    };
  }

  // ---------------------------------------------------------------- personal portions and usual meals

  /**
   * A confirmed AI-estimated portion teaches the member's usual portion of
   * that food: an exponential moving average (new = 70% old + 30% this
   * time). Only for the member's own estimates; items added by search
   * (`source: 'search'`, no `aiEstimateId`) never train it. Each saved entry
   * counts once (replays return before this).
   */
  private async learnPortion(userId: string, estimateId: string, foodId: string, grams: number) {
    const own = await this.db
      .update(aiFoodEstimates)
      .set({ confirmed: true })
      .where(and(eq(aiFoodEstimates.id, estimateId), eq(aiFoodEstimates.ownerId, userId)))
      .returning({ id: aiFoodEstimates.id });
    if (!own.length || !(grams > 0)) return;
    await this.db
      .insert(userFoodPortions)
      .values({ userId, foodId, grams, times: 1 })
      .onConflictDoUpdate({
        target: [userFoodPortions.userId, userFoodPortions.foodId],
        set: {
          grams: sql`round((${userFoodPortions.grams} * 0.7 + ${grams} * 0.3)::numeric, 1)::real`,
          times: sql`${userFoodPortions.times} + 1`,
          updatedAt: new Date(),
        },
      });
  }

  /** The member's usual portions (grams, times confirmed) for these foods. */
  async usualPortions(userId: string, foodIds: string[]): Promise<Map<string, { grams: number; times: number }>> {
    if (!foodIds.length) return new Map();
    const rows = await this.db
      .select({ foodId: userFoodPortions.foodId, grams: userFoodPortions.grams, times: userFoodPortions.times })
      .from(userFoodPortions)
      .where(and(eq(userFoodPortions.userId, userId), inArray(userFoodPortions.foodId, foodIds)));
    return new Map(rows.map((r) => [r.foodId, { grams: r.grams, times: r.times }]));
  }

  /**
   * Meals logged at least three times in the last 30 days (the member's time
   * zone): the same set of foods in the same meal slot on different days.
   * Grams are the median of what was logged; nutrients come from the foods.
   */
  async usualMeals(userId: string): Promise<UsualMeal[]> {
    const [u] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
    const today = localDateOf(new Date(), u?.tz ?? 'UTC');
    const rows = await this.db
      .select({ localDate: foodEntries.localDate, meal: foodEntries.meal, foodId: foodEntries.foodId, grams: foodEntries.grams, createdAt: foodEntries.createdAt })
      .from(foodEntries)
      .where(and(eq(foodEntries.ownerId, userId), isNotNull(foodEntries.foodId), gte(foodEntries.localDate, addDays(today, -29))));
    const days = new Map<string, typeof rows>();
    for (const r of rows) {
      const k = `${r.localDate}|${r.meal}`;
      days.set(k, [...(days.get(k) ?? []), r]);
    }
    const sets = new Map<string, { meal: Meal; foodIds: string[]; days: Set<string>; grams: Map<string, number[]>; lastAt: Date }>();
    // Items in the order they were logged on the latest day.
    for (const [k, list] of days) {
      const ids = [...new Set(list.map((r) => r.foodId!))].sort();
      if (ids.length < 1 || ids.length > 8) continue;
      const meal = list[0]!.meal;
      const key = createHash('sha1').update(`${meal}|${ids.join(',')}`).digest('hex').slice(0, 16);
      const s = sets.get(key) ?? { meal, foodIds: ids, days: new Set<string>(), grams: new Map<string, number[]>(), lastAt: new Date(0) };
      s.days.add(k.split('|')[0]!);
      const logged = [...list].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      if (logged.at(-1)!.createdAt >= s.lastAt) s.foodIds = [...new Set(logged.map((r) => r.foodId!))];
      for (const r of list) {
        s.grams.set(r.foodId!, [...(s.grams.get(r.foodId!) ?? []), r.grams]);
        if (r.createdAt > s.lastAt) s.lastAt = r.createdAt;
      }
      sets.set(key, s);
    }
    const usual = [...sets].filter(([, s]) => s.days.size >= 3);
    if (!usual.length) return [];
    const foodRows = await this.db.select().from(foods).where(inArray(foods.id, [...new Set(usual.flatMap(([, s]) => s.foodIds))]));
    const byId = new Map((await this.withMeasures(foodRows)).map((f) => [f.id, f]));
    const median = (v: number[]) => {
      const s = [...v].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
    };
    return usual
      .map(([key, s]) => {
        const items = s.foodIds.filter((id) => byId.has(id)).map((id) => ({ food: byId.get(id)!, grams: Math.round(median(s.grams.get(id)!)) }));
        const kcal = items.reduce((t, i) => t + nutrientsForGrams(i.food.per100g, i.grams).kcal, 0);
        const names = items.map((i) => i.food.name);
        const title =
          names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
        return { key, meal: s.meal, title, items, kcal: Math.round(kcal), times: s.days.size, lastAt: s.lastAt.toISOString() };
      })
      .filter((m) => m.items.length)
      .sort((a, b) => b.times - a.times || b.lastAt.localeCompare(a.lastAt))
      .slice(0, 8);
  }

  // ---------------------------------------------------------------- internals

  private per100g(f: FoodRow) {
    return {
      kcal: f.kcalPer100g,
      proteinG: f.proteinPer100g,
      carbsG: f.carbsPer100g,
      fatG: f.fatPer100g,
      fiberG: f.fiberPer100g,
    };
  }

  private nutrientColumns(n: { kcal: number; proteinG: number | null; carbsG: number | null; fatG: number | null; fiberG?: number | null }) {
    return { kcal: n.kcal, proteinG: n.proteinG, carbsG: n.carbsG, fatG: n.fatG, fiberG: n.fiberG ?? null };
  }

  private async entryByKey(userId: string, key: string) {
    const [row] = await this.db
      .select()
      .from(foodEntries)
      .where(and(eq(foodEntries.ownerId, userId), eq(foodEntries.idempotencyKey, key)));
    return row;
  }

  async withMeasures(rows: FoodRow[]): Promise<Food[]> {
    if (!rows.length) return [];
    const measures = await this.db
      .select()
      .from(foodMeasures)
      .where(
        inArray(
          foodMeasures.foodId,
          rows.map((r) => r.id),
        ),
      );
    return rows.map((f) => ({
      id: f.id,
      name: f.name,
      localNames: f.localNames,
      cuisine: f.cuisine,
      dataSource: f.dataSource,
      isVegetarian: f.isVegetarian,
      per100g: {
        kcal: f.kcalPer100g,
        proteinG: f.proteinPer100g,
        carbsG: f.carbsPer100g,
        fatG: f.fatPer100g,
        fiberG: f.fiberPer100g,
        sugarG: f.sugarPer100g,
        sodiumMg: f.sodiumMgPer100g,
      },
      measures: measures
        .filter((m) => m.foodId === f.id)
        .map((m) => ({ id: m.id, label: m.label, grams: m.grams, isDefault: m.isDefault })),
      source: sourceLabel(f.dataSource),
      sourceId: sourceId(f.dataSource, f.sourceRef ?? f.barcode),
    }));
  }

  toEntry(e: EntryRow): FoodEntry {
    return {
      id: e.id,
      localDate: e.localDate,
      meal: e.meal,
      eatenAt: e.eatenAt?.toISOString() ?? null,
      foodId: e.foodId,
      name: e.name,
      quantity: e.quantity,
      unit: e.unit,
      grams: e.grams,
      kcal: e.kcal,
      proteinG: e.proteinG,
      carbsG: e.carbsG,
      fatG: e.fatG,
      fiberG: e.fiberG,
      source: e.source,
      isEstimate: e.isEstimate,
      note: e.note,
      createdAt: e.createdAt.toISOString(),
    };
  }
}
