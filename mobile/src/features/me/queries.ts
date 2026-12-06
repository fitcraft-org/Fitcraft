import type {
  BodyMetricsInput,
  ConsentPurpose,
  ConsentUpdateInput,
  ExpertRequest,
  Journey,
  Me,
  OnboardingInput,
  UpdateProfileInput,
} from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAuth } from '@/features/auth/AuthProvider';
import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';
import { deviceTimeZone, todayIn } from '@/lib/time';

/** Version of the consent texts shown in the app. Bump when the wording changes. */
export const CONSENT_VERSION = '2026-10-v1';

/** Last /me response, kept for the moment between sign-out and the auth gate unmounting screens. */
let lastKnownMe: Me | null = null;

export function useMe() {
  const { session } = useAuth();
  return useQuery({
    queryKey: qk.me,
    queryFn: async () => {
      const me = await api.get<Me>('/me');
      lastKnownMe = me;
      return me;
    },
    enabled: !!session,
    staleTime: 60_000,
  });
}

/**
 * The signed-in member. Only call below the auth gate, where `/me` has loaded.
 * Falls back to the last loaded value while the cache is being cleared on sign-out.
 */
export function useMeData(): Me {
  const { data } = useMe();
  const me = data ?? lastKnownMe;
  if (!me) throw new Error('useMeData used before /me loaded');
  return me;
}

/** The member's time zone and today's local date. */
export function useToday(): { timeZone: string; today: string } {
  const { data } = useMe();
  const timeZone = data?.timeZone ?? deviceTimeZone();
  return { timeZone, today: todayIn(timeZone) };
}

export function useUnits() {
  return useMe().data?.units ?? 'metric';
}

export function useJourney() {
  return useQuery({ queryKey: qk.journey, queryFn: () => api.get<Journey>('/me/journey') });
}

export function useOnboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OnboardingInput) => api.post<Me>('/me/onboarding', input),
    onSuccess: (me) => qc.setQueryData(qk.me, me),
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProfileInput) => api.patch<Me>('/me', input),
    onSuccess: (me) => {
      qc.setQueryData(qk.me, me);
      void qc.invalidateQueries({ queryKey: ['day'] });
      void qc.invalidateQueries({ queryKey: qk.journey });
    },
  });
}

export function useUpdateBodyMetrics() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: BodyMetricsInput) => api.put<Me>('/me/body-metrics', input),
    onSuccess: (me) => qc.setQueryData(qk.me, me),
  });
}

export function useSetConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { purpose: ConsentPurpose; granted: boolean }) =>
      api.post<Me>('/me/consents', { ...input, version: CONSENT_VERSION } satisfies ConsentUpdateInput),
    onSuccess: (me) => qc.setQueryData(qk.me, me),
  });
}

export function useRequestDeletion() {
  return useMutation({ mutationFn: () => api.post<{ scheduledFor: string }>('/me/deletion') });
}

export function useHandleAvailable(handle: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.handleAvailable(handle),
    queryFn: () => api.get<{ available: boolean }>('/me/handle-available', { handle }),
    enabled,
    staleTime: 60_000,
  });
}

// ---------------------------------------------------------------- privacy zones

/** Response shape from docs/API.md (no DTO in @fitcraft/shared yet). */
export interface PrivacyZone {
  id: string;
  label: string;
  lat: number;
  lng: number;
  radiusM: number;
}

export function usePrivacyZones() {
  return useQuery({ queryKey: qk.privacyZones, queryFn: () => api.get<PrivacyZone[]>('/me/privacy-zones') });
}

export function useCreatePrivacyZone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<PrivacyZone, 'id'>) => api.post<PrivacyZone>('/me/privacy-zones', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.privacyZones }),
  });
}

export function useDeletePrivacyZone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/me/privacy-zones/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.privacyZones }),
  });
}

export function useMyExpertRequests() {
  return useQuery({ queryKey: qk.expertRequests, queryFn: () => api.get<ExpertRequest[]>('/me/expert-requests') });
}

export { todayIn };
