import type { DietPref, Experience, Goal, MovementPref } from '@fitcraft/shared';

export const GOAL_OPTIONS: { value: Goal; label: string }[] = [
  { value: 'build_consistency', label: 'Build a consistent habit' },
  { value: 'improve_fitness', label: 'Improve fitness' },
  { value: 'build_strength', label: 'Build strength' },
  { value: 'lose_weight', label: 'Manage weight' },
  { value: 'flexibility_mobility', label: 'Flexibility and mobility' },
  { value: 'reduce_stress', label: 'Reduce stress' },
  { value: 'train_for_event', label: 'Train for an event' },
];

export const EXPERIENCE_OPTIONS: { value: Experience; label: string }[] = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced' },
];

export const MOVEMENT_OPTIONS: { value: MovementPref; label: string }[] = [
  { value: 'home', label: 'Home workouts' },
  { value: 'gym', label: 'Gym' },
  { value: 'yoga', label: 'Yoga' },
  { value: 'walking', label: 'Walking' },
  { value: 'running', label: 'Running' },
  { value: 'cycling', label: 'Cycling' },
  { value: 'sports', label: 'Sports' },
];

export const DIET_OPTIONS: { value: DietPref; label: string }[] = [
  { value: 'vegetarian', label: 'Vegetarian' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'non_vegetarian', label: 'Non-vegetarian' },
  { value: 'vegan', label: 'Vegan' },
  { value: 'jain', label: 'Jain' },
];

export function labelFor<T extends string>(options: { value: T; label: string }[], v: T | null | undefined): string {
  return options.find((o) => o.value === v)?.label ?? '—';
}
