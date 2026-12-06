import { addDays, type IntelDomain, type PlanItemKind, type PlanPreview, type Sport } from '@fitcraft/shared';
import { duration, listWords, litres, median, plural, sportLabel, weekdayOf, WEEKDAYS } from './format';
import { nightsOf, type FactSleep } from './rules';

/**
 * The Intelligent Plan preview: suggested steps for the next 7 local days,
 * worked out from fixed rules over the member's own records. Deterministic
 * (the same records and day give the same plan) and nothing is saved.
 */

export interface PlanInput {
  kind: PlanItemKind;
  /** The member's local date; the plan covers the 7 days after it. */
  today: string;
  domains: Record<IntelDomain, boolean>;
  sourceInsightId: string | null;
  /** Own activities from `today - 27` (left empty when activity is off). */
  activities: { localDate: string; sport: Sport; movingSeconds: number }[];
  /** Plan only this sport (e.g. walks, from a walking insight). */
  sport: Sport | null;
  /** `health_profiles.minutes_per_day`, the fallback session length. */
  minutesPerDay: number | null;
  waterTargetMl: number | null;
  /** Sleep logs from `today - 13`. */
  sleep: FactSleep[];
  /** Active club enrolments. */
  enrolments: { enrolmentId: string; clubName: string; dayIndex: number; durationDays: number }[];
}

type Item = PlanPreview['items'][number];

/** Weekdays used when the records show no pattern: spread across the week. */
const SPREAD = [1, 3, 6, 4] as const;
/** Four weeks of records. */
export const PLAN_LOOKBACK_DAYS = 28;
const DEFAULT_MINUTES = 20;

const nextDays = (today: string) => Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));

const roundTo5 = (m: number) => Math.min(120, Math.max(10, Math.round(m / 5) * 5));

function item(input: PlanInput, kind: PlanItemKind, localDate: string, title: string, detail: string | null, minutes: number | null): Item {
  return { kind, title: title.slice(0, 80), detail: detail ? detail.slice(0, 200) : null, localDate, minutes, sourceInsightId: input.sourceInsightId };
}

function activityPlan(input: PlanInput): PlanPreview {
  const fallbackMinutes = roundTo5(input.minutesPerDay ?? DEFAULT_MINUTES);
  const noun = input.sport ? sportLabel(input.sport).toLowerCase() : 'session';
  const title = (minutes: number) => `${input.sport ? sportLabel(input.sport) : 'Session'} · ${minutes} min`;

  const generic = (reason: string): PlanPreview => {
    const days = SPREAD.slice(0, 3);
    return {
      items: nextDays(input.today)
        .filter((d) => (days as readonly number[]).includes(weekdayOf(d)))
        .map((d) => item(input, 'activity', d, title(fallbackMinutes), 'Spread across the week', fallbackMinutes)),
      basis: `${reason}, so this spreads 3 ${noun}s across the week (${listWords(days.map((d) => WEEKDAYS[d - 1]!))}) at ${fallbackMinutes} minutes each.`,
    };
  };

  if (!input.domains.activity) return generic("Intelligence isn't reading your activity");

  const from = addDays(input.today, -(PLAN_LOOKBACK_DAYS - 1));
  const acts = input.activities.filter((a) => a.localDate >= from && a.localDate <= input.today && (!input.sport || a.sport === input.sport));
  const dates = [...new Set(acts.map((a) => a.localDate))];
  if (dates.length < 3) return generic(`There aren't enough recorded ${noun}s in the last 4 weeks to see a pattern`);

  // Days per weekday over the 4 weeks; the busiest weekdays win (ties: earlier in the week).
  const perWeekday = new Array<number>(8).fill(0);
  for (const d of dates) perWeekday[weekdayOf(d)]! += 1;
  const sessions = Math.min(4, Math.max(3, Math.round(dates.length / 4)));
  const usual = [1, 2, 3, 4, 5, 6, 7]
    .filter((w) => perWeekday[w]! > 0)
    .sort((a, b) => perWeekday[b]! - perWeekday[a]! || a - b)
    .slice(0, sessions);
  const added = SPREAD.filter((w) => !usual.includes(w)).slice(0, Math.max(0, sessions - usual.length));
  const chosen = new Set<number>([...usual, ...added]);
  const minutes = roundTo5(median(acts.map((a) => a.movingSeconds / 60)));

  const names = (ws: readonly number[]) => listWords([...ws].sort((a, b) => a - b).map((w) => WEEKDAYS[w - 1]!));
  const usualDay = input.sport === 'walk' ? 'you usually walk' : input.sport ? `you usually record a ${noun}` : "you're usually active";
  const basis =
    `From the days ${usualDay} (${names(usual)}) over the last 4 weeks` +
    (added.length ? `, with ${names(added)} added to make ${sessions}` : '') +
    `, at your typical ${minutes} minutes.`;
  return {
    items: nextDays(input.today)
      .filter((d) => chosen.has(weekdayOf(d)))
      .map((d) => item(input, 'activity', d, title(minutes), usual.includes(weekdayOf(d)) ? `A day ${usualDay}` : 'Added to spread the week', minutes)),
    basis,
  };
}

function waterPlan(input: PlanInput): PlanPreview {
  const days = nextDays(input.today);
  if (input.domains.sleep_water && input.waterTargetMl && input.waterTargetMl > 0) {
    const t = litres(input.waterTargetMl);
    return { items: days.map((d) => item(input, 'water', d, `Water · ${t}`, 'Your daily target', null)), basis: `From your daily water target of ${t}.` };
  }
  return {
    items: days.map((d) => item(input, 'water', d, 'Log water', 'A quick log after each drink', null)),
    basis: input.domains.sleep_water
      ? "You haven't set a water target, so this is a daily reminder to log water."
      : "Intelligence isn't reading your water logs, so this is a simple daily reminder.",
  };
}

/** Minutes after noon-to-noon midnight for a "HH:MM" bedtime, so 23:30 and 00:30 sort together. */
const bedMinutes = (hhmm: string) => {
  const m = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  return m < 12 * 60 ? m + 24 * 60 : m;
};
const fromBedMinutes = (m: number) => {
  const x = ((Math.round(m / 5) * 5) % (24 * 60) + 24 * 60) % (24 * 60);
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
};

function sleepPlan(input: PlanInput): PlanPreview {
  const days = nextDays(input.today);
  const logReminder = (basis: string): PlanPreview => ({
    items: days.map((d) => item(input, 'sleep', d, "Log last night's sleep", 'A quick log each morning', null)),
    basis,
  });
  if (!input.domains.sleep_water) return logReminder("Intelligence isn't reading your sleep logs, so this is a simple morning reminder to log.");
  const from = addDays(input.today, -13);
  const nights = nightsOf(input.sleep.filter((s) => s.localDate >= from && s.localDate <= input.today));
  if (nights.length < 3) return logReminder("There aren't enough sleep logs yet to suggest a routine, so this starts with logging each morning.");
  const typical = Math.round(median(nights.map((n) => n.minutes)) / 5) * 5;
  const beds = nights.filter((n) => n.bedtime).map((n) => bedMinutes(n.bedtime!));
  const bedtime = beds.length >= 3 ? fromBedMinutes(median(beds)) : null;
  return {
    items: days.map((d) => item(input, 'sleep', d, `Sleep · around ${duration(typical)}`, bedtime ? `In bed around ${bedtime}, as usual` : null, Math.min(600, typical))),
    basis: `From the ${plural(nights.length, 'night')} you logged in the last 2 weeks: typically ${duration(typical)}${bedtime ? `, in bed around ${bedtime}` : ''}.`,
  };
}

function foodPlan(input: PlanInput): PlanPreview {
  return {
    items: nextDays(input.today).map((d) => item(input, 'food', d, 'Log your meals', 'A quick log keeps your totals complete', null)),
    basis: "A daily reminder to log meals; it doesn't change any targets.",
  };
}

function clubPlan(input: PlanInput): PlanPreview {
  if (!input.domains.community) return { items: [], basis: "Intelligence isn't reading your clubs, so there's nothing to plan from." };
  const enrolments = [...input.enrolments].sort((a, b) => (a.enrolmentId < b.enrolmentId ? -1 : 1));
  if (!enrolments.length) return { items: [], basis: "You're not in a club programme right now." };
  const items: Item[] = [];
  const parts: string[] = [];
  for (const e of enrolments) {
    const days = nextDays(input.today)
      .map((d, i) => ({ d, n: e.dayIndex + i + 1 }))
      .filter((x) => x.n <= e.durationDays);
    if (!days.length) continue;
    for (const x of days) items.push(item(input, 'club', x.d, `${e.clubName}: day ${x.n} tasks`, null, null));
    parts.push(`${e.clubName}, days ${days[0]!.n} to ${days[days.length - 1]!.n} of ${e.durationDays}`);
  }
  if (!items.length) return { items: [], basis: 'Your club programme ends before next week.' };
  return { items: items.sort((a, b) => (a.localDate < b.localDate ? -1 : a.localDate > b.localDate ? 1 : 0)).slice(0, 14), basis: `From your club programme: ${parts.join('; ')}.` };
}

export function buildPlanPreview(input: PlanInput): PlanPreview {
  switch (input.kind) {
    case 'activity':
      return activityPlan(input);
    case 'water':
      return waterPlan(input);
    case 'sleep':
      return sleepPlan(input);
    case 'food':
      return foodPlan(input);
    case 'club':
      return clubPlan(input);
  }
}
