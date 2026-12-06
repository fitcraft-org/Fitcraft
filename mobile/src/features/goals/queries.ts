import type { GoalInput, GoalMetric, GoalPatch, MonthlyRecap, PersonalGoal, RecapMonthSummary, WeeklySummary } from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { MetricTone } from '@/components/frost/Matte';
import { api } from '@/lib/api';

const keys = {
  goals: ['me', 'goals'] as const,
  summary: ['me', 'weekly-summary'] as const,
  recaps: ['me', 'recaps'] as const,
  recap: (month: string) => ['me', 'recaps', month] as const,
};

// ---------------------------------------------------------------- goals

export function useGoals() {
  return useQuery({ queryKey: keys.goals, queryFn: () => api.get<PersonalGoal[]>('/me/goals'), staleTime: 30_000 });
}

export function useCreateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GoalInput) => api.post<PersonalGoal>('/me/goals', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.goals }),
  });
}

export function useUpdateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: GoalPatch }) => api.patch<PersonalGoal>(`/me/goals/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.goals }),
  });
}

export function useDeleteGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/me/goals/${id}`),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: keys.goals });
      qc.setQueryData<PersonalGoal[]>(keys.goals, (list) => list?.filter((g) => g.id !== id));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: keys.goals }),
  });
}

/** How each goal metric reads, its colour, and its stepper. Times are in seconds. */
export const GOAL_META: Record<GoalMetric, { label: string; unit: string; tone: MetricTone; step: number; min: number; start: { week: number; month: number; by_date: number }; time?: boolean }> = {
  distance_km: { label: 'Distance', unit: 'km', tone: 'distance', step: 5, min: 1, start: { week: 15, month: 60, by_date: 100 } },
  sessions: { label: 'Sessions', unit: 'sessions', tone: 'move', step: 1, min: 1, start: { week: 4, month: 14, by_date: 30 } },
  minutes: { label: 'Minutes', unit: 'min', tone: 'move', step: 30, min: 10, start: { week: 150, month: 600, by_date: 1200 } },
  active_days: { label: 'Active days', unit: 'days', tone: 'streak', step: 1, min: 1, start: { week: 4, month: 16, by_date: 30 } },
  run_5k_time: { label: '5 km time', unit: '', tone: 'pace', step: 30, min: 900, start: { week: 1800, month: 1800, by_date: 1800 }, time: true },
  run_10k_time: { label: '10 km time', unit: '', tone: 'pace', step: 60, min: 1800, start: { week: 3600, month: 3600, by_date: 3600 }, time: true },
};

/** "28:00" for a time goal, "100 km" for the rest. */
export function goalTarget(metric: GoalMetric, value: number) {
  const m = GOAL_META[metric];
  if (m.time) {
    const s = Math.round(value);
    const h = Math.floor(s / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
  }
  const n = metric === 'distance_km' ? (Math.round(value * 10) / 10).toString() : String(Math.round(value));
  return `${n} ${m.unit}`;
}

/** "100 km in November", "4 sessions a week", "5 km under 28:00 by 31 Dec". */
export function goalTitle(g: Pick<PersonalGoal, 'metric' | 'period' | 'target' | 'endsOn'>) {
  const m = GOAL_META[g.metric];
  if (m.time) return `${m.label.replace(' time', '')} under ${goalTarget(g.metric, g.target)}`;
  const t = goalTarget(g.metric, g.target);
  if (g.period === 'week') return `${t} a week`;
  if (g.period === 'month') {
    const month = new Date(`${g.endsOn.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { month: 'long' });
    return `${t} in ${month}`;
  }
  return `${t} by ${new Date(`${g.endsOn.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

// ---------------------------------------------------------------- weekly summary and recaps

/** Last week in a few sentences, written by the assistant when you allow it, otherwise from plain rules. */
export function useWeeklySummary() {
  return useQuery({ queryKey: keys.summary, queryFn: () => api.get<WeeklySummary>('/me/weekly-summary'), staleTime: 10 * 60_000 });
}

export function useRecaps() {
  return useQuery({ queryKey: keys.recaps, queryFn: () => api.get<RecapMonthSummary[]>('/me/recaps'), staleTime: 10 * 60_000 });
}

export function useRecap(month: string) {
  return useQuery({ queryKey: keys.recap(month), queryFn: () => api.get<MonthlyRecap>(`/me/recaps/${month}`), enabled: /^\d{4}-\d{2}$/.test(month) });
}

/** "November 2026" from "2026-11". */
export function monthName(month: string, withYear = false) {
  return new Date(`${month}-15T12:00:00`).toLocaleDateString('en-GB', withYear ? { month: 'long', year: 'numeric' } : { month: 'long' });
}
