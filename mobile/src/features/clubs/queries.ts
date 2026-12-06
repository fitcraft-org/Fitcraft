import type {
  CheckpointDay,
  CheckpointDetail,
  CheckpointInput,
  CircleCheckin,
  CircleCheckinInput,
  CircleDetail,
  ClubDetail,
  ClubsDiscover,
  ClubsHome,
  CreateCircleInput,
  CreateClubInput,
  CreateSessionInput,
  DemoTools,
  EnrolmentToday,
  ExpertHome,
  ExpertMemberDetail,
  ExpertMemberRow,
  ExpertSession,
  PremiumState,
  ProgramDetail,
} from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { deviceTimeZone } from '@/lib/time';
import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';

/**
 * Clubs (FitCraft 2.0): My Clubs and Discover, club pages, 40-day programs and
 * their checkpoints, Circles, expert sessions, the expert review, and the
 * Premium (demo) switch.
 */
export const clubKeys = {
  all: ['clubs'] as const,
  home: ['clubs', 'home'] as const,
  discover: ['clubs', 'discover'] as const,
  club: (slug: string) => ['clubs', 'club', slug] as const,
  program: (slug: string) => ['clubs', 'program', slug] as const,
  enrolment: (id: string) => ['clubs', 'enrolment', id] as const,
  checkpoint: (id: string, day: number) => ['clubs', 'enrolment', id, 'checkpoint', day] as const,
  circle: (id: string) => ['clubs', 'circle', id] as const,
  session: (id: string) => ['clubs', 'session', id] as const,
  expert: ['clubs', 'expert'] as const,
  expertMembers: (slug: string) => ['clubs', 'expert', 'members', slug] as const,
  expertMember: (id: string) => ['clubs', 'expert', 'member', id] as const,
};

/** Everything under Clubs changes together often enough that one refresh is simplest. */
const refreshClubs = (qc: QueryClient) => qc.invalidateQueries({ queryKey: clubKeys.all });

// ---------------------------------------------------------------- landing and clubs

export function useClubsHome() {
  return useQuery({ queryKey: clubKeys.home, queryFn: () => api.get<ClubsHome>('/clubs/home') });
}

export function useClubsDiscover() {
  return useQuery({ queryKey: clubKeys.discover, queryFn: () => api.get<ClubsDiscover>('/clubs/discover') });
}

export function useClubDetail(slug: string) {
  return useQuery({ queryKey: clubKeys.club(slug), queryFn: () => api.get<ClubDetail>(`/clubs/${slug}`), enabled: !!slug });
}

export function useProgramDetail(slug: string) {
  return useQuery({ queryKey: clubKeys.program(slug), queryFn: () => api.get<ProgramDetail>(`/clubs/${slug}/program`), enabled: !!slug });
}

/** Join the club (free): the discussion, check-ins and Circles. */
export function useJoinClubDiscussion(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ClubDetail>(`/clubs/${slug}/membership`, { timeZone: deviceTimeZone() }),
    onSuccess: (club) => {
      qc.setQueryData(clubKeys.club(slug), club);
      void refreshClubs(qc);
      void qc.invalidateQueries({ queryKey: qk.journey });
    },
  });
}

export function useLeaveClubDiscussion(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>(`/clubs/${slug}/membership`),
    onSuccess: () => {
      void refreshClubs(qc);
      void qc.invalidateQueries({ queryKey: qk.journey });
    },
  });
}

/** Premium enrolment in an expert-led club or a 40-day cohort. */
export function useEnrolClub(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (cohortId: string | undefined) => api.post<EnrolmentToday>(`/clubs/${slug}/enrol`, { cohortId, timeZone: deviceTimeZone(), consent: true }),
    onSuccess: (e) => {
      qc.setQueryData(clubKeys.enrolment(e.enrolmentId), e);
      void refreshClubs(qc);
      void qc.invalidateQueries({ queryKey: qk.journey });
    },
  });
}

export function useCreateClub() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateClubInput) => api.post<ClubDetail>('/clubs', input),
    onSuccess: () => void refreshClubs(qc),
  });
}

// ---------------------------------------------------------------- program and checkpoints

export function useProgramToday(id: string | null | undefined) {
  return useQuery({ queryKey: clubKeys.enrolment(id ?? ''), queryFn: () => api.get<EnrolmentToday>(`/enrolments/${id}/today`), enabled: !!id });
}

export function useCheckInTask(enrolmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    // Keys are unique per enrolment, so the task id itself is a stable key: a retried tap never doubles.
    mutationFn: (taskId: string) => api.post<EnrolmentToday>(`/enrolments/${enrolmentId}/checkins`, { taskId, idempotencyKey: taskId }),
    onSuccess: (e) => {
      qc.setQueryData(clubKeys.enrolment(enrolmentId), e);
      void qc.invalidateQueries({ queryKey: clubKeys.home });
      void qc.invalidateQueries({ queryKey: qk.journey });
    },
  });
}

export function useCheckpoint(enrolmentId: string, day: CheckpointDay | null) {
  return useQuery({
    queryKey: clubKeys.checkpoint(enrolmentId, day ?? -1),
    queryFn: () => api.get<CheckpointDetail>(`/enrolments/${enrolmentId}/checkpoints/${day}`),
    enabled: !!enrolmentId && day != null,
  });
}

export function useSubmitCheckpoint(enrolmentId: string, day: CheckpointDay) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CheckpointInput) => api.put<CheckpointDetail>(`/enrolments/${enrolmentId}/checkpoints/${day}`, input),
    onSuccess: (c) => {
      qc.setQueryData(clubKeys.checkpoint(enrolmentId, day), c);
      void qc.invalidateQueries({ queryKey: clubKeys.enrolment(enrolmentId) });
      void qc.invalidateQueries({ queryKey: clubKeys.home });
      if (day === 40) void qc.invalidateQueries({ queryKey: ['challenges', 'wins'] });
    },
  });
}

/** Demo (sample clubs only): move to the next checkpoint. */
export function useJumpAhead(enrolmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<EnrolmentToday>(`/enrolments/${enrolmentId}/jump`, {}),
    onSuccess: (e) => {
      qc.setQueryData(clubKeys.enrolment(enrolmentId), e);
      void refreshClubs(qc);
    },
  });
}

export function useLeaveProgram(enrolmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>(`/enrolments/${enrolmentId}/leave`, {}),
    onSuccess: () => {
      void refreshClubs(qc);
      void qc.invalidateQueries({ queryKey: qk.journey });
    },
  });
}

// ---------------------------------------------------------------- circles

export function useCircle(id: string) {
  return useQuery({
    queryKey: clubKeys.circle(id),
    queryFn: () => api.get<CircleDetail>(`/circles/${id}`),
    enabled: !!id,
    // Sample Circles approve a request after about 30 seconds; look again while it's pending.
    refetchInterval: (q) => (q.state.data?.sample && q.state.data.myStatus === 'pending' ? 10_000 : false),
  });
}

function useCircleMutation<V>(id: string, fn: (v: V) => Promise<CircleDetail | void>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (c) => {
      if (c) qc.setQueryData(clubKeys.circle(id), c);
      void refreshClubs(qc);
    },
  });
}

export function useCreateCircle(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCircleInput) => api.post<CircleDetail>(`/clubs/${slug}/circles`, input),
    onSuccess: (c) => {
      qc.setQueryData(clubKeys.circle(c.id), c);
      void refreshClubs(qc);
    },
  });
}

export const useRequestCircle = (id: string) => useCircleMutation(id, (note: string | undefined) => api.post<CircleDetail>(`/circles/${id}/requests`, { note: note || undefined }));
export const useWithdrawRequest = (id: string) => useCircleMutation(id, () => api.delete<CircleDetail>(`/circles/${id}/requests/mine`));
export const useDecideRequest = (id: string) =>
  useCircleMutation(id, ({ userId, approve }: { userId: string; approve: boolean }) => api.post<CircleDetail>(`/circles/${id}/requests/${userId}/${approve ? 'approve' : 'decline'}`, {}));
export const useRemoveCircleMember = (id: string) => useCircleMutation(id, (userId: string) => api.delete<CircleDetail>(`/circles/${id}/members/${userId}`));
export const useLeaveCircle = (id: string) => useCircleMutation(id, () => api.post<void>(`/circles/${id}/leave`, {}));
export const useCloseCircle = (id: string) => useCircleMutation(id, () => api.delete<void>(`/circles/${id}`));

export function useCircleCheckin(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CircleCheckinInput) => api.post<CircleCheckin>(`/circles/${id}/checkins`, input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: clubKeys.circle(id) }),
  });
}

export function useCheerCheckin(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ checkinId, on }: { checkinId: string; on: boolean }) => api.put<CircleCheckin>(`/circles/${id}/checkins/${checkinId}/cheer`, { on }),
    onMutate: ({ checkinId, on }) => {
      qc.setQueryData<CircleDetail>(clubKeys.circle(id), (c) =>
        c?.checkins
          ? { ...c, checkins: c.checkins.map((k) => (k.id === checkinId ? { ...k, cheeredByMe: on, cheers: Math.max(0, k.cheers + (on ? 1 : -1)) } : k)) }
          : c,
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: clubKeys.circle(id) }),
  });
}

// ---------------------------------------------------------------- expert sessions

export function useClubSession(id: string) {
  return useQuery({ queryKey: clubKeys.session(id), queryFn: () => api.get<ExpertSession>(`/club-sessions/${id}`), enabled: !!id, refetchInterval: 60_000 });
}

export function useSessionReminder(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => api.put<ExpertSession>(`/club-sessions/${id}/reminder`, { on }),
    onSuccess: (s) => {
      qc.setQueryData(clubKeys.session(id), s);
      void qc.invalidateQueries({ queryKey: clubKeys.home });
      void qc.invalidateQueries({ queryKey: clubKeys.discover });
    },
  });
}

export function useCreateSession(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSessionInput) => api.post<ExpertSession>(`/clubs/${slug}/sessions`, input),
    onSuccess: () => void refreshClubs(qc),
  });
}

export function useCancelSession(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>(`/club-sessions/${id}`),
    onSuccess: () => void refreshClubs(qc),
  });
}

// ---------------------------------------------------------------- expert review

export function useExpertHome(enabled = true) {
  return useQuery({ queryKey: clubKeys.expert, queryFn: () => api.get<ExpertHome>('/expert/home'), enabled });
}

export function useExpertMembers(slug: string | null) {
  return useQuery({ queryKey: clubKeys.expertMembers(slug ?? ''), queryFn: () => api.get<ExpertMemberRow[]>(`/expert/clubs/${slug}/members`), enabled: !!slug });
}

export function useExpertMember(enrolmentId: string) {
  return useQuery({ queryKey: clubKeys.expertMember(enrolmentId), queryFn: () => api.get<ExpertMemberDetail>(`/expert/enrolments/${enrolmentId}`), enabled: !!enrolmentId });
}

export function useExpertNote(enrolmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ day, body }: { day: CheckpointDay; body: string }) => api.put<CheckpointDetail>(`/expert/enrolments/${enrolmentId}/checkpoints/${day}/note`, { body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: clubKeys.expert }),
  });
}

// ---------------------------------------------------------------- premium (demo) and demo tools

export function useSetPremium() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (active: boolean) => api.put<PremiumState>('/me/premium', { active }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.me });
      void refreshClubs(qc);
    },
  });
}

export function useSetDemoTools() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: DemoTools) => api.put<DemoTools>('/me/demo', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.me });
      void refreshClubs(qc);
    },
  });
}
