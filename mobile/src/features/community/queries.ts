import type {
  ChallengeSummary,
  CheckinInput,
  ClubSummary,
  EnrolmentToday,
  ExpertDetail,
  ExpertRequest,
  ExpertRequestInput,
  ExpertSummary,
  MilestoneSummary,
} from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';
import { deviceTimeZone } from '@/lib/time';

export type ClubDetail = ClubSummary & { program: { title: string; description: string; durationDays: number } | null };

/** The four stages of the 40-day programme (product plan §2.7). */
export const CLUB_STAGES = [
  { name: 'Foundation', from: 1, to: 10, body: 'Build the habit with short, achievable daily tasks.' },
  { name: 'Consistency', from: 11, to: 20, body: 'Show up on most days. Missing one day never resets your progress.' },
  { name: 'Progress', from: 21, to: 30, body: 'Step up gently: a little longer, a little more often.' },
  { name: 'Continuation', from: 31, to: 40, body: 'Make the routine your own so it lasts beyond the club.' },
] as const;

// ---------------------------------------------------------------- clubs

export function useClubs() {
  return useQuery({ queryKey: qk.clubs, queryFn: () => api.get<ClubSummary[]>('/clubs') });
}

export function useClub(slug: string) {
  return useQuery({ queryKey: qk.club(slug), queryFn: () => api.get<ClubDetail>(`/clubs/${slug}`) });
}

export function useJoinClub() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => api.post<EnrolmentToday>(`/clubs/${slug}/join`, { timeZone: deviceTimeZone() }),
    onSuccess: (today, slug) => {
      qc.setQueryData(qk.enrolmentToday(today.enrolmentId), today);
      void qc.invalidateQueries({ queryKey: qk.clubs });
      void qc.invalidateQueries({ queryKey: qk.club(slug) });
      void qc.invalidateQueries({ queryKey: qk.journey });
    },
  });
}

export function useEnrolmentToday(id: string | null | undefined) {
  return useQuery({
    queryKey: qk.enrolmentToday(id ?? ''),
    queryFn: () => api.get<EnrolmentToday>(`/enrolments/${id}/today`),
    enabled: !!id,
  });
}

export function useCheckin(enrolmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CheckinInput) => api.post<EnrolmentToday>(`/enrolments/${enrolmentId}/checkins`, input),
    onSuccess: (today) => {
      qc.setQueryData(qk.enrolmentToday(enrolmentId), today);
      void qc.invalidateQueries({ queryKey: qk.milestones(enrolmentId) });
      void qc.invalidateQueries({ queryKey: qk.journey });
    },
  });
}

export function useMilestones(id: string) {
  return useQuery({ queryKey: qk.milestones(id), queryFn: () => api.get<MilestoneSummary>(`/enrolments/${id}/milestones`) });
}

export function useLeaveClub() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enrolmentId: string) => api.post<void>(`/enrolments/${enrolmentId}/leave`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.clubs });
      void qc.invalidateQueries({ queryKey: ['club'] });
      void qc.invalidateQueries({ queryKey: ['enrolment'] });
      void qc.invalidateQueries({ queryKey: qk.journey });
    },
  });
}

// ---------------------------------------------------------------- challenges

export function useChallenges() {
  return useQuery({ queryKey: qk.challenges, queryFn: () => api.get<ChallengeSummary[]>('/challenges') });
}

export function useChallenge(slug: string) {
  return useQuery({ queryKey: qk.challenge(slug), queryFn: () => api.get<ChallengeSummary>(`/challenges/${slug}`) });
}

export function useJoinChallenge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => api.post<ChallengeSummary>(`/challenges/${slug}/join`),
    onSuccess: (c) => {
      qc.setQueryData(qk.challenge(c.slug), c);
      void qc.invalidateQueries({ queryKey: qk.challenges });
      // Feed posts carrying this challenge show whether you're in it.
      void qc.invalidateQueries({ queryKey: qk.feed });
    },
  });
}

// ---------------------------------------------------------------- experts

export function useExperts(filters: { discipline?: string; language?: string }) {
  return useQuery({ queryKey: qk.experts(filters), queryFn: () => api.get<ExpertSummary[]>('/experts', filters) });
}

export function useExpert(userId: string) {
  return useQuery({ queryKey: qk.expert(userId), queryFn: () => api.get<ExpertDetail>(`/experts/${userId}`) });
}

export function useSendExpertRequest(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ExpertRequestInput) => api.post<ExpertRequest>(`/experts/${userId}/requests`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.expertRequests }),
  });
}
