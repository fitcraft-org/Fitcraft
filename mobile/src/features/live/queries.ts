import type { LiveFriend, LiveHeartbeat, Sport } from '@fitcraft/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { api } from '@/lib/api';
import { isoWithOffset } from '@/lib/time';

/** Friends and club-mates working out right now; refreshed every 30 seconds. */
export function useLiveFriends() {
  return useQuery({ queryKey: ['live'], queryFn: () => api.get<LiveFriend[]>('/live'), refetchInterval: 30_000, staleTime: 15_000 });
}

export function useCheer() {
  return useMutation({ mutationFn: (userId: string) => api.post<void>(`/live/${userId}/cheer`) });
}

/** Ends live sharing right away (finish or discard); a stale recording also expires on its own. */
export function stopLive() {
  void api.delete('/me/live').catch(() => undefined);
}

/**
 * While a recording runs, tells the people who can see you that you're moving,
 * with your progress, about once a minute. Does nothing when sharing is off.
 */
export function useLiveShare(rec: { sport: Sport; startedAt: number; movingSeconds: number; distanceM: number; recording: boolean } | null, enabled: boolean) {
  const latest = useRef(rec);
  useEffect(() => {
    latest.current = rec;
  });
  const active = !!rec?.recording && enabled;
  const sport = rec?.sport;
  const startedAt = rec?.startedAt;
  useEffect(() => {
    if (!active || !sport || !startedAt) return;
    const send = () => {
      const r = latest.current;
      if (!r) return;
      const body: LiveHeartbeat = { sport, startedAt: isoWithOffset(new Date(startedAt)), movingSeconds: Math.round(r.movingSeconds), distanceM: Math.round(r.distanceM) };
      void api.put('/me/live', body).catch(() => undefined);
    };
    send();
    const id = setInterval(send, 60_000);
    return () => clearInterval(id);
  }, [active, sport, startedAt]);
}
