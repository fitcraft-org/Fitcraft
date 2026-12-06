import { daysBetween } from '@fitcraft/shared';

/**
 * Streak of active days. A single missed day is forgiven (grace); two missed
 * days in a row end the streak. Today is not over, so an inactive today is not a miss yet.
 */
export function computeStreak(activeDays: ReadonlySet<string>, today: string) {
  const sorted = [...activeDays].filter((d) => d <= today).sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    run = prev && daysBetween(prev, d) <= 2 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  const gap = prev ? daysBetween(prev, today) : Infinity;
  const current = gap <= 2 ? run : 0;
  return { current, best, graceDaysLeft: current > 0 && gap === 2 ? 0 : 1 };
}
