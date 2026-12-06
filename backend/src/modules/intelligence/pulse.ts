import {
  INTEL_DOMAINS,
  type DataConfidence,
  type InsightAction,
  type InsightFeedback,
  type IntelDomain,
  type Pulse,
} from '@fitcraft/shared';
import { fingerprintOf, type Candidate } from './rules';

/**
 * Choosing the one Pulse: ranking, exclusions, the non-insight states and
 * when to recompute. Pure; the service supplies the history and the clock.
 */

/**
 * Provisional ranking weights. Score = relevance + actionability + evidence
 * quality + novelty − penalties, each term 0–1 times its weight. These are a
 * first guess, kept in one place so they can be tuned once real "useful" /
 * "not useful" feedback exists.
 */
export const PULSE_WEIGHTS = {
  /** Tied to an active goal, 40-day enrolment or challenge. */
  relevance: 0.35,
  /** There is one clear thing to do now. */
  actionability: 0.25,
  /** SUFFICIENT counts 1, PARTIAL 0.5. LIMITED is never shown at all. */
  evidence: 0.25,
  /** Never shown before 1; the insight that is the Pulse now 0.5 (keeps it steady); seen before 0. */
  novelty: 0.15,
  /** Subtracted when the same rule was the Pulse in the last `REPETITION_DAYS` with other facts. */
  repetition: 0.15,
  /** Subtracted when the member marked this rule "not useful" in the last `NOT_USEFUL_DAYS`. */
  notUseful: 0.5,
} as const;

/** A rule the member dismissed is left out for this long. */
export const DISMISS_DAYS = 14;
/** "Not useful" lowers a rule's score for this long. */
export const NOT_USEFUL_DAYS = 30;
/** Once shown, an insight may stay the Pulse this long (`review_after`). */
export const REVIEW_DAYS = 3;
/** After that, the same facts are not news for this long (counted from when it was shown). */
export const REPEAT_COOLDOWN_DAYS = 14;
/** The window for the repetition penalty. */
export const REPETITION_DAYS = 3;
/** A stored Pulse older than this is recomputed even when no record changed. */
export const PULSE_MAX_AGE_HOURS = 24;

const DAY_MS = 86_400_000;

const EVIDENCE_SCORE: Record<DataConfidence, number> = { SUFFICIENT: 1, PARTIAL: 0.5, LIMITED: 0 };

/** What the member has already seen and said, as the ranking needs it. */
export interface PulseHistory {
  /** Stored insights (not withdrawn) with when they were shown. */
  insights: { fingerprint: string; ruleKey: string; shownAt: Date | null; reviewAfter: Date | null }[];
  /** Feedback with the rule it was about. */
  /** Feedback with the rule and the insight (fingerprint) it was about. */
  feedback: { ruleKey: string; fingerprint?: string; kind: InsightFeedback; at: Date }[];
}

export type Exclusion = 'dismissed' | 'not_useful' | 'recently_shown';

export interface ScoredCandidate {
  candidate: Candidate;
  fingerprint: string;
  score: number;
}

/** Why a candidate is left out, or null when it may be shown. */
export function exclusionOf(c: Candidate, fingerprint: string, history: PulseHistory, now: Date): Exclusion | null {
  const since = now.getTime() - DISMISS_DAYS * DAY_MS;
  if (history.feedback.some((f) => f.ruleKey === c.ruleKey && f.kind === 'dismissed' && f.at.getTime() >= since)) return 'dismissed';
  // The exact observation marked "not useful" is not shown again; the rule itself is only lowered (see scoreOf).
  const notUsefulSince = now.getTime() - NOT_USEFUL_DAYS * DAY_MS;
  if (history.feedback.some((f) => f.fingerprint === fingerprint && f.kind === 'not_useful' && f.at.getTime() >= notUsefulSince)) return 'not_useful';
  const seen = history.insights.find((i) => i.fingerprint === fingerprint);
  if (seen?.shownAt) {
    const reviewAfter = seen.reviewAfter?.getTime() ?? seen.shownAt.getTime() + REVIEW_DAYS * DAY_MS;
    const cooldownEnds = seen.shownAt.getTime() + REPEAT_COOLDOWN_DAYS * DAY_MS;
    if (now.getTime() >= reviewAfter && now.getTime() < cooldownEnds) return 'recently_shown';
  }
  return null;
}

/** The ranking score of a candidate that is not excluded. */
export function scoreOf(c: Candidate, fingerprint: string, history: PulseHistory, now: Date): number {
  const w = PULSE_WEIGHTS;
  const seen = history.insights.find((i) => i.fingerprint === fingerprint);
  const current = seen?.shownAt && now.getTime() < (seen.reviewAfter?.getTime() ?? 0);
  const novelty = !seen?.shownAt ? 1 : current ? 0.5 : 0;
  const repeatSince = now.getTime() - REPETITION_DAYS * DAY_MS;
  const repeated = history.insights.some(
    (i) => i.ruleKey === c.ruleKey && i.fingerprint !== fingerprint && i.shownAt != null && i.shownAt.getTime() >= repeatSince,
  );
  const notUsefulSince = now.getTime() - NOT_USEFUL_DAYS * DAY_MS;
  const notUseful = history.feedback.some((f) => f.ruleKey === c.ruleKey && f.kind === 'not_useful' && f.at.getTime() >= notUsefulSince);
  const score =
    w.relevance * c.relevance +
    w.actionability * c.actionability +
    w.evidence * EVIDENCE_SCORE[c.confidence] +
    w.novelty * novelty -
    (repeated ? w.repetition : 0) -
    (notUseful ? w.notUseful : 0);
  return Math.round(score * 1000) / 1000;
}

/** Candidates that may be shown, best first (ties: rule order, then fingerprint), and the excluded ones. */
export function rankCandidates(candidates: readonly Candidate[], history: PulseHistory, now: Date) {
  const ranked: ScoredCandidate[] = [];
  const excluded: { fingerprint: string; ruleKey: string; reason: Exclusion }[] = [];
  candidates.forEach((candidate) => {
    if (candidate.confidence === 'LIMITED') return;
    const fingerprint = fingerprintOf(candidate);
    const reason = exclusionOf(candidate, fingerprint, history, now);
    if (reason) excluded.push({ fingerprint, ruleKey: candidate.ruleKey, reason });
    else ranked.push({ candidate, fingerprint, score: scoreOf(candidate, fingerprint, history, now) });
  });
  const order = new Map(candidates.map((c, i) => [c, i]));
  ranked.sort((a, b) => b.score - a.score || order.get(a.candidate)! - order.get(b.candidate)! || (a.fingerprint < b.fingerprint ? -1 : 1));
  return { ranked, excluded };
}

// ---------------------------------------------------------------- states

export type PulseDecision =
  | { state: 'INSIGHT_READY'; pick: ScoredCandidate }
  | { state: 'NEW_USER' }
  | { state: 'LIMITED_DATA'; paused: boolean }
  | { state: 'QUIET' };

export interface DecisionInput {
  domains: Record<IntelDomain, boolean>;
  /** No active goal, no active enrolment and fewer than 3 activities ever. */
  newUser: boolean;
  candidates: readonly Candidate[];
  history: PulseHistory;
  now: Date;
}

/** Fewer activities than this (with no goal and no enrolment) is a new member. */
export const NEW_USER_MAX_ACTIVITIES = 3;

export function isNewUser(x: { activeGoals: number; activeEnrolments: number; activitiesEver: number }): boolean {
  return x.activeGoals === 0 && x.activeEnrolments === 0 && x.activitiesEver < NEW_USER_MAX_ACTIVITIES;
}

/**
 * The Pulse state. Everything off → LIMITED_DATA (paused); a new member →
 * NEW_USER; no candidate meets its threshold → LIMITED_DATA; every candidate
 * dismissed or already seen → QUIET; otherwise the best candidate.
 */
export function decidePulse(input: DecisionInput): PulseDecision {
  if (!INTEL_DOMAINS.some((d) => input.domains[d])) return { state: 'LIMITED_DATA', paused: true };
  if (input.newUser) return { state: 'NEW_USER' };
  const shown = input.candidates.filter((c) => c.confidence !== 'LIMITED');
  if (!shown.length) return { state: 'LIMITED_DATA', paused: false };
  const { ranked } = rankCandidates(shown, input.history, input.now);
  const pick = ranked[0];
  return pick ? { state: 'INSIGHT_READY', pick } : { state: 'QUIET' };
}

interface StateCopy {
  title: string;
  observation: string;
  meaning: string;
  action: InsightAction;
  dataConfidence: DataConfidence;
}

/** Copy for the states without an insight. The app mirrors these in its fixtures. */
export const STATE_COPY: Record<'NEW_USER' | 'LIMITED_DATA' | 'PAUSED' | 'QUIET', StateCopy> = {
  NEW_USER: {
    title: 'Welcome to Intelligence',
    observation: 'Set a goal or record a few sessions, and observations from your own records will appear here.',
    meaning: 'Nothing here is guessed: every observation comes from what you record.',
    action: { label: 'Set your first goal', type: 'SET_FIRST_GOAL', targetId: null },
    dataConfidence: 'LIMITED',
  },
  LIMITED_DATA: {
    title: 'Still learning your rhythm',
    observation: "There isn't enough in your records yet for a reliable observation.",
    meaning: 'A few more recorded sessions or logs will give Intelligence something solid to work with.',
    action: { label: 'Open tracker', type: 'OPEN_ACTIVITY_TRACKER', targetId: null },
    dataConfidence: 'LIMITED',
  },
  PAUSED: {
    title: 'Intelligence is paused',
    observation: "You've turned off every kind of record Intelligence can read.",
    meaning: 'Turn one back on to see observations here again.',
    action: { label: 'Choose what it reads', type: 'OPEN_INTELLIGENCE', targetId: null },
    dataConfidence: 'LIMITED',
  },
  QUIET: {
    title: 'All caught up',
    observation: 'No new insight needs your attention.',
    meaning: 'New observations appear here when your records show something new.',
    action: { label: 'Open Intelligence', type: 'OPEN_INTELLIGENCE', targetId: null },
    dataConfidence: 'SUFFICIENT',
  },
};

/** A Pulse for a state without an insight. */
export function statePulse(decision: Exclude<PulseDecision, { state: 'INSIGHT_READY' }>, at: Date): Pulse {
  const copy = decision.state === 'LIMITED_DATA' && decision.paused ? STATE_COPY.PAUSED : STATE_COPY[decision.state];
  return {
    id: null,
    state: decision.state,
    category: null,
    ruleKey: null,
    title: copy.title,
    observation: copy.observation,
    meaning: copy.meaning,
    action: copy.action,
    observedWindow: null,
    dataConfidence: copy.dataConfidence,
    updatedAt: at.toISOString(),
  };
}

// ---------------------------------------------------------------- refresh and domains

/** Recompute when nothing is stored, it is older than 24 h, or a source record (or the local day) changed since. */
export function needsRecompute(stored: { computedAt: Date; stamp: string } | null, stamp: string, now: Date): boolean {
  if (!stored) return true;
  if (now.getTime() - stored.computedAt.getTime() >= PULSE_MAX_AGE_HOURS * 3_600_000) return true;
  return stored.stamp !== stamp;
}

/** Stored domains with anything missing or malformed treated as on. */
export function normalizeDomains(raw: unknown): Record<IntelDomain, boolean> {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(INTEL_DOMAINS.map((d) => [d, src[d] !== false])) as Record<IntelDomain, boolean>;
}

/** Domains that were on before and are off after: insights that read them are withdrawn. */
export function turnedOff(before: Record<IntelDomain, boolean>, after: Record<IntelDomain, boolean>): IntelDomain[] {
  return INTEL_DOMAINS.filter((d) => before[d] && !after[d]);
}

/** True when an insight read a domain that is now off. */
export const usesDisabledDomain = (domains: readonly string[], enabled: Record<IntelDomain, boolean>) =>
  domains.some((d) => (INTEL_DOMAINS as readonly string[]).includes(d) && !enabled[d as IntelDomain]);
