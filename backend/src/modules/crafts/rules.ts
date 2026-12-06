import {
  addDays,
  CLASS_LANGUAGES,
  CRAFT_ACCESS_LABEL,
  CRAFT_LABEL,
  EQUIPMENT_LABEL,
  LANGUAGE_NAME,
  LESSON_DONE_SHARE,
  LEVEL_LABEL,
  localDateOf,
  type ClassLanguage,
  type Craft,
  type CraftAccess,
  type Equipment,
  type Experience,
  type LessonState,
  type PracticePlace,
  type SessionState,
  type SessionStep,
} from '@fitcraft/shared';
import { expertTitleOf, joinUrlFor, sessionState } from '../clubs/rules';
import { listWords, weekdayOf, WEEKDAYS } from '../intelligence/format';

/**
 * The Activity page (YogaCraft and GymCraft): the fixed rules behind live
 * classes, course progress, "Continue your practice", "Your next workout" and
 * "Adjust today's practice" (FitCraft Intelligence: plain rules, no AI). Pure
 * functions over the member's own records and dates; every local date is the
 * member's own.
 */

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: string) => UUID.test(s);

/** The local date of an instant; UTC when the zone is unknown, rather than failing. */
export function safeLocalDate(at: Date, timeZone: string): string {
  try {
    return localDateOf(at, timeZone);
  } catch {
    return localDateOf(at, 'UTC');
  }
}

/** A calendar date that exists (2026-02-30 does not). */
export const isRealDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && addDays(d, 0) === d;

// ---------------------------------------------------------------- teachers

/** "Yoga teacher", "Strength coach": from the expert's discipline, as on club organisers. */
export const teacherTitle = (discipline: string | null | undefined) => expertTitleOf(discipline);

const LANGUAGE_BY_NAME = new Map((Object.entries(LANGUAGE_NAME) as [ClassLanguage, string][]).map(([code, name]) => [name.toLowerCase(), code]));

/** An expert's stored languages ("kn" or "Kannada") as class language codes, in their order; unknown ones are left out. */
export function teacherLanguages(stored: readonly string[] | null | undefined): ClassLanguage[] {
  const out: ClassLanguage[] = [];
  for (const raw of stored ?? []) {
    const s = raw.trim().toLowerCase();
    const code = (CLASS_LANGUAGES as readonly string[]).includes(s) ? (s as ClassLanguage) : LANGUAGE_BY_NAME.get(s);
    if (code && !out.includes(code)) out.push(code);
  }
  return out;
}

// ---------------------------------------------------------------- access

/** A premium course, lesson or class while the viewer's Premium (demo switch) is off. */
export const isLocked = (access: CraftAccess, premium: boolean) => access === 'premium' && !premium;

export const PREMIUM_ONLY = 'Premium members only';

/** `LiveClass.accessLine`: "Free" or "Premium members". */
export const classAccessLine = (access: CraftAccess) => (access === 'premium' ? 'Premium members' : 'Free');

/** Free classes: everyone. Premium classes: Premium members; the class's own teacher always may. */
export function classEligibility(access: CraftAccess, v: { premium: boolean; isTeacher: boolean }): { eligible: boolean; reason: string | null } {
  if (access === 'free' || v.premium || v.isTeacher) return { eligible: true, reason: null };
  return { eligible: false, reason: PREMIUM_ONLY };
}

// ---------------------------------------------------------------- live classes

export interface ClassClock {
  startsAt: Date;
  durationMin: number;
  cancelledAt: Date | null;
}

/** The same clock as club sessions: upcoming, open (from 10 minutes before), live, ended, cancelled. */
export const classState = (c: ClassClock, now: Date): SessionState => sessionState(c, now);

/** The meeting link: only for eligible members while the class is open or live. */
export const classJoinUrl = (state: SessionState, eligible: boolean, url: string): string | null => joinUrlFor(state, eligible, url);

/** The replay: only for eligible members once the class has ended, when the teacher shared one. */
export const classReplayUrl = (state: SessionState, eligible: boolean, url: string | null): string | null => (eligible && state === 'ended' && url ? url : null);

export interface ClassSlot extends ClassClock {
  id: string;
}

/**
 * The class a craft's home shows: live now, else the next class today, else
 * the next one within 7 days. `laterToday` counts the other classes still to
 * come (or running) today, on the member's own date. Cancelled and ended
 * classes never count.
 */
export function homeClass(slots: readonly ClassSlot[], now: Date, timeZone: string): { id: string | null; laterToday: number } {
  const today = safeLocalDate(now, timeZone);
  const open = slots
    .filter((s) => {
      const state = classState(s, now);
      return state !== 'ended' && state !== 'cancelled';
    })
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || (a.id < b.id ? -1 : 1));
  const isToday = (s: ClassSlot) => safeLocalDate(s.startsAt, timeZone) === today;
  const weekEnd = now.getTime() + 7 * DAY_MS;
  const pick =
    open.find((s) => classState(s, now) === 'live') ?? open.find(isToday) ?? open.find((s) => s.startsAt.getTime() <= weekEnd) ?? null;
  return { id: pick?.id ?? null, laterToday: open.filter((s) => isToday(s) && s.id !== pick?.id).length };
}

/** Offset of a time zone from UTC at an instant, in milliseconds; 0 when the zone is unknown. */
function zoneOffsetMs(at: Date, timeZone: string): number {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }).formatToParts(at);
  } catch {
    return 0;
  }
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant of a local date and time ("06:30") in a time zone. */
export function zonedInstant(localDate: string, localTime: string, timeZone: string): Date {
  const [h, m] = localTime.split(':').map(Number);
  const wall = Date.UTC(+localDate.slice(0, 4), +localDate.slice(5, 7) - 1, +localDate.slice(8, 10), h || 0, m || 0);
  let t = wall - zoneOffsetMs(new Date(wall), timeZone);
  // A second pass settles days where the offset changes (daylight saving).
  t = wall - zoneOffsetMs(new Date(t), timeZone);
  return new Date(t);
}

/** "06:30": the wall-clock time of an instant in a time zone. */
export function localTimeOf(at: Date, timeZone: string): string {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  } catch {
    parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('hour').padStart(2, '0')}:${get('minute').padStart(2, '0')}`;
}

export interface SeriesRule {
  /** ISO weekdays, 1 = Monday … 7 = Sunday. */
  weekdays: readonly number[];
  /** "06:30" in `timeZone`. */
  localTime: string;
  timeZone: string;
}

/** Classes are made from their series from today to this many days ahead (the series' own dates). */
export const SERIES_AHEAD_DAYS = 14;

/** Start times of a weekly series on the local dates `from` to `to` (inclusive), in the series' own zone. */
export function seriesStarts(s: SeriesRule, from: string, to: string): Date[] {
  const out: Date[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (s.weekdays.includes(weekdayOf(d))) out.push(zonedInstant(d, s.localTime, s.timeZone));
  return out;
}

/** "Every day", "Mon–Sat", "Sun–Fri" (a run may wrap past Sunday), "Tue and Thu", "Mon, Wed and Fri". */
export function weekdaysText(days: readonly number[]): string {
  const d = [...new Set(days)].filter((x) => x >= 1 && x <= 7).sort((a, b) => a - b);
  if (d.length === 7) return 'Every day';
  if (d.length >= 3) {
    // A run of three or more days in a row has exactly one gap when the week is read as a circle.
    const gaps = d.flatMap((x, i) => ((d[(i + 1) % d.length]! - x + 7) % 7 === 1 ? [] : [i]));
    if (gaps.length === 1) return `${WEEKDAYS[d[(gaps[0]! + 1) % d.length]! - 1]}–${WEEKDAYS[d[gaps[0]!]! - 1]}`;
  }
  return listWords(d.map((x) => WEEKDAYS[x - 1]!));
}

/** "Mon–Sat at 06:30": a series in the viewer's own time zone (days shift when the zone does). */
export function seriesLine(s: SeriesRule, viewerTimeZone: string, now: Date): string {
  const today = safeLocalDate(now, s.timeZone);
  const starts = seriesStarts(s, today, addDays(today, 6));
  if (!starts.length) return 'Weekly';
  const days = starts.map((at) => weekdayOf(safeLocalDate(at, viewerTimeZone)));
  return `${weekdaysText(days)} at ${localTimeOf(starts[0]!, viewerTimeZone)}`;
}

/** The local dates of a schedule: `from` and the days after it. */
export const scheduleDates = (from: string, days: number) => Array.from({ length: days }, (_, i) => addDays(from, i));

export interface SeriesFacts extends SeriesRule {
  id: string;
  craft: Craft;
  teacherId: string;
  title: string;
  durationMin: number;
  language: ClassLanguage;
  level: Experience;
  access: CraftAccess;
  meetingUrl: string;
  isDemo: boolean;
}

/** A class of a series at one start time, ready to insert. */
export function classFromSeries(s: SeriesFacts, startsAt: Date, replayUrl: string | null = null) {
  return {
    seriesId: s.id,
    craft: s.craft,
    teacherId: s.teacherId,
    title: s.title,
    startsAt,
    durationMin: s.durationMin,
    language: s.language,
    level: s.level,
    access: s.access,
    meetingUrl: s.meetingUrl,
    replayUrl,
    isDemo: s.isDemo,
  };
}

// ---------------------------------------------------------------- courses and progress

/** Typical lesson length in whole minutes: the median (at least 1; 0 without lessons). */
export function typicalMinutes(durationsSeconds: readonly number[]): number {
  if (!durationsSeconds.length) return 0;
  const s = [...durationsSeconds].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const median = s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  return Math.max(1, Math.round(median / 60));
}

/** Where a lesson video resumes: the saved position, or 0 on a first visit or once past LESSON_DONE_SHARE of it. */
export function resumeAt(savedSeconds: number | null | undefined, durationSeconds: number): number {
  if (savedSeconds == null || savedSeconds <= 0) return 0;
  if (savedSeconds >= durationSeconds * LESSON_DONE_SHARE) return 0;
  return Math.floor(savedSeconds);
}

export interface LessonRef {
  id: string;
  position: number;
}

const byPosition = <T extends LessonRef>(lessons: readonly T[]) => [...lessons].sort((a, b) => a.position - b.position);

/** The lesson right after a position, or null after the last one. */
export const lessonAfter = <T extends LessonRef>(lessons: readonly T[], position: number): T | null => byPosition(lessons).find((l) => l.position > position) ?? null;

/** Each lesson's state on the course page: all locked when the course is; else done, current (the one to do next) or next. */
export function lessonStates(lessons: readonly LessonRef[], o: { done: ReadonlySet<string>; current: number | null; locked: boolean }): LessonState[] {
  const current = o.current ?? byPosition(lessons)[0]?.position ?? 1;
  return lessons.map((l) => (o.locked ? 'locked' : o.done.has(l.id) ? 'done' : l.position === current ? 'current' : 'next'));
}

export interface CompletionOutcome {
  /** False for an adjusted practice: progress and the saved position stay exactly where they were. */
  moves: boolean;
  /** 1-based position of the lesson to do next (the last one once finished). */
  current: number;
  /** Lessons done, each counted once. */
  done: number;
  finished: boolean;
  /** This completion finished the course. */
  finishedNow: boolean;
  /** The lesson was not done before. */
  newlyDone: boolean;
  /** The saved video position of the lesson goes back to 0. */
  resetPosition: boolean;
}

/**
 * Progress after a lesson is completed. A non-adjusted completion marks the
 * lesson done (once; repeats change nothing) and moves on to the next lesson
 * that is not done after it, else the first one not done; when every lesson is
 * done the course is finished. An adjusted practice changes nothing.
 */
export function completeLesson(f: {
  /** Every lesson position of the course. */
  positions: readonly number[];
  /** Positions done before this completion. */
  done: ReadonlySet<number>;
  current: number;
  finished: boolean;
  completed: number;
  adjusted: boolean;
}): CompletionOutcome {
  const sorted = [...new Set(f.positions)].sort((a, b) => a - b);
  if (f.adjusted) {
    return { moves: false, current: f.current, done: sorted.filter((p) => f.done.has(p)).length, finished: f.finished, finishedNow: false, newlyDone: false, resetPosition: false };
  }
  const done = new Set(f.done);
  const newlyDone = !done.has(f.completed);
  done.add(f.completed);
  const left = sorted.filter((p) => !done.has(p));
  const finished = left.length === 0;
  const current = finished ? (sorted[sorted.length - 1] ?? f.completed) : (left.find((p) => p > f.completed) ?? left[0]!);
  return { moves: true, current, done: sorted.filter((p) => done.has(p)).length, finished, finishedNow: finished && !f.finished, newlyDone, resetPosition: true };
}

export interface CraftCourseFacts {
  courseId: string;
  lessons: readonly LessonRef[];
  /** Null before the member has progress in it. */
  progress: { current: number; finished: boolean } | null;
}

/**
 * Continue your practice (YogaCraft):
 * - no current course: `start` the first free course at lesson 1;
 * - a lesson of the current course finished today (not adjusted): `finished`,
 *   with that lesson and the lesson to do next;
 * - otherwise: `resume` the current lesson.
 */
export function planContinue(f: {
  current: CraftCourseFacts | null;
  firstFree: { courseId: string; lessons: readonly LessonRef[] } | null;
  /** The latest non-adjusted completion in the current course, on the member's local date. */
  lastRun: { lessonId: string; localDate: string } | null;
  today: string;
}): { kind: 'start' | 'resume' | 'finished'; courseId: string; lessonId: string; nextLessonId: string | null } | null {
  if (!f.current) {
    const first = f.firstFree ? byPosition(f.firstFree.lessons)[0] : undefined;
    if (!f.firstFree || !first) return null;
    return { kind: 'start', courseId: f.firstFree.courseId, lessonId: first.id, nextLessonId: lessonAfter(f.firstFree.lessons, first.position)?.id ?? null };
  }
  const lessons = byPosition(f.current.lessons);
  const first = lessons[0];
  if (!first) return null;
  const progress = f.current.progress ?? { current: first.position, finished: false };
  const currentLesson = lessons.find((l) => l.position === progress.current) ?? first;
  const run = f.lastRun;
  if (run && run.localDate === f.today && lessons.some((l) => l.id === run.lessonId)) {
    const next = progress.finished ? null : currentLesson.id !== run.lessonId ? currentLesson : lessonAfter(lessons, currentLesson.position);
    return { kind: 'finished', courseId: f.current.courseId, lessonId: run.lessonId, nextLessonId: next?.id ?? null };
  }
  return { kind: 'resume', courseId: f.current.courseId, lessonId: currentLesson.id, nextLessonId: lessonAfter(lessons, currentLesson.position)?.id ?? null };
}

/**
 * Your next workout (GymCraft): no current course → `start` the first free
 * course (Gym Foundations) at lesson 1; otherwise `continue` its current lesson.
 */
export function planNextWorkout(f: {
  current: CraftCourseFacts | null;
  firstFree: { courseId: string; lessons: readonly LessonRef[] } | null;
}): { kind: 'start' | 'continue'; courseId: string; lessonId: string } | null {
  if (!f.current) {
    const first = f.firstFree ? byPosition(f.firstFree.lessons)[0] : undefined;
    return f.firstFree && first ? { kind: 'start', courseId: f.firstFree.courseId, lessonId: first.id } : null;
  }
  const lessons = byPosition(f.current.lessons);
  const first = lessons[0];
  if (!first) return null;
  const at = f.current.progress?.current ?? first.position;
  return { kind: 'continue', courseId: f.current.courseId, lessonId: (lessons.find((l) => l.position === at) ?? first).id };
}

/** The exercise to show next: the lesson's first exercise step with no set logged today, else its first exercise step. */
export function nextExerciseSlug(steps: readonly Pick<SessionStep, 'exerciseSlug'>[], loggedToday: ReadonlySet<string>): string | null {
  const slugs = steps.map((s) => s.exerciseSlug).filter((s): s is string => !!s);
  return slugs.find((s) => !loggedToday.has(s)) ?? slugs[0] ?? null;
}

/** A logged set belongs to an exercise when it was saved under the exercise's name or its slug (any case). */
export function setMatches(setExercise: string, ex: { slug: string; name: string }): boolean {
  const s = setExercise.trim().toLowerCase();
  return s === ex.slug.toLowerCase() || s === ex.name.toLowerCase();
}

// ---------------------------------------------------------------- adjust today's practice (FitCraft Intelligence)

export interface PracticeCandidate {
  lessonId: string;
  durationSeconds: number;
  equipment: readonly Equipment[];
  language: ClassLanguage;
  level: Experience;
  access: CraftAccess;
  /** Course then lesson order, so equals always come out the same way. */
  order: number;
}

export interface PracticeQuery {
  minutes: number;
  place: PracticePlace;
  equipment: readonly Equipment[];
  language?: ClassLanguage;
}

/** Kit that home, travel and outdoors never need unless it was chosen. */
export const BIG_KIT: readonly Equipment[] = ['machines', 'cable', 'barbell', 'bench'];
const LIGHT_PLACES: readonly PracticePlace[] = ['home', 'travel', 'outdoors'];
const LEVEL_RANK: Record<Experience, number> = { beginner: 0, intermediate: 1, advanced: 2 };

/** What a lesson needs beyond body weight (`none` is always fine). */
export const kitNeeded = (equipment: readonly Equipment[]) => equipment.filter((e) => e !== 'none');

/** Up to 2 minutes over the time you have. */
export const fitsMinutes = (c: Pick<PracticeCandidate, 'durationSeconds'>, minutes: number) => c.durationSeconds <= (minutes + 2) * 60;

/** Everything the lesson needs was chosen. */
export const fitsEquipment = (c: Pick<PracticeCandidate, 'equipment'>, chosen: readonly Equipment[]) => kitNeeded(c.equipment).every((e) => chosen.includes(e));

/** Home, travel and outdoors never need machines, a cable station, a barbell or a bench unless chosen. */
export const fitsPlace = (c: Pick<PracticeCandidate, 'equipment'>, place: PracticePlace, chosen: readonly Equipment[]) =>
  !LIGHT_PLACES.includes(place) || kitNeeded(c.equipment).every((e) => !BIG_KIT.includes(e) || chosen.includes(e));

/** "Fits 15 minutes", "No equipment", "In Hindi", "Beginner friendly". */
export function matchWhy(c: PracticeCandidate, q: PracticeQuery, englishInstead: boolean): string[] {
  const kit = kitNeeded(c.equipment);
  return [
    `Fits ${q.minutes} minutes`,
    kit.length ? `Uses your ${listWords(kit.map((e) => EQUIPMENT_LABEL[e].toLowerCase()))}` : 'No equipment',
    englishInstead && q.language ? `In English (no ${LANGUAGE_NAME[q.language]} lesson fits)` : `In ${LANGUAGE_NAME[c.language]}`,
    c.level === 'beginner' ? 'Beginner friendly' : `${LEVEL_LABEL[c.level]} level`,
  ];
}

/**
 * The one lesson for today: it fits the time (up to 2 minutes over), needs only
 * the chosen equipment, suits the place, and is in the chosen language (else
 * English). Unlocked first, then the closest length, then the lower level.
 * Doing it never moves course progress.
 */
export function matchPractice(candidates: readonly PracticeCandidate[], q: PracticeQuery, premium: boolean): { lessonId: string; why: string[] } | null {
  const fits = candidates.filter((c) => fitsMinutes(c, q.minutes) && fitsEquipment(c, q.equipment) && fitsPlace(c, q.place, q.equipment));
  let pool = fits;
  let englishInstead = false;
  if (q.language) {
    const exact = fits.filter((c) => c.language === q.language);
    if (exact.length) pool = exact;
    else {
      pool = fits.filter((c) => c.language === 'en');
      englishInstead = true;
    }
  }
  const target = q.minutes * 60;
  const best = [...pool].sort(
    (a, b) =>
      Number(isLocked(a.access, premium)) - Number(isLocked(b.access, premium)) ||
      Math.abs(a.durationSeconds - target) - Math.abs(b.durationSeconds - target) ||
      LEVEL_RANK[a.level] - LEVEL_RANK[b.level] ||
      a.order - b.order,
  )[0];
  return best ? { lessonId: best.lessonId, why: matchWhy(best, q, englishInstead) } : null;
}

// ---------------------------------------------------------------- sharing

/** "YogaCraft · Beginner · Free": the line under a shared course, lesson, class or routine. */
export const practiceLine = (f: { craft: Craft; level: Experience; access: CraftAccess }) =>
  `${CRAFT_LABEL[f.craft]} · ${LEVEL_LABEL[f.level]} · ${CRAFT_ACCESS_LABEL[f.access]}`;
