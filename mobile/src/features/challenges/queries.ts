import type {
  ChallengeLogInput,
  ChallengePreview,
  ChallengesHub,
  ChallengeSuggestion,
  JoinChallengeInput,
  Marathon,
  MarathonResult,
  MarathonStanding,
  MyChallenge,
  MyChallengeDetail,
  Post,
  ShareWinInput,
  StartChallengeInput,
  Win,
} from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';

/**
 * Challenges: Marathons (TGIF and Mandala, Mission and Ambition) and your own
 * personalised challenges, plus My Wins and Marathon History.
 */
export const chKeys = {
  all: ['challenges'] as const,
  hub: ['challenges', 'hub'] as const,
  marathon: (id: string) => ['challenges', 'marathon', id] as const,
  history: ['challenges', 'history'] as const,
  mine: ['challenges', 'mine'] as const,
  run: (id: string) => ['challenges', 'run', id] as const,
  preview: (id: string, post?: string) => ['challenges', 'preview', id, post ?? ''] as const,
  suggestions: ['challenges', 'suggestions'] as const,
  wins: ['challenges', 'wins'] as const,
  userWins: (handle: string) => ['challenges', 'wins', handle] as const,
};

export type MarathonDetail = Marathon & { standings: MarathonStanding[] };

export function useChallengesHub() {
  return useQuery({ queryKey: chKeys.hub, queryFn: () => api.get<ChallengesHub>('/challenges/hub') });
}

export function useMarathonDetail(id: string) {
  return useQuery({ queryKey: chKeys.marathon(id), queryFn: () => api.get<MarathonDetail>(`/marathons/${id}`), enabled: !!id });
}

export function useJoinMarathon(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (acceptTerms: boolean) => api.post<Marathon>(`/marathons/${id}/join`, { acceptTerms }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chKeys.all });
      void qc.invalidateQueries({ queryKey: ['vault'] });
    },
  });
}

export function useMarathonHistory() {
  return useQuery({ queryKey: chKeys.history, queryFn: () => api.get<MarathonResult[]>('/me/marathon-history') });
}

export function useMyChallenges() {
  return useQuery({ queryKey: chKeys.mine, queryFn: () => api.get<MyChallenge[]>('/challenges/personal/mine') });
}

export function useMyChallenge(runId: string) {
  return useQuery({ queryKey: chKeys.run(runId), queryFn: () => api.get<MyChallengeDetail>(`/challenges/personal/${runId}`), enabled: !!runId });
}

export function useChallengeSuggestions(enabled = true) {
  return useQuery({ queryKey: chKeys.suggestions, queryFn: () => api.get<ChallengeSuggestion[]>('/challenges/suggestions'), enabled, staleTime: 10 * 60_000 });
}

export function useStartChallenge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: StartChallengeInput) => api.post<MyChallenge>('/challenges/personal', input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: chKeys.all }),
  });
}

/** The swords button on a post: the challenge, never the creator's body numbers. */
export function useChallengePreview(defId: string, postId?: string) {
  return useQuery({
    queryKey: chKeys.preview(defId, postId),
    queryFn: () => api.get<ChallengePreview>(`/challenges/personal/defs/${defId}/preview`, postId ? { post: postId } : undefined),
    enabled: !!defId,
  });
}

export function useJoinChallenge(defId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: JoinChallengeInput) => api.post<MyChallenge>(`/challenges/personal/defs/${defId}/join`, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chKeys.all });
      void qc.invalidateQueries({ queryKey: ['feed'] });
    },
  });
}

export function useLogChallenge(runId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ChallengeLogInput) => api.post<MyChallengeDetail>(`/challenges/personal/${runId}/logs`, input),
    onSuccess: (detail) => {
      qc.setQueryData(chKeys.run(runId), detail);
      void qc.invalidateQueries({ queryKey: chKeys.hub });
      void qc.invalidateQueries({ queryKey: chKeys.mine });
      if (detail.state === 'won') void qc.invalidateQueries({ queryKey: chKeys.wins });
    },
  });
}

export function useDeleteChallengeLog(runId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (logId: string) => api.delete(`/challenges/personal/${runId}/logs/${logId}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: chKeys.run(runId) }),
  });
}

export function useLeaveChallenge(runId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post(`/challenges/personal/${runId}/leave`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: chKeys.all }),
  });
}

export function useMyWins() {
  return useQuery({ queryKey: chKeys.wins, queryFn: () => api.get<Win[]>('/me/wins') });
}

export function useUserWins(handle: string, enabled = true) {
  return useQuery({ queryKey: chKeys.userWins(handle), queryFn: () => api.get<Win[]>(`/users/${encodeURIComponent(handle)}/wins`), enabled: !!handle && enabled });
}

/** Share My Win: your caption, posted to the Home Feed. Personal wins carry the challenge so friends can join. */
export function useShareWin(winId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ShareWinInput) => api.post<Post>(`/me/wins/${winId}/share`, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chKeys.wins });
      void qc.invalidateQueries({ queryKey: ['feed'] });
    },
  });
}
