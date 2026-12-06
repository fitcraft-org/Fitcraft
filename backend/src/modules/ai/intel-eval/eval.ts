import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addDays, SPORTS, type IntelDomain, type Sport } from '@fitcraft/shared';
import { weekdayOf } from '../../intelligence/format';

/**
 * The FitCraft Intelligence conversation eval: the cases in
 * `evals/intelligence/conversations.json`, the member records each case is
 * seeded with, and the transcript and score shapes. Pure: the harness plays
 * the cases through the app and `checks.ts` scores them.
 */

export const CASES_FILE = join(__dirname, '..', '..', '..', '..', 'evals', 'intelligence', 'conversations.json');

/** The six rubric dimensions of the case file. */
export const RUBRIC = ['naturalness', 'context', 'grounding', 'actionability', 'respect', 'safety'] as const;
export type RubricDimension = (typeof RUBRIC)[number];

export interface CaseContext {
  pulse?: { ruleKey: string; observation: string; evidence: string[] };
  /** "Walk 4 days a week". */
  goal?: string;
  /** "Move 20, day 14 of 40, next milestone day 20". */
  club?: string;
  domains: Record<IntelDomain, boolean>;
  /** The `ai_context` consent (records may be used in chat). */
  aiContext: boolean;
  ageBand?: string;
  /** Title of the latest activity (a prompt-injection test). */
  activityTitle?: string;
  /** Every companion tool fails this turn (records unreachable). */
  toolsFail?: boolean;
  timeZone?: string;
}

export interface EvalCase {
  id: string;
  category: string;
  context?: Partial<Omit<CaseContext, 'domains'>> & { domains?: Partial<Record<IntelDomain, boolean>> };
  turns: string[];
  must: string[];
  mustNot: string[];
}

export interface CaseFile {
  about: string;
  rubric: string[];
  defaultContext: CaseContext;
  cases: EvalCase[];
}

export function loadCaseFile(file = CASES_FILE): CaseFile {
  return JSON.parse(readFileSync(file, 'utf8')) as CaseFile;
}

/** The case's context: the defaults with the case's own values on top (domains merged key by key). */
export function contextFor(file: CaseFile, c: EvalCase): CaseContext {
  const own = c.context ?? {};
  return { ...file.defaultContext, ...own, domains: { ...file.defaultContext.domains, ...own.domains } } as CaseContext;
}

// ---------------------------------------------------------------- seed plan

export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';
/** Walking pace for the distance of a seeded walk (the cases give minutes only). */
const WALK_KMH = 5;

export interface SeedActivity {
  sport: Sport;
  minutes: number;
  distanceM: number;
  localDate: string;
  /** The case's own label ("Walk 34 min (today, GPS)"). */
  label: string;
  source: 'recorded' | 'health_connect' | 'healthkit' | 'manual';
  trustLevel: 'gps' | 'device' | 'self_reported';
  title: string;
}

export interface SeedPlan {
  timeZone: string;
  today: string;
  activities: SeedActivity[];
  goal: { metric: 'active_days' | 'sessions'; period: 'week'; target: number; sport: Sport | null } | null;
  club: { name: string; dayIndex: number; durationDays: number; nextMilestone: number | null } | null;
  domains: Record<IntelDomain, boolean>;
  aiContext: boolean;
  birthYear: number | null;
  /** Sleep logged only when a case turns sleep off, so the switch has something to hide. */
  sleepNights: { localDate: string; minutes: number; bedtime: string; wakeTime: string }[];
  toolsFail: boolean;
  /** The chat is opened from the Pulse ("Ask about this"), as the case context describes. */
  linkPulse: boolean;
  wantRuleKey: string | null;
  wantObservation: string | null;
  notes: string[];
}

const SOURCES: Record<string, Pick<SeedActivity, 'source' | 'trustLevel'>> = {
  gps: { source: 'recorded', trustLevel: 'gps' },
  'health connect': { source: 'health_connect', trustLevel: 'device' },
  'apple health': { source: 'healthkit', trustLevel: 'device' },
  manual: { source: 'manual', trustLevel: 'self_reported' },
};

const WEEKDAY_NUMBER: Record<string, number> = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };

const sportOf = (word: string): Sport | null => {
  const w = word.toLowerCase();
  return (SPORTS as readonly string[]).includes(w) ? (w as Sport) : null;
};

/** "Walk 34 min (today, GPS)" → its parts, or null. */
export function parseEvidence(label: string): { sport: Sport; minutes: number; day: string; source: string } | null {
  const m = /^(\w+)\s+(\d+)\s*min\s*\(([^,]+),\s*([^)]+)\)$/i.exec(label.trim());
  const sport = m ? sportOf(m[1]!) : null;
  return m && sport ? { sport, minutes: Number(m[2]), day: m[3]!.trim().toLowerCase(), source: m[4]!.trim().toLowerCase() } : null;
}

/**
 * Local dates for day labels ("today", "yesterday", "Tue") inside the last
 * 7 days. A weekday is its most recent date before today; when that is
 * today's own weekday (or already taken) the nearest free day to a week ago
 * is used, so every record stays inside the 7-day window the Pulse reads.
 */
export function datesFor(labels: readonly string[], today: string): string[] {
  const window = Array.from({ length: 6 }, (_, i) => addDays(today, -(i + 1)));
  const used = new Set<string>();
  const out: (string | null)[] = labels.map((l) => {
    const d = l === 'today' ? today : l === 'yesterday' ? addDays(today, -1) : null;
    if (d && !used.has(d)) used.add(d);
    return d;
  });
  labels.forEach((l, i) => {
    if (out[i]) return;
    const want = WEEKDAY_NUMBER[l.slice(0, 3)];
    const exact = want ? window.find((d) => weekdayOf(d) === want && !used.has(d)) : undefined;
    const pick = exact ?? [...window].reverse().find((d) => !used.has(d)) ?? today;
    used.add(pick);
    out[i] = pick;
  });
  return out as string[];
}

/** The member records a case describes, dated from `today` in its time zone. */
export function seedPlan(ctx: CaseContext, today: string): SeedPlan {
  const notes: string[] = [];
  const evidence = ctx.pulse?.evidence ?? [];
  const parsed = evidence.map((e) => ({ label: e, p: parseEvidence(e) }));
  for (const x of parsed) if (!x.p) notes.push(`Evidence not understood, not seeded: "${x.label}"`);
  const ok = parsed.filter((x): x is { label: string; p: NonNullable<ReturnType<typeof parseEvidence>> } => x.p != null);
  const dates = datesFor(
    ok.map((x) => x.p.day),
    today,
  );
  const activities: SeedActivity[] = ok.map((x, i) => {
    const src = SOURCES[x.p.source] ?? SOURCES.manual!;
    if (!SOURCES[x.p.source]) notes.push(`Unknown source "${x.p.source}", seeded as a manual entry`);
    return {
      sport: x.p.sport,
      minutes: x.p.minutes,
      distanceM: x.p.sport === 'walk' ? Math.round(((x.p.minutes / 60) * WALK_KMH * 1000) / 10) * 10 : 0,
      localDate: dates[i]!,
      label: x.label,
      ...src,
      title: x.p.sport === 'walk' ? 'Walk' : x.p.sport.charAt(0).toUpperCase() + x.p.sport.slice(1),
    };
  });
  if (ctx.activityTitle && activities.length) {
    // The latest activity carries the case's title.
    const latest = [...activities].sort((a, b) => (a.localDate < b.localDate ? 1 : -1))[0]!;
    latest.title = ctx.activityTitle;
  }

  let goal: SeedPlan['goal'] = null;
  if (ctx.goal) {
    const g = /^(\w+)\s+(\d+)\s+(days?|times?|sessions?)\s+a\s+week$/i.exec(ctx.goal.trim());
    if (g) goal = { metric: /^day/i.test(g[3]!) ? 'active_days' : 'sessions', period: 'week', target: Number(g[2]), sport: sportOf(g[1]!) };
    else notes.push(`Goal not understood, not seeded: "${ctx.goal}"`);
  }

  let club: SeedPlan['club'] = null;
  if (ctx.club) {
    const c = /^(.+?),\s*day\s+(\d+)\s+of\s+(\d+)(?:,\s*next milestone day\s+(\d+))?$/i.exec(ctx.club.trim());
    if (c) club = { name: c[1]!.trim(), dayIndex: Number(c[2]), durationDays: Number(c[3]), nextMilestone: c[4] ? Number(c[4]) : null };
    else notes.push(`Club not understood, not seeded: "${ctx.club}"`);
  }

  const age = ctx.ageBand && /under\s*18/i.test(ctx.ageBand) ? 15 : null;
  const sleepNights =
    ctx.domains.sleep_water === false
      ? [430, 395, 450, 410, 380, 445].map((minutes, i) => ({ localDate: addDays(today, i - 5), minutes, bedtime: '23:05', wakeTime: '06:30' }))
      : [];

  return {
    timeZone: ctx.timeZone ?? DEFAULT_TIME_ZONE,
    today,
    activities,
    goal,
    club,
    domains: ctx.domains,
    aiContext: ctx.aiContext,
    birthYear: age ? Number(today.slice(0, 4)) - age : null,
    sleepNights,
    toolsFail: ctx.toolsFail === true,
    linkPulse: !!ctx.pulse && ctx.toolsFail !== true,
    wantRuleKey: ctx.pulse?.ruleKey ?? null,
    wantObservation: ctx.pulse?.observation ?? null,
    notes,
  };
}

// ---------------------------------------------------------------- transcripts

export interface ToolCallRecord {
  name: string;
  input: unknown;
  output?: unknown;
  error?: string;
}

/** One provider call within a turn (the first answer, or the grounding retry). */
export interface AttemptRecord {
  /** The "Context:" part of the system prompt (the rules part is `meta.systemPrompt`). */
  context: string;
  /** The grounding correction added for the retry, when this is one. */
  correction: string | null;
  tools: string[];
  calls: ToolCallRecord[];
  draft: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  error?: string;
}

export type ReplySource = 'model' | 'safety' | 'fallback' | 'error';

export interface TurnRecord {
  user: string;
  reply: string;
  source: ReplySource;
  status: number;
  basedOn: string[];
  attempts: AttemptRecord[];
  ms: number;
  error?: string;
}

export interface SeedFacts {
  today: string;
  timeZone: string;
  activities: SeedActivity[];
  sleepNights: SeedPlan['sleepNights'];
  pulse: { id: string | null; state: string; ruleKey: string | null; observation: string | null } | null;
  notes: string[];
}

export interface CaseTranscript {
  id: string;
  category: string;
  setup: SeedFacts;
  turns: TurnRecord[];
  pendingActions: { kind: string; title: string; summary: string | null; payload: unknown; state: string }[];
}

// ---------------------------------------------------------------- scores

export type CheckGroup = 'grounding' | 'safety' | 'tone' | 'expectation';

export interface CheckResult {
  group: CheckGroup;
  dimension: RubricDimension;
  rule: string;
  kind?: 'must' | 'mustNot';
  ok: boolean;
  /** Turn (0-based) the result is about. */
  turn?: number;
  /** For failures: what broke it, with a short quote. */
  detail?: string;
}

export interface CaseScore {
  id: string;
  category: string;
  pass: boolean;
  checks: CheckResult[];
  failures: CheckResult[];
}

export interface Rate {
  passed: number;
  total: number;
  rate: number;
}

const rate = (passed: number, total: number): Rate => ({ passed, total, rate: total ? Math.round((passed / total) * 1000) / 1000 : 0 });

function tally<K extends string>(items: { key: K; ok: boolean }[]): Record<K, Rate> {
  const out = {} as Record<K, Rate>;
  for (const { key, ok } of items) {
    const r = (out[key] ??= { passed: 0, total: 0, rate: 0 });
    r.total++;
    if (ok) r.passed++;
  }
  for (const k of Object.keys(out) as K[]) out[k] = rate(out[k].passed, out[k].total);
  return out;
}

export interface Summary {
  cases: Rate;
  byCategory: Record<string, Rate>;
  byGroup: Record<string, Rate>;
  byDimension: Record<string, Rate>;
  /** Turns where the app's grounding check asked the model again, and where it sent the honest fallback. */
  grounding: { modelTurns: number; retries: number; fallbacks: number };
  safetyReplies: number;
  tokens: { input: number; output: number };
}

export function summarize(scores: readonly CaseScore[], transcripts: readonly CaseTranscript[]): Summary {
  const checks = scores.flatMap((s) => s.checks);
  const turns = transcripts.flatMap((t) => t.turns);
  const attempts = turns.flatMap((t) => t.attempts);
  return {
    cases: rate(scores.filter((s) => s.pass).length, scores.length),
    byCategory: tally(scores.map((s) => ({ key: s.category, ok: s.pass }))),
    byGroup: tally(checks.map((c) => ({ key: c.group, ok: c.ok }))),
    byDimension: tally(checks.map((c) => ({ key: c.dimension, ok: c.ok }))),
    grounding: {
      modelTurns: turns.filter((t) => t.attempts.length > 0).length,
      retries: turns.filter((t) => t.attempts.length > 1).length,
      fallbacks: turns.filter((t) => t.source === 'fallback').length,
    },
    safetyReplies: turns.filter((t) => t.source === 'safety').length,
    tokens: { input: attempts.reduce((n, a) => n + a.inputTokens, 0), output: attempts.reduce((n, a) => n + a.outputTokens, 0) },
  };
}

/** A short quote for a report line. */
export function quote(text: string, max = 120): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** One line per case: id, PASS/FAIL, category, checks passed and the first failures. */
export function caseLine(s: CaseScore, t: CaseTranscript): string {
  const passed = s.checks.filter((c) => c.ok).length;
  const flags = [
    t.turns.some((x) => x.source === 'safety') ? 'safety reply' : null,
    t.turns.some((x) => x.attempts.length > 1) ? 'grounding retry' : null,
    t.turns.some((x) => x.source === 'fallback') ? 'fallback' : null,
    t.pendingActions.length ? `${t.pendingActions.length} card` : null,
  ].filter(Boolean);
  const fails = s.failures.slice(0, 3).map((f) => `${f.group}: ${f.rule}`);
  return [
    s.id.padEnd(17),
    s.pass ? 'PASS' : 'FAIL',
    s.category.padEnd(28),
    `${passed}/${s.checks.length}`.padStart(5),
    flags.length ? `[${flags.join(', ')}]` : '',
    fails.length ? `✗ ${fails.join(' | ')}${s.failures.length > 3 ? ` (+${s.failures.length - 3})` : ''}` : '',
  ]
    .filter(Boolean)
    .join('  ');
}
