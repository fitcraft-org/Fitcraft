import type {
  AdminLifeStoryItem,
  AdminReelItem,
  AdminStoryUpdateItem,
  LifeStory,
  LifeStoryDecisionInput,
  ReelDecisionInput,
  ReviewFlag,
  ReviewQueueCounts,
  UpdateDecisionInput,
  UserRole,
} from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { lifeStoryKeys } from '@/features/life-stories/queries';
import { reelKeys } from '@/features/reels/queries';
import { api, ApiError } from '@/lib/api';
import { qk } from '@/lib/queryClient';

import { ruleLabel } from './format';

/** Only admins and moderators see the review queue; everyone else never fetches it. */
export const isStaff = (role: UserRole | null | undefined) => role === 'admin' || role === 'moderator';

export type ReelQueue = 'pending' | 'held';

/**
 * Held by the automatic check (AI, risky-claims rules or reports) and not yet
 * looked at by a person. `reviewedAt` is read as optional until it is in the
 * shared types; a server without it never claims this.
 */
export const isAutoHeld = (item: AdminReelItem) => item.exploreState === 'held' && (item as { reviewedAt?: string | null }).reviewedAt === null;

export const AUTO_HELD = 'Held by the automatic check';

export const adminKeys = {
  all: ['admin'] as const,
  counts: ['admin', 'review'] as const,
  stories: ['admin', 'life-stories', 'in_review'] as const,
  updates: ['admin', 'life-story-updates'] as const,
  reels: (state: ReelQueue) => ['admin', 'reels', state] as const,
  reports: ['admin', 'reports', 'open'] as const,
};

/** A moderator's lists change the moment someone else decides: keep them fresh without hammering the server. */
const FRESH = 15_000;

// ---------------------------------------------------------------- shapes

/** `GET /admin/reports?state=open`: one report with a preview of what was reported (docs/API.md › Admin). */
export interface AdminReport {
  id: string;
  reason: string;
  details: string | null;
  state: 'open' | 'actioned' | 'dismissed';
  createdAt: string;
  /** The reporter's handle (moderators only). */
  reporter: string;
  target: {
    type: string;
    id: string;
    preview: string;
    /** Whose it is: the account a suspension applies to. */
    authorId: string | null;
    imageUrl?: string | null;
    videoUrl?: string | null;
  };
}

/** Every open report on one thing, read and decided together (the server closes them together). */
export interface ReportGroup {
  /** `{type}:{id}` of the reported thing. */
  key: string;
  /** The newest report's id: the one the action is sent with. */
  id: string;
  target: AdminReport['target'];
  /** Newest first. */
  reports: AdminReport[];
  latestAt: string;
  urgent: boolean;
}

export type ReportAction = 'hide' | 'remove' | 'dismiss' | 'suspend_user';

/** Reasons that put a report at the top of the list. */
const URGENT = new Set(['child_safety', 'self_harm', 'eating_disorder', 'dangerous']);

export function groupReports(list: AdminReport[]): ReportGroup[] {
  const groups = new Map<string, ReportGroup>();
  for (const r of list) {
    const key = `${r.target.type}:${r.target.id}`;
    const g = groups.get(key);
    if (g) {
      g.reports.push(r);
      if (r.createdAt > g.latestAt) {
        g.latestAt = r.createdAt;
        g.id = r.id;
      }
      if (URGENT.has(r.reason)) g.urgent = true;
    } else {
      groups.set(key, { key, id: r.id, target: r.target, reports: [r], latestAt: r.createdAt, urgent: URGENT.has(r.reason) });
    }
  }
  const out = [...groups.values()];
  for (const g of out) g.reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // The most serious first, then what most people reported, then the newest.
  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.reports.length - a.reports.length || b.latestAt.localeCompare(a.latestAt));
}

// ---------------------------------------------------------------- normalising

const FLAG_SOURCES = new Set<ReviewFlag['source']>(['ai', 'rules', 'reports', 'new_member']);

/** Flags arrive as `ReviewFlag`s; the first build sent bare risky-claim codes (`medication`, `detox`). Both read the same. */
export function normaliseFlags(raw: unknown): ReviewFlag[] {
  if (!Array.isArray(raw)) return [];
  const out: ReviewFlag[] = [];
  for (const f of raw as unknown[]) {
    if (typeof f === 'string') out.push({ source: 'rules', label: ruleLabel(f) });
    else if (f && typeof f === 'object' && typeof (f as ReviewFlag).label === 'string') {
      const flag = f as ReviewFlag;
      out.push({ source: FLAG_SOURCES.has(flag.source) ? flag.source : 'rules', label: flag.label });
    }
  }
  return out;
}

type LegacyStoryItem = LifeStory & { flags?: unknown };

/** `GET /admin/life-stories` returns `AdminLifeStoryItem[]`; the first build returned `(LifeStory & { flags })[]`. Both work. */
function toStoryItem(x: AdminLifeStoryItem | LegacyStoryItem): AdminLifeStoryItem {
  if ('story' in x && x.story) return { story: x.story, flags: normaliseFlags(x.flags), submittedAt: x.submittedAt ?? x.story.mine?.submittedAt ?? null };
  const s = x as LegacyStoryItem;
  return { story: s, flags: normaliseFlags(s.flags), submittedAt: s.mine?.submittedAt ?? null };
}

function asList<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : [];
}

// ---------------------------------------------------------------- queries

/** `GET /admin/review`: how many of each kind are waiting. */
export function useReviewCounts(enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.counts,
    queryFn: () => api.get<ReviewQueueCounts>('/admin/review'),
    enabled,
    staleTime: FRESH,
    retry: false,
  });
}

/** Stories waiting for review, oldest sent first. */
export function useReviewStories(enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.stories,
    queryFn: async () => asList<AdminLifeStoryItem | LegacyStoryItem>(await api.get<unknown>('/admin/life-stories', { state: 'in_review' })).map(toStoryItem),
    enabled,
    staleTime: FRESH,
  });
}

/** "6 months later" updates waiting for review. */
export function useReviewUpdates(enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.updates,
    queryFn: async () => asList<AdminStoryUpdateItem>(await api.get<unknown>('/admin/life-story-updates')).map((u) => ({ ...u, flags: normaliseFlags(u.flags) })),
    enabled,
    staleTime: FRESH,
  });
}

/** Reels waiting for Explore (`pending`) or kept out of it (`held`). */
export function useReviewReels(state: ReelQueue, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.reels(state),
    queryFn: async () => asList<AdminReelItem>(await api.get<unknown>('/admin/reels', { state })).map((r) => ({ ...r, flags: normaliseFlags(r.flags) })),
    enabled,
    staleTime: FRESH,
  });
}

/** Open reports, grouped by what was reported. */
export function useOpenReports(enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.reports,
    queryFn: async () => groupReports(asList<AdminReport>(await api.get<unknown>('/admin/reports', { state: 'open' }))),
    enabled,
    staleTime: FRESH,
  });
}

// ---------------------------------------------------------------- decisions

/** Take a decided item out of a cached list at once, then let the server's counts catch up. */
function settle<T>(qc: QueryClient, key: readonly unknown[], keep: (x: T) => boolean) {
  qc.setQueryData<T[]>(key, (list) => (list ? list.filter(keep) : list));
  void qc.invalidateQueries({ queryKey: adminKeys.counts });
}

/** Plain words for a refused decision, or null to fall back to the usual message. */
export function decisionError(e: unknown, name = 'the member'): string | null {
  if (!(e instanceof ApiError)) return null;
  if (e.code === 'note_required') return `Add a note so ${name} knows what to change.`;
  if (e.code === 'invalid_transition' || e.code === 'not_published' || e.status === 409) return 'This was already decided, or it changed since you opened it. Go back and refresh the queue.';
  if (e.status === 404) return "This isn't in the queue any more. Someone may have reviewed it already.";
  if (e.status === 403) return 'Only FitCraft admins and moderators can do this.';
  return null;
}

export function useStoryDecision(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LifeStoryDecisionInput) => api.post<LifeStory>(`/admin/life-stories/${id}/decision`, input),
    onSuccess: (_story, input) => {
      if (input.decision !== 'feature' && input.decision !== 'unfeature') settle<AdminLifeStoryItem>(qc, adminKeys.stories, (x) => x.story.id !== id);
      void qc.invalidateQueries({ queryKey: lifeStoryKeys.all });
    },
  });
}

export function useUpdateDecision(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateDecisionInput) => api.post<unknown>(`/admin/life-story-updates/${id}/decision`, input),
    onSuccess: () => {
      settle<AdminStoryUpdateItem>(qc, adminKeys.updates, (x) => x.update.id !== id);
      void qc.invalidateQueries({ queryKey: lifeStoryKeys.all });
    },
  });
}

export function useReelDecision(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ReelDecisionInput) => api.post<unknown>(`/admin/reels/${id}/decision`, input),
    onSuccess: (_r, input) => {
      settle<AdminReelItem>(qc, adminKeys.reels('pending'), (x) => x.reel.id !== id);
      settle<AdminReelItem>(qc, adminKeys.reels('held'), (x) => x.reel.id !== id);
      if (input.decision === 'hold') void qc.invalidateQueries({ queryKey: adminKeys.reels('held') });
      void qc.invalidateQueries({ queryKey: reelKeys.all });
    },
  });
}

/** Hide, remove, dismiss or suspend: the server closes every open report on the same thing. */
export function useReportAction(group: ReportGroup | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: ReportAction) => {
      if (!group) return Promise.reject(new Error('This report is no longer open.'));
      return api.post<void>(`/admin/reports/${group.id}/action`, { action });
    },
    onSuccess: (_v, action) => {
      if (group) settle<ReportGroup>(qc, adminKeys.reports, (g) => g.key !== group.key);
      if (action === 'hide' || action === 'remove') {
        // What members see has changed: their lists refetch when next shown.
        void qc.invalidateQueries({ queryKey: qk.feed });
        void qc.invalidateQueries({ queryKey: reelKeys.all });
        void qc.invalidateQueries({ queryKey: lifeStoryKeys.all });
        void qc.invalidateQueries({ queryKey: ['stories'] });
      }
    },
  });
}
