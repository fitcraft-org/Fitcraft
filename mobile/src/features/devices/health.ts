import type { HealthPlatform } from './types';

/**
 * Web and any other platform: no health store. Phones load health.ios.ts
 * (Apple Health) or health.android.ts (Health Connect) instead.
 */
export const health: HealthPlatform = {
  id: 'none',
  name: 'Health data',
  source: null,
  availability: async () => 'unsupported',
  connect: async () => false,
  workouts: async () => [],
  stepsToday: async () => null,
};
