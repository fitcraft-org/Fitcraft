/**
 * Precise meal photos and maps in Record (2026-11-22 plan). Free and open
 * sources only: AI identifies foods and portions, nutrients always come from
 * the FitCraft food database (USDA FoodData Central, public domain, plus
 * standard recipes for Indian dishes); maps are MapLibre GL JS with
 * OpenFreeMap tiles, AWS Terrain Tiles for 3D, and Valhalla for routing.
 */
import { z } from 'zod';

import type { Food, FoodEstimateItem } from './dto';
import { SPORTS, type Sport } from './enums';

// ================================================================== meal photos

export const MEAL_PHOTO_ANGLES = ['top', 'side'] as const;
export type MealPhotoAngle = (typeof MEAL_PHOTO_ANGLES)[number];
export const MEAL_PHOTO_MEDIA = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** `POST /ai/food/photo`: one top-down photo, optionally a second from the side (better depth for bowls and glasses). */
export const mealPhotoSchema = z.object({
  images: z
    .array(
      z.object({
        /** Base64 JPEG/PNG/WebP, about 1024 px on the long side. */
        base64: z.string().min(100).max(3_500_000),
        mediaType: z.enum(MEAL_PHOTO_MEDIA).default('image/jpeg'),
        angle: z.enum(MEAL_PHOTO_ANGLES).default('top'),
      }),
    )
    .min(1)
    .max(2),
  /** Optional words from the member: "home-made, cooked in ghee". */
  note: z.string().trim().max(300).optional(),
  /** Meal slot for personal defaults ("your usual breakfast"). */
  meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).optional(),
});
export type MealPhotoInput = z.infer<typeof mealPhotoSchema>;

export interface Range {
  low: number;
  high: number;
}

/** One tap that changes the estimate deterministically (no new AI call). */
export interface FoodQuestionOption {
  id: string;
  label: string;
}
export interface FoodQuestion {
  id: string;
  /** The item it is about, or null for the whole meal. */
  itemIndex: number | null;
  text: string;
  options: FoodQuestionOption[];
  defaultOptionId: string;
}

export type PhotoIssue = 'dark' | 'blurry' | 'too_far' | 'cut_off' | 'angled' | 'no_reference' | 'not_food';
export interface PhotoCheck {
  ok: boolean;
  issues: PhotoIssue[];
  /** One plain tip, e.g. "Take it from above so the whole plate fits." */
  tip: string | null;
}

/** A database the numbers came from, with its licence (shown under the estimate). */
export interface FoodSourceInfo {
  name: string;
  licence: string;
  url: string;
}

/** The food databases FitCraft uses, keyed by `Food.dataSource` family. */
export const FOOD_SOURCES = {
  usda: { name: 'USDA FoodData Central', licence: 'Public domain (CC0 1.0)', url: 'https://fdc.nal.usda.gov/' },
  indb: {
    name: 'Indian Nutrient Databank (INDB)',
    licence: 'CC BY 4.0 (Vijayakumar, Jaacks et al., Current Developments in Nutrition, 2024)',
    url: 'https://doi.org/10.1016/j.cdnut.2024.103790',
  },
  recipe: {
    name: 'Standard recipe (FitCraft)',
    licence: 'Computed by FitCraft from USDA FoodData Central ingredients',
    url: 'https://fdc.nal.usda.gov/',
  },
  off: { name: 'Open Food Facts', licence: 'Open Database License (ODbL 1.0)', url: 'https://world.openfoodfacts.org/' },
  curated: { name: 'FitCraft starter list', licence: 'Representative values pending dietitian review', url: 'https://fitcraft.app/' },
} as const satisfies Record<string, FoodSourceInfo>;

/** A portion in household words: 2 × roti (72 g), 1 × katori (150 g). */
export interface HouseholdPortion {
  quantity: number;
  unit: string;
  grams: number;
}

/** Nutrients for the portion. The server always sends the extra fields (null when the source does not report them). */
export interface PreciseNutrients {
  kcal: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fibreG?: number | null;
  sugarG?: number | null;
  sodiumMg?: number | null;
}

export interface PreciseFoodItem extends FoodEstimateItem {
  /** The likely edible weight range in grams; `estGrams` is the middle. */
  gramsRange: Range;
  kcalRange: Range | null;
  /** How the portion was judged, in words: "2 rotis, about 18 cm across". */
  portionBasis: string;
  /** The estimate used this member's own usual portion of this food. */
  personalDefault: boolean;
  /** 0–1, how well the matched food fits what was seen. */
  matchScore: number;
  /** Where the nutrients come from, e.g. "USDA FoodData Central" or "Indian Nutrient Databank (INDB)". */
  source: string | null;
  /** The matched record's id in that source (FDC id "fdc:…", INDB code, recipe key, barcode); null when unmatched. */
  sourceId?: string | null;
  /** The portion in household words, or null when it is only known in grams. */
  household?: HouseholdPortion | null;
  /** Nutrients for `estGrams` (fibre, sugar and sodium when the source reports them); null when unmatched. */
  nutrients: PreciseNutrients | null;
}

export interface MealTotals {
  kcal: number;
  kcalRange: Range;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fibreG: number | null;
  sugarG?: number | null;
  sodiumMg?: number | null;
}

/**
 * The response of `POST /ai/food/photo` (and `/answers`, `/leftovers`, which
 * return the same items in the same order). The server always sends
 * `summary`, `sources` and each item's `sourceId` and `household`; they are
 * optional in the type only so older clients keep compiling. Keys are sent in this order:
 * estimateId, summary, notFood, items, totals, questions, answers,
 * photoCheck, confidence, method, sources.
 */
export interface PreciseFoodEstimate {
  estimateId: string;
  /** One plain line: "Lunch: dal tadka, rice and 2 rotis". */
  summary?: string;
  notFood: boolean;
  items: PreciseFoodItem[];
  totals: MealTotals | null;
  /** At most three; answering them refines the numbers. */
  questions: FoodQuestion[];
  /** Answers applied so far (question id → option id). */
  answers: Record<string, string>;
  photoCheck: PhotoCheck;
  confidence: 'low' | 'medium' | 'high';
  /** One honest line shown under the numbers. */
  method: string;
  /** The databases these numbers actually came from. */
  sources?: FoodSourceInfo[];
  /** Set after `/leftovers`: the share of the meal eaten (0–1). */
  eatenFraction?: number | null;
}

/** `POST /ai/food/photo/:estimateId/answers` — recomputes without a new AI call. */
export const mealAnswersSchema = z.object({ answers: z.record(z.string().max(60), z.string().max(60)) });
export type MealAnswersInput = z.infer<typeof mealAnswersSchema>;

/**
 * `POST /ai/food/photo/:estimateId/leftovers`: a photo of what is left; the
 * server returns the estimate scaled to what was eaten (one AI call).
 */
export const leftoversSchema = z.object({
  image: z.object({ base64: z.string().min(100).max(3_500_000), mediaType: z.enum(MEAL_PHOTO_MEDIA).default('image/jpeg') }),
});
export type LeftoversInput = z.infer<typeof leftoversSchema>;

/**
 * When the member saves the meal (`POST /food-entries` with `estimateId` and
 * the final grams), the server learns their usual portion of each food.
 */
export interface UsualPortion {
  foodId: string;
  foodName: string;
  grams: number;
  /** How many times it was confirmed. */
  times: number;
}

/** `GET /food/usual-meals`: meals logged at least three times in 30 days, for one-tap logging. */
export interface UsualMeal {
  key: string;
  meal: 'breakfast' | 'lunch' | 'dinner' | 'snack' | null;
  title: string;
  items: { food: Food; grams: number }[];
  kcal: number;
  times: number;
  lastAt: string;
}

// ================================================================== maps

export const ROUTE_PROFILES = ['foot', 'bike'] as const;
export type RouteProfile = (typeof ROUTE_PROFILES)[number];

export interface SavedRoute {
  id: string;
  name: string;
  /** Google-encoded polyline (precision 5), the same format activities use. */
  polyline: string;
  distanceM: number;
  climbM: number | null;
  sport: Sport | null;
  source: 'activity' | 'planned';
  activityId: string | null;
  /** Elevation samples about every 50 m (metres), for the profile chart; null when unknown. */
  elevation: number[] | null;
  createdAt: string;
}

/** `POST /routes`. From an activity the server copies its privacy-trimmed route. */
export const saveRouteSchema = z.object({
  name: z.string().trim().min(1).max(60),
  source: z.enum(['activity', 'planned']),
  activityId: z.uuid().optional(),
  polyline: z.string().max(200_000).optional(),
  sport: z.enum(SPORTS).optional(),
  elevation: z.array(z.number()).max(4000).optional(),
});
export type SaveRouteInput = z.infer<typeof saveRouteSchema>;
export const renameRouteSchema = z.object({ name: z.string().trim().min(1).max(60) });

/** `POST /routes/plan`: snap waypoints to paths (Valhalla); falls back to straight lines. */
export const planRouteSchema = z.object({
  /** [lng, lat] pairs. */
  points: z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(2).max(25),
  profile: z.enum(ROUTE_PROFILES).default('foot'),
  /** Come back to the start. */
  loop: z.boolean().default(false),
});
export type PlanRouteInput = z.infer<typeof planRouteSchema>;
export interface PlannedRoute {
  polyline: string;
  distanceM: number;
  climbM: number | null;
  elevation: number[] | null;
  /** True when the line follows real paths; false when routing was unavailable and it is straight lines. */
  snapped: boolean;
  /**
   * Why the line is straight (only when `snapped` is false): `unavailable` (the routing service did not answer
   * in time) or `limit` (today's route plans are used up; they reset tomorrow in your time zone).
   */
  fallbackReason?: 'unavailable' | 'limit' | null;
}

/** Route plans per member per day that reach the routing service; plans already in the cache are free. */
export const ROUTE_PLANS_PER_DAY = 30;

/** `GET /me/heatmap?months=`: 1–60 months back, 12 by default. */
export const heatmapQuerySchema = z.object({ months: z.coerce.number().int().min(1).max(60).default(12) });
export type HeatmapQuery = z.infer<typeof heatmapQuerySchema>;

/** `GET /me/heatmap?months=12`: your own routes (privacy-trimmed, simplified) for the personal heatmap. */
export interface PersonalHeatmap {
  polylines: string[];
  activities: number;
  distanceM: number;
  since: string;
}

/** Free map sources and the attribution each needs (shown in the map's info button). */
export const MAP_SOURCES = {
  tiles: { name: 'OpenFreeMap', style: 'https://tiles.openfreemap.org/styles/dark', attribution: '© OpenMapTiles © OpenStreetMap contributors' },
  terrain: { name: 'AWS Terrain Tiles', url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', attribution: 'Terrain: Mapzen, AWS Open Data' },
  routing: { name: 'Valhalla (FOSSGIS)', attribution: 'Routing: Valhalla, FOSSGIS e.V.' },
} as const;
