import type { PersonalHeatmap, PlanRouteInput, PlannedRoute, SaveRouteInput, SavedRoute } from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { straightLine } from '@/components/map/geo';
import { api, ApiError } from '@/lib/api';

export const routeKeys = {
  all: ['routes'] as const,
  heatmap: (months: number) => ['routes', 'heatmap', months] as const,
};

/** A missing endpoint (an older server) is not worth retrying. */
const retry = (count: number, e: unknown) => !(e instanceof ApiError && (e.status === 404 || e.status === 403)) && count < 2;

/** Accepts a plain list or a page (`{ items }`), whichever the server sends. */
function asList(r: SavedRoute[] | { items?: SavedRoute[] } | null | undefined): SavedRoute[] {
  if (Array.isArray(r)) return r;
  return r?.items ?? [];
}

/** Your saved routes, newest first. */
export function useRoutes() {
  return useQuery({
    queryKey: routeKeys.all,
    queryFn: async () => asList(await api.get<SavedRoute[] | { items: SavedRoute[] }>('/routes')),
    retry,
    staleTime: 60_000,
  });
}

export function useSaveRoute() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveRouteInput) => api.post<SavedRoute>('/routes', input),
    onSuccess: (r) => {
      qc.setQueryData<SavedRoute[]>(routeKeys.all, (old) => [r, ...(old ?? []).filter((x) => x.id !== r.id)]);
      void qc.invalidateQueries({ queryKey: routeKeys.all });
    },
  });
}

export function useRenameRoute() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.patch<SavedRoute>(`/routes/${id}`, { name }),
    onSuccess: (r) => {
      qc.setQueryData<SavedRoute[]>(routeKeys.all, (old) => (old ?? []).map((x) => (x.id === r.id ? { ...x, ...r } : x)));
    },
  });
}

export function useDeleteRoute() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/routes/${id}`),
    onSuccess: (_r, id) => {
      qc.setQueryData<SavedRoute[]>(routeKeys.all, (old) => (old ?? []).filter((x) => x.id !== id));
    },
  });
}

export interface Plan extends PlannedRoute {
  /** Why the line is straight, in words, when it is. */
  note: string | null;
}

/**
 * Snaps the points to paths (`POST /routes/plan`, Valhalla through the server).
 * When routing is unavailable (offline, limit reached, an older server) it
 * falls back to straight lines between the points, and says so.
 */
export async function planRoute(input: PlanRouteInput, signal?: AbortSignal): Promise<Plan> {
  try {
    const r = await api.post<PlannedRoute>('/routes/plan', input, { timeoutMs: 15_000, signal });
    const note = r.snapped
      ? null
      : r.fallbackReason === 'limit'
        ? "You've used today's path finding, so these are straight lines. It's back tomorrow."
        : r.fallbackReason === 'unavailable'
          ? "Path finding didn't answer in time, so these are straight lines."
          : "Straight lines: paths couldn't be found between these points.";
    return { ...r, note };
  } catch (e) {
    if (e instanceof ApiError && e.code === 'aborted') throw e;
    const line = straightLine(input.points, input.loop);
    const why =
      e instanceof ApiError && e.status === 429
        ? "You've planned a lot today, so these are straight lines. Path finding is back tomorrow."
        : e instanceof ApiError && e.isNetwork
          ? 'Offline: straight lines for now.'
          : "Path finding isn't available right now, so these are straight lines.";
    return { polyline: line.polyline, distanceM: line.distanceM, climbM: null, elevation: null, snapped: false, note: why };
  }
}

/** Your own routes over the last months, for the personal heatmap. */
export function usePersonalHeatmap(months: number) {
  return useQuery({
    queryKey: routeKeys.heatmap(months),
    queryFn: () => api.get<PersonalHeatmap>('/me/heatmap', { months }),
    // Keep the last map showing while another range loads.
    placeholderData: (prev) => prev,
    retry,
    staleTime: 5 * 60_000,
  });
}
