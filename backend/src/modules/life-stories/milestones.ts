import { SPORT_INFO, type MilestoneTrust, type Sport, type TrustLevel } from '@fitcraft/shared';
import type { StoredLifeStoryMilestone } from '../../db/schema';
import { rewardEligible } from '../activities/proof';
import { computeStreak } from '../journey/streak';
import { clock } from '../recaps/summary';
import { computeRecords, RUN_SPORTS, type RecordActivity } from '../users/insights';

/**
 * The milestones a real story can cite (map 4 §2), recounted with trust. Each
 * activity milestone is worked out on three sets, strongest first:
 * - `checked`: reward-eligible activities (GPS or a device, no proof flags, not rejected);
 * - `recorded`: also activities logged in the app that aren't proof of movement (guided, timer, flagged);
 * - `self_reported`: everything, typed-in activities included.
 * FitCraft records (joined, a finished club or course) are `recorded`; a
 * marathon placing is `checked` (marathons count accepted movement only).
 * Never weight or body numbers. Pure: the service loads the rows.
 */

export interface MilestoneActivity extends RecordActivity {
  movingSeconds: number;
  trustLevel: string;
  proofFlags: string[];
  verification: string;
}

export interface MilestoneInput {
  /** YYYY-MM-DD the member joined. */
  joinedOn: string;
  /** Today in the member's time zone. */
  today: string;
  activities: readonly MilestoneActivity[];
  clubsFinished: readonly { enrolmentId: string; name: string; days: number; on: string }[];
  coursesFinished: readonly { courseId: string; title: string; on: string }[];
  marathons: readonly { marathonId: string; title: string; rank: number | null; entrants: number; completed: boolean; on: string }[];
  /** Personal challenge wins without body data. */
  wins: readonly { winId: string; title: string; on: string }[];
}

const TIERS: readonly MilestoneTrust[] = ['checked', 'recorded', 'self_reported'];

const TRUST: readonly TrustLevel[] = ['device', 'gps', 'in_app', 'self_reported'];
const asTrust = (t: string): TrustLevel => (TRUST.includes(t as TrustLevel) ? (t as TrustLevel) : 'self_reported');

/**
 * The strongest tier an activity belongs to. `checked` means movement confirmed
 * by GPS or a device (and passing the proof checks), as the reader's legend
 * says; guided sessions and timers in the app are `recorded`, not proof.
 */
export function tierOf(a: Pick<MilestoneActivity, 'trustLevel' | 'proofFlags' | 'verification'>): MilestoneTrust {
  const trust = asTrust(a.trustLevel);
  const measured = trust === 'gps' || trust === 'device';
  if (measured && rewardEligible(trust, Array.isArray(a.proofFlags) ? a.proofFlags : []) && a.verification !== 'rejected') return 'checked';
  return trust === 'self_reported' ? 'self_reported' : 'recorded';
}

const RANK: Record<MilestoneTrust, number> = { checked: 0, recorded: 1, self_reported: 2 };

/** The activities in a tier: that tier and every stronger one. */
const inTier = <T extends MilestoneActivity>(acts: readonly T[], tier: MilestoneTrust) => acts.filter((a) => RANK[tierOf(a)] <= RANK[tier]);

const byTime = <T extends Pick<MilestoneActivity, 'startedAt' | 'id'>>(acts: readonly T[]) =>
  [...acts].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || (a.id < b.id ? -1 : 1));

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const km = (m: number) => `${(Math.round(m / 100) / 10).toFixed(1)} km`;
const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
};

/** First run of at least `metres`, strongest tier first. */
function firstRun(acts: readonly MilestoneActivity[], metres: number) {
  for (const tier of TIERS) {
    const hit = byTime(inTier(acts, tier)).find((a) => RUN_SPORTS.has(a.sport) && a.distanceM >= metres);
    if (hit) return { trust: tier, date: hit.localDate };
  }
  return null;
}

/**
 * For counts (active days, best streak): the strongest tier whose count is at
 * least 80% of the count over everything, so a few typed-in days don't hide
 * the checked number, and a mostly typed-in history isn't shown as checked.
 */
function countByTier(acts: readonly MilestoneActivity[], count: (acts: readonly MilestoneActivity[]) => number) {
  const all = count(acts);
  if (all <= 0) return null;
  for (const tier of TIERS) {
    const n = count(inTier(acts, tier));
    if (n >= all * 0.8) return { trust: tier, n };
  }
  return { trust: 'self_reported' as MilestoneTrust, n: all };
}

const activeDays = (acts: readonly MilestoneActivity[]) => new Set(acts.map((a) => a.localDate));
const latestDay = (acts: readonly MilestoneActivity[]) => acts.reduce<string | null>((max, a) => (max == null || a.localDate > max ? a.localDate : max), null);

/** Every milestone the member could include, oldest first. */
export function computeMilestones(input: MilestoneInput): StoredLifeStoryMilestone[] {
  const acts = input.activities;
  const out: StoredLifeStoryMilestone[] = [];

  out.push({ key: 'member_since', date: input.joinedOn, title: 'Joined FitCraft', detail: null, trust: 'recorded', section: null });

  // The real start of the journey, tagged by how that first activity was known.
  const first = byTime(acts)[0];
  if (first) {
    out.push({ key: 'first_activity', date: first.localDate, title: 'First activity', detail: SPORT_INFO[first.sport as Sport]?.label ?? null, trust: tierOf(first), section: 'insights' });
  }

  const days = countByTier(acts, (xs) => activeDays(xs).size);
  if (days && days.n >= 2) {
    const tierActs = inTier(acts, days.trust);
    out.push({ key: 'active_days', date: latestDay(tierActs) ?? input.today, title: plural(days.n, 'active day'), detail: null, trust: days.trust, section: 'insights' });
  }

  const streak = countByTier(acts, (xs) => computeStreak(activeDays(xs), input.today).best);
  if (streak && streak.n >= 7) {
    const tierActs = inTier(acts, streak.trust);
    out.push({ key: 'streak_best', date: latestDay(tierActs) ?? input.today, title: `Best streak: ${plural(streak.n, 'day')}`, detail: null, trust: streak.trust, section: 'insights' });
  }

  for (const [key, metres, title] of [
    ['first_5k', 5000, 'First 5 km run'],
    ['first_10k', 10000, 'First 10 km run'],
    ['half_marathon', 21097, 'First half marathon'],
  ] as const) {
    const hit = firstRun(acts, metres);
    if (hit) out.push({ key, date: hit.date, title, detail: null, trust: hit.trust, section: 'records' });
  }

  for (const tier of TIERS) {
    let metres = 0;
    const hit = byTime(inTier(acts, tier)).find((a) => (metres += a.distanceM) >= 500_000);
    if (hit) {
      out.push({ key: 'km_500', date: hit.localDate, title: '500 km moved', detail: null, trust: tier, section: 'records' });
      break;
    }
  }

  // Personal records, from the strongest tier that has each one.
  const RECORDS = [
    ['run_5k', 'Fastest 5 km'],
    ['run_10k', 'Fastest 10 km'],
    ['run_half', 'Fastest half marathon'],
    ['longest_run', 'Longest run'],
    ['longest_ride', 'Longest ride'],
  ] as const;
  for (const [key, title] of RECORDS) {
    for (const tier of TIERS) {
      const r = computeRecords(inTier(acts, tier)).find((x) => x.key === key);
      if (!r) continue;
      const detail = key === 'longest_run' || key === 'longest_ride' ? km(r.value) : clock(r.value);
      out.push({ key: `record_${key}`, date: r.localDate, title, detail, trust: tier, section: 'records' });
      break;
    }
  }

  for (const c of input.clubsFinished) {
    out.push({ key: `club_finished:${c.enrolmentId}`, date: c.on, title: `Finished ${c.name}`, detail: `${c.days}-day programme`, trust: 'recorded', section: 'records' });
  }
  for (const c of input.coursesFinished) {
    out.push({ key: `course_finished:${c.courseId}`, date: c.on, title: `Finished ${c.title}`, detail: null, trust: 'recorded', section: null });
  }
  for (const m of input.marathons) {
    if (m.rank == null && !m.completed) continue;
    out.push({
      key: `marathon:${m.marathonId}`,
      date: m.on,
      title: m.rank != null ? `${ordinal(m.rank)} of ${m.entrants} · ${m.title}` : `Completed ${m.title}`,
      detail: null,
      trust: 'checked',
      section: 'records',
    });
  }
  for (const w of input.wins) {
    // Win titles already read like "Daily Walk Challenge Winner".
    const won = /\s+winner$/i.test(w.title) ? `Won the ${w.title.replace(/\s+winner$/i, '')}` : `Won ${w.title}`;
    out.push({ key: `win:${w.winId}`, date: w.on, title: won, detail: null, trust: 'self_reported', section: 'records' });
  }

  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Active days over everything and the first activity's date: for "You've moved on 214 days since March". */
export function journeyOf(acts: readonly Pick<MilestoneActivity, 'localDate'>[]): { activeDays: number; since: string | null } {
  const days = new Set(acts.map((a) => a.localDate));
  const since = [...days].sort()[0] ?? null;
  return { activeDays: days.size, since };
}
