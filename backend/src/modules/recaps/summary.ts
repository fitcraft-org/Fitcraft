import { addDays, SPORT_INFO, type PersonalRecord, type PersonalRecordKey, type Sport, type Units } from '@fitcraft/shared';
import { averageRunPace } from '../progress/progress';
import { mondayOf } from '../goals/goals';
import { computeRecords, type RecordActivity } from '../users/insights';

/**
 * Pure maths and wording behind GET /me/weekly-summary and the Monday recap.
 * Dates are local dates in the member's time zone; nothing here reads the
 * database or the clock.
 */

/** One of the member's own sessions, with the columns recaps read. */
export interface RecapSession extends RecordActivity {
  movingSeconds: number;
}

/** The facts a summary may use; nothing else is ever stated. */
export interface WeekFacts {
  weekStart: string;
  weekEnd: string;
  sessions: number;
  activeDays: number;
  minutes: number;
  distanceKm: number;
  topSport: Sport | null;
  /** Average weekly moving minutes over the 4 weeks before; null when there were no sessions then. */
  prevWeeklyMinutes: number | null;
  /** This week's minutes against that average, whole percent; null without an average. */
  minutesChangePct: number | null;
  /** The most notable record set this week, if any. */
  record: PersonalRecord | null;
  /** Average run pace (s/km) this week and over the 4 weeks before; null without runs. */
  runPace: number | null;
  prevRunPace: number | null;
}

/** Longest the stored summary may be. */
export const SUMMARY_MAX_CHARS = 420;
/** Longest push body. */
export const PUSH_BODY_MAX_CHARS = 120;

/** The last finished Monday–Sunday week before `today`. */
export function lastCompletedWeek(today: string): { start: string; end: string } {
  const start = addDays(mondayOf(today), -7);
  return { start, end: addDays(start, 6) };
}

const inRange = <T extends { localDate: string }>(xs: readonly T[], from: string, to: string) =>
  xs.filter((x) => x.localDate >= from && x.localDate <= to);
const sumSeconds = (xs: readonly { movingSeconds: number }[]) => xs.reduce((s, x) => s + x.movingSeconds, 0);
const runPaceOf = (xs: readonly RecapSession[]) => averageRunPace(xs.map((s) => ({ ...s, avgHr: null })));

/** The sport with the most moving time (then more sessions, then name); null without sessions. */
export function topSportOf(sessions: readonly Pick<RecapSession, 'sport' | 'movingSeconds'>[]): Sport | null {
  const by = new Map<Sport, { seconds: number; n: number }>();
  for (const s of sessions) {
    const e = by.get(s.sport) ?? { seconds: 0, n: 0 };
    e.seconds += s.movingSeconds;
    e.n += 1;
    by.set(s.sport, e);
  }
  const sorted = [...by.entries()].sort((a, b) => b[1].seconds - a[1].seconds || b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1));
  return sorted[0]?.[0] ?? null;
}

/** Records in the order they are worth mentioning. */
const RECORD_PRIORITY: readonly PersonalRecordKey[] = ['run_half', 'run_10k', 'run_5k', 'longest_run', 'longest_ride', 'run_1k', 'biggest_climb'];

/** One record to mention: a beaten best before a first-ever mark, then by `RECORD_PRIORITY`. */
export function pickRecord(records: readonly PersonalRecord[]): PersonalRecord | null {
  for (const improvedOnly of [true, false]) {
    for (const key of RECORD_PRIORITY) {
      const r = records.find((x) => x.key === key && (!improvedOnly || x.previous != null));
      if (r) return r;
    }
  }
  return null;
}

/** Records standing at the end of `to` that were set between `from` and `to`. */
export function recordsSetBetween(sessions: readonly RecapSession[], from: string, to: string): PersonalRecord[] {
  return computeRecords(sessions.filter((s) => s.localDate <= to)).filter((r) => r.localDate >= from);
}

/** Facts for the week starting `weekStart`. `sessions` holds every session up to at least the week's end. */
export function weekFacts(sessions: readonly RecapSession[], weekStart: string): WeekFacts {
  const weekEnd = addDays(weekStart, 6);
  const week = inRange(sessions, weekStart, weekEnd);
  const prev = inRange(sessions, addDays(weekStart, -28), addDays(weekStart, -1));
  const minutes = Math.round(sumSeconds(week) / 60);
  const prevWeeklyMinutes = prev.length ? Math.round(sumSeconds(prev) / 60 / 4) : null;
  return {
    weekStart,
    weekEnd,
    sessions: week.length,
    activeDays: new Set(week.map((s) => s.localDate)).size,
    minutes,
    distanceKm: Math.round(week.reduce((m, s) => m + s.distanceM, 0) / 100) / 10,
    topSport: topSportOf(week),
    prevWeeklyMinutes,
    minutesChangePct: prevWeeklyMinutes ? Math.round(((minutes - prevWeeklyMinutes) / prevWeeklyMinutes) * 100) : null,
    record: pickRecord(recordsSetBetween(sessions, weekStart, weekEnd)),
    runPace: runPaceOf(week),
    prevRunPace: runPaceOf(prev),
  };
}

// ---------------------------------------------------------------- formatting

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KM_PER_MILE = 1.609344;

/** "9 Nov". */
export const shortDate = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/** "27:30" or "1:52:10". */
export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
export const distanceText = (km: number, units: Units) => (units === 'imperial' ? `${round1(km / KM_PER_MILE)} mi` : `${round1(km)} km`);
export const paceText = (secPerKm: number, units: Units) =>
  units === 'imperial' ? `${clock(secPerKm * KM_PER_MILE)} per mile` : `${clock(secPerKm)} per km`;
const climbText = (m: number, units: Units) => (units === 'imperial' ? `${Math.round(m * 3.28084)} ft` : `${Math.round(m)} m`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const EFFORT_LABEL: Partial<Record<PersonalRecordKey, string>> = { run_1k: '1 km', run_5k: '5 km', run_10k: '10 km', run_half: 'half marathon' };

/** A record's value in words: a time for efforts, a distance or a climb otherwise. */
export function recordValueText(key: PersonalRecordKey, value: number, units: Units): string {
  if (EFFORT_LABEL[key]) return clock(value);
  if (key === 'biggest_climb') return climbText(value, units);
  return distanceText(value / 1000, units);
}

/** "your fastest 5 km yet, in 27:30" / "your longest run yet, 12.4 km". */
export function recordPhrase(r: Pick<PersonalRecord, 'key' | 'value'>, units: Units): string {
  const effort = EFFORT_LABEL[r.key];
  const value = recordValueText(r.key, r.value, units);
  if (effort) return `your fastest ${effort} yet, in ${value}`;
  if (r.key === 'longest_run') return `your longest run yet, ${value}`;
  if (r.key === 'longest_ride') return `your longest ride yet, ${value}`;
  return `your biggest climb yet, ${value}`;
}

/** Run pace difference in whole seconds per km (or mile): positive is quicker. */
const paceGain = (f: WeekFacts, units: Units) =>
  f.runPace != null && f.prevRunPace != null ? Math.round((f.prevRunPace - f.runPace) * (units === 'imperial' ? KM_PER_MILE : 1)) : null;

// ---------------------------------------------------------------- rules

/** The one gentle suggestion, from the facts. */
export function suggestion(f: WeekFacts): string {
  if (f.activeDays <= 1) return 'This week, try adding one more short session; an easy walk counts too.';
  if (f.minutesChangePct != null && f.minutesChangePct <= -25) return 'An easy session early this week can help you find your rhythm again.';
  if (f.minutesChangePct != null && f.minutesChangePct >= 30) return 'Keep an easy day or two in the mix this week so your body can recover.';
  if (f.activeDays <= 3) return 'This week, see if you can add one more active day.';
  return 'Keep the same steady rhythm this week.';
}

/** A deterministic summary written from the facts alone. */
export function rulesSummary(f: WeekFacts, units: Units): string {
  if (f.sessions === 0) {
    const first = `A quiet week: no sessions logged from ${shortDate(f.weekStart)} to ${shortDate(f.weekEnd)}.`;
    return f.prevWeeklyMinutes != null
      ? `${first} Rest is part of training too, and the work you put in before still counts. A short walk or a gentle stretch is an easy way back in this week.`
      : `${first} That is okay; every routine starts with one session. A short walk or a gentle stretch is an easy way to begin this week.`;
  }

  const parts: string[] = [];
  const amount =
    f.distanceKm >= 0.1
      ? `${plural(f.sessions, 'session')}, ${f.minutes} minutes and ${distanceText(f.distanceKm, units)}`
      : `${plural(f.sessions, 'session')} and ${f.minutes} minutes`;
  parts.push(`Last week you moved on ${plural(f.activeDays, 'day')}: ${amount} in total.`);

  if (f.minutesChangePct != null) {
    const pct = f.minutesChangePct;
    parts.push(
      pct >= 10
        ? `That is ${pct}% more than your weekly average over the four weeks before.`
        : pct <= -10
          ? `That is ${-pct}% less than your weekly average over the four weeks before.`
          : 'That is in line with your weekly average over the four weeks before.',
    );
  } else {
    parts.push('A good base to build on.');
  }

  const gain = paceGain(f, units);
  if (f.record) {
    parts.push(`New personal best: ${recordPhrase(f.record, units)}.`);
  } else if (f.runPace != null && gain != null) {
    const pace = paceText(f.runPace, units);
    const per = units === 'imperial' ? 'mile' : 'km';
    parts.push(
      gain >= 5
        ? `Your average run pace was ${pace}, ${gain} s per ${per} quicker than the four weeks before.`
        : gain <= -5
          ? `Your average run pace was ${pace}, a little easier than the four weeks before.`
          : `Your run pace held steady at ${pace}.`,
    );
  }

  parts.push(suggestion(f));
  return parts.join(' ');
}

// ---------------------------------------------------------------- assistant

export const SUMMARY_SYSTEM_PROMPT = `You write a short weekly note for a member of FitCraft, a fitness app.
Write 2 or 3 sentences in plain, warm English, speaking to the member as "you".
Use only the facts you are given. Never invent, estimate or calculate a number: any number you write must appear in the facts exactly as given. Write small counts in words if they are not in the facts.
End with exactly one gentle, practical suggestion for the coming week.
No medical claims or advice, no talk of weight, calories, diet, injury or illness, no emojis, no lists, no headings, no quotation marks.
Reply with the note only, at most 400 characters.`;

/** The facts, one per line, as the assistant sees them. */
export function factLines(f: WeekFacts, units: Units): string[] {
  const lines = [
    `Week: Monday ${shortDate(f.weekStart)} to Sunday ${shortDate(f.weekEnd)}`,
    `Sessions: ${f.sessions}`,
    `Active days: ${f.activeDays}`,
    `Moving time: ${f.minutes} minutes`,
  ];
  if (f.distanceKm >= 0.1) lines.push(`Distance: ${distanceText(f.distanceKm, units)}`);
  if (f.topSport) lines.push(`Main activity: ${SPORT_INFO[f.topSport].label}`);
  if (f.prevWeeklyMinutes != null) {
    lines.push(`Weekly average over the four weeks before: ${f.prevWeeklyMinutes} minutes`);
    if (f.minutesChangePct != null) {
      const pct = f.minutesChangePct;
      lines.push(`Moving time against that average: ${pct === 0 ? 'the same' : pct > 0 ? `${pct}% more` : `${-pct}% less`}`);
    }
  } else {
    lines.push('No sessions in the four weeks before');
  }
  if (f.record) {
    const prev = f.record.previous;
    const was = prev == null ? ' (the first one recorded)' : ` (previous best ${recordValueText(f.record.key, prev, units)})`;
    lines.push(`New personal best this week: ${recordPhrase(f.record, units)}${was}`);
  }
  if (f.runPace != null) {
    const gain = paceGain(f, units);
    const per = units === 'imperial' ? 'mile' : 'km';
    lines.push(
      `Average run pace: ${paceText(f.runPace, units)}` +
        (f.prevRunPace != null ? ` (four weeks before: ${paceText(f.prevRunPace, units)}${gain ? `, ${Math.abs(gain)} s per ${per} ${gain > 0 ? 'quicker' : 'slower'} now` : ''})` : ''),
    );
  }
  return lines;
}

export function summaryPrompt(f: WeekFacts, units: Units): string {
  return `Facts about the member's last week:\n${factLines(f, units)
    .map((l) => `- ${l}`)
    .join('\n')}\n\nWrite the note.`;
}

const NUMBER = /\d+(?:[.:,]\d+)*/g;
const BANNED = /diagnos|disease|illness|medical|medicine|doctor|prescri|injur|calorie|weight|diet|cure\b|heal\b|\bpain\b/i;

/**
 * Checks and tidies the assistant's note. Null (use the rules) when it is
 * empty, too long, formatted, strays into health claims, or states any number
 * that is not in the facts.
 */
export function validateAiSummary(raw: string, facts: readonly string[]): string | null {
  const text = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
  if (text.length < 20 || text.length > SUMMARY_MAX_CHARS) return null;
  if (/[#*`_|<>]|^-\s/.test(text)) return null;
  if (BANNED.test(text)) return null;
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean).length;
  if (sentences < 2 || sentences > 4) return null;

  const allowed = new Set<string>();
  for (const n of facts.join(' ').match(NUMBER) ?? []) {
    allowed.add(n);
    for (const part of n.split(/[.:,]/)) allowed.add(part);
  }
  for (const n of text.match(NUMBER) ?? []) {
    if (!allowed.has(n)) return null;
  }
  return text;
}

/** The first sentence, cut at a word (with "…") to fit a push body. */
export function firstSentence(text: string, max = PUSH_BODY_MAX_CHARS): string {
  const trimmed = text.trim();
  const first = trimmed.split(/(?<=[.!?])\s+/)[0] ?? trimmed;
  if (first.length <= max) return first;
  const cut = first.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`;
}
