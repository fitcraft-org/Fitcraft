import type {
  AiStatus,
  CreateFoodEntryInput,
  DaySummary,
  Food,
  FoodEntry,
  FoodEstimate,
  UpdateFoodEntryInput,
  WaterLogInput,
} from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';

export function useDay(localDate: string) {
  return useQuery({ queryKey: qk.day(localDate), queryFn: () => api.get<DaySummary>(`/days/${localDate}`) });
}

export function useFoodSearch(q: string) {
  const query = q.trim();
  return useQuery({
    queryKey: qk.foodSearch(query.toLowerCase()),
    queryFn: ({ signal }) => api.get<Food[]>('/foods/search', { q: query }, { signal }),
    enabled: query.length >= 2,
    staleTime: 5 * 60_000,
  });
}

export function useRecentFoods() {
  return useQuery({ queryKey: qk.recentFoods, queryFn: () => api.get<Food[]>('/foods/recent') });
}

function invalidateDay(qc: ReturnType<typeof useQueryClient>, localDate?: string) {
  if (localDate) void qc.invalidateQueries({ queryKey: qk.day(localDate) });
  else void qc.invalidateQueries({ queryKey: ['day'] });
  void qc.invalidateQueries({ queryKey: qk.journey });
}

export function useCreateFoodEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateFoodEntryInput) => api.post<FoodEntry>('/food-entries', input),
    onSuccess: (entry) => {
      invalidateDay(qc, entry.localDate);
      void qc.invalidateQueries({ queryKey: qk.recentFoods });
    },
  });
}

export function useUpdateFoodEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: UpdateFoodEntryInput }) => api.patch<FoodEntry>(`/food-entries/${id}`, patch),
    onSuccess: () => invalidateDay(qc),
  });
}

export function useDeleteFoodEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; localDate: string }) => api.delete(`/food-entries/${id}`),
    onSuccess: (_r, { localDate }) => invalidateDay(qc, localDate),
  });
}

export function useLogWater() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WaterLogInput) => api.post<void>('/water', input),
    onSuccess: (_r, input) => invalidateDay(qc, input.localDate),
  });
}

export function useDeleteWater() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; localDate: string }) => api.delete(`/water/${id}`),
    onSuccess: (_r, { localDate }) => invalidateDay(qc, localDate),
  });
}

// ---------------------------------------------------------------- AI

export function useAiStatus() {
  return useQuery({ queryKey: qk.aiStatus, queryFn: () => api.get<AiStatus>('/ai/status'), staleTime: 60_000 });
}

export function useFoodEstimate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { text?: string; imageBase64?: string; mediaType?: string }) =>
      api.post<FoodEstimate>('/ai/food/estimate', input, { timeoutMs: 90_000 }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.aiStatus }),
  });
}
