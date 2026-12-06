import type { MyProgress, ProgressRange, Sport } from '@fitcraft/shared';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/lib/api';

/** Your own progress: since you started, weekly trends, training load and body logs. Private to you. */
export function useMyProgress(range: ProgressRange, sport: Sport | null) {
  return useQuery({
    queryKey: ['me', 'progress', range, sport ?? 'all'] as const,
    queryFn: () => api.get<MyProgress>('/me/progress', sport ? { range, sport } : { range }),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

/** 5:38 per km. */
export function pace(secPerKm: number | null | undefined) {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return '--:--';
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Riegel's race-time estimate from one known effort: T2 = T1 × (D2 / D1)^1.06. */
export function riegel(seconds: number, fromM: number, toM: number) {
  return seconds * Math.pow(toM / fromM, 1.06);
}
