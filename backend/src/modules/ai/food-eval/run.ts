/**
 * Runs the food photo eval against the configured AI provider:
 *
 *   cd backend && pnpm eval:food                       # every case
 *   pnpm eval:food -- --limit 5 --out eval-food.json  # first 5, results saved
 *   pnpm eval:food -- --cases path/to/cases.json      # your own cases (photo cases need their images)
 *   pnpm eval:food -- --replay eval-food.json         # no AI: re-run the pipeline on the model replies saved there
 *   pnpm eval:food -- --replay eval-food.json --no-stated  # …ignoring weights the descriptions state (range calibration)
 *
 * The food database is an in-memory PGlite copy seeded from the seed files,
 * so nothing touches a real database. Each case costs one AI call (photo
 * cases count like a member's photo). Prints one line per case and a
 * summary: item recall, kcal MAPE, range coverage and grams MAPE.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import type { PreciseFoodEstimate } from '@fitcraft/shared';
import { foods } from '../../../db/schema';
import { buildCatalog, seedFoods } from '../../../db/seed/foods-catalog';
import { createTestDb } from '../../../test-utils/pglite';
import { FoodService } from '../../food/food.service';
import { FoodMatcher } from '../../food/match';
import { MealPhotoService } from '../meal-photo.service';
import { mealRecognitionSchema, type MealRecognition } from '../meal-prompt';
import { createProvider, type ImageMediaType } from '../provider';
import { loadCases, scoreCase, summarize, type CaseScore } from './eval';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const MEDIA: Record<string, ImageMediaType> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

async function main() {
  // The provider reads its settings from the environment; no database is used.
  process.env.DATABASE_URL ??= 'postgres://unused.invalid/none';
  process.env.SUPABASE_URL ??= 'https://unused.invalid';
  // Replay: the model replies saved by an earlier run (`--out`), so matcher, portion and data changes can be measured without AI calls.
  const replayFile = arg('replay');
  const noStated = process.argv.includes('--no-stated');
  const replay = replayFile
    ? new Map(Object.entries((JSON.parse(readFileSync(replayFile, 'utf8')) as { recognitions?: Record<string, MealRecognition> }).recognitions ?? {}))
    : null;
  if (replay && !replay.size) {
    console.error(`No saved model replies in ${replayFile} (run once with --out first).`);
    process.exit(2);
  }
  const provider = replay ? null : createProvider(process.env.AI_PROVIDER);
  if (!replay && !provider?.recognizeMeal) {
    console.error('FitCraft AI is not configured (AI_PROVIDER and its key), or the provider has no meal recognition. Nothing to evaluate.');
    process.exit(2);
  }

  const casesFile = resolve(arg('cases') ?? join(__dirname, 'cases.json'));
  const limit = Number(arg('limit') ?? Infinity);
  const cases = loadCases(casesFile).slice(0, limit);

  const { db, close } = await createTestDb();
  try {
    const catalog = buildCatalog();
    await seedFoods(db, catalog);
    const byRef = new Map(catalog.map((f) => [f.ref, f]));
    const refs = new Map((await db.select({ id: foods.id, ref: foods.sourceRef }).from(foods)).map((r) => [r.id, r.ref]));
    const food = new FoodService(db);
    const service = new MealPhotoService(db, provider, null as never, food, new FoodMatcher(db));

    const scores: CaseScore[] = [];
    const recognitions: Record<string, MealRecognition> = {};
    for (const c of cases) {
      let est: PreciseFoodEstimate | null = null;
      let error: string | undefined;
      let result: MealRecognition | undefined;
      try {
        if (replay) {
          const saved = replay.get(c.id);
          if (!saved) throw new Error('no saved model reply for this case');
          result = mealRecognitionSchema.parse(saved);
        } else {
          const image = (file?: string, angle: 'top' | 'side' = 'top') =>
            file ? [{ base64: readFileSync(resolve(dirname(casesFile), file)).toString('base64'), mediaType: MEDIA[extname(file).toLowerCase()] ?? 'image/jpeg', angle }] : [];
          const images = c.kind === 'photo' ? [...image(c.image), ...image(c.side, 'side')] : [];
          result = (await provider!.recognizeMeal!({ images, text: c.kind === 'text' ? c.text : undefined })).result;
        }
        recognitions[c.id] = structuredClone(result);
        // Calibration: what the pipeline makes of the same replies when no weight was stated (portions judged as for a photo).
        if (noStated) result = { ...result, items: result.items.map((it) => ({ ...it, statedGrams: null })) };
        const stored = await service.build(result, { userId: null, meal: c.meal ?? null, input: c.kind });
        est = await service.compose(`eval-${c.id}`, stored);
      } catch (e) {
        error = (e as Error).message;
      }
      const s = scoreCase(c, est, (id) => refs.get(id) ?? null, byRef, error, result?.items);
      scores.push(s);
      const pct = s.kcalError == null ? '   —' : `${Math.round(s.kcalError * 100)}%`.padStart(4);
      console.log(
        `${c.id.padEnd(28)} items ${s.found}/${s.truthItems}  kcal ${String(s.estKcal ?? '—').padStart(5)} vs ${String(s.truthKcal).padStart(5)} (${pct})  ${s.inRange ? 'in range' : 'outside range'}${s.missed.length ? `  missed: ${s.missed.join(', ')}` : ''}${error ? `  ERROR: ${error.slice(0, 120)}` : ''}`,
      );
    }
    const summary = summarize(scores);
    console.log('\nSummary', JSON.stringify(summary, null, 2));
    const out = arg('out');
    if (out) writeFileSync(out, JSON.stringify({ summary, scores, recognitions }, null, 2));
  } finally {
    await close();
  }
}

void main();
