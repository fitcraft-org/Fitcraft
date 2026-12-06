import type { Food, FoodEstimate, Meal } from '@fitcraft/shared';
import { create } from 'zustand';

/**
 * Local UI state passed between Track screens. There is no GET /foods/:id, so the
 * food chosen in search travels here; the photo estimate is held here while the
 * member reviews it (nothing is saved until they confirm).
 */
interface TrackDraftState {
  selectedFood: Food | null;
  /** How the food was found; a scanned barcode is recorded as such on the entry. */
  selectedVia: 'search' | 'barcode';
  selectFood: (f: Food | null, via?: 'search' | 'barcode') => void;
  estimate: FoodEstimate | null;
  estimatePhotoUri: string | null;
  estimateMeal: Meal | null;
  estimateDate: string | null;
  setEstimate: (e: FoodEstimate | null, ctx?: { photoUri?: string | null; meal?: Meal; date?: string }) => void;
}

export const useTrackDraft = create<TrackDraftState>((set) => ({
  selectedFood: null,
  selectedVia: 'search',
  selectFood: (f, via = 'search') => set({ selectedFood: f, selectedVia: via }),
  estimate: null,
  estimatePhotoUri: null,
  estimateMeal: null,
  estimateDate: null,
  setEstimate: (e, ctx) =>
    set({
      estimate: e,
      estimatePhotoUri: ctx?.photoUri ?? null,
      estimateMeal: ctx?.meal ?? null,
      estimateDate: ctx?.date ?? null,
    }),
}));

/** Default meal for the current hour. */
export function mealForHour(h: number): Meal {
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 18) return 'snack';
  return 'dinner';
}

export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};
