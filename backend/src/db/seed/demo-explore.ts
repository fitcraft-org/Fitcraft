/**
 * Sample Explore content for the demo: twelve reels posted by sample members
 * (stock clips from demo-explore-media.ts, stats from the members' own seeded
 * activities), all approved for Explore, one of which asks for a form check
 * and has a sample verified expert's form-check reel as its answer; and five
 * sample real stories, one of them the Story of the week with a published update.
 *
 * Honesty rules (map 5 §4):
 * - A sample real story is an invented testimonial, so it lives in the demo
 *   seed only, is `isDemo` (the reader adds "Sample story — written to show
 *   how real stories will look"), and is built from what the seed records for
 *   that member: the bios, posts, activities, clubs, courses and sample
 *   marathon results. Every number in the words matches those rows.
 * - Milestones are not written by hand: they are worked out from the member's
 *   rows with the same `computeMilestones` the server uses, then picked, so
 *   their dates and trust (checked / recorded / self-reported) match how the
 *   data was recorded. "What helped" lists only things the member really
 *   joined, enrolled in or started, finished only when the record says so.
 * - No before-and-after bodies, no weight or body numbers, no medical
 *   outcomes or cures; covers are scenery and objects, never a stock face.
 *   demo-seed.http.test.ts checks the words against a banned-claims list and
 *   the server's own risky-claims check.
 *
 * Two members from outside India join the sample community here (Lucía in
 * Valencia, Maggie in Leeds) with their own activity history, so their
 * stories' numbers come from real rows too.
 *
 * Called by seedDemoCommunity inside its transaction, last: the sample
 * members, clubs, courses and marathon results exist again by then. The
 * earlier sample reels and stories went with their authors (cascade); this
 * module removes its own two members itself. Ids are stable (`demoId`), times
 * relative to the run, every row `isDemo` where the table has the flag.
 */
import { encodePolyline } from '@fitcraft/geo';
import {
  addDays,
  CRAFT_LABEL,
  localDateOf,
  programDay,
  REEL_CAPTION_MAX,
  type LifeStoryPromptKey,
  type LifeStoryTheme,
  type ReelNextStepType,
  type ReelTopic,
  type Sport,
} from '@fitcraft/shared';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { computeMilestones } from '../../modules/life-stories/milestones';
import type { Database } from '../db.module';
import {
  activities,
  challengeEntries,
  challenges,
  clubMembers,
  clubs,
  comments,
  courseLessons,
  courseProgress,
  courses,
  enrolments,
  healthProfiles,
  lifeStories,
  lifeStoryKindWords,
  lifeStoryReactions,
  lifeStoryReads,
  lifeStoryUpdates,
  postCheers,
  posts,
  programs,
  reels,
  reelViews,
  users,
  web3MarathonEntries,
  web3Marathons,
  wins,
  type StoredLifeStoryHelped,
  type StoredLifeStoryMilestone,
  type StoredLifeStorySection,
} from '../schema';
import { DEMO_EXPERTS } from './demo-clubs';
import { DEMO_CRAFT_TEACHERS } from './demo-crafts';
import { EXPLORE_MEDIA } from './demo-explore-media';
import { demoId, rng } from './demo-util';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MIN_MS = 60_000;

/** Only absolute https URLs from the media file; anything else is missing media. */
const https = (url: string | null | undefined): string | null => (url && /^https:\/\/\S+$/.test(url) ? url : null);

// ---------------------------------------------------------------- new sample members

export interface ExploreMember {
  handle: string;
  name: string;
  bio: string;
  city: string;
  timeZone: string;
  joinedDaysAgo: number;
  /** Age today, stored as a birth year (private) so the story can show an age range. */
  age: number;
}

/** Two sample members from outside India, so the community reads as worldwide. No avatars: initials show. */
export const DEMO_EXPLORE_MEMBERS: ExploreMember[] = [
  {
    handle: 'lucia.walks',
    name: 'Lucía Ortega',
    bio: 'New mum. Pram walks by the old riverbed, and a little running too',
    city: 'Valencia',
    timeZone: 'Europe/Madrid',
    joinedDaysAgo: 150,
    age: 34,
  },
  {
    handle: 'maggie.lifts',
    name: 'Maggie Collins',
    bio: 'Started lifting at 60. Two short sessions a week, slowly.',
    city: 'Leeds',
    timeZone: 'Europe/London',
    joinedDaysAgo: 210,
    age: 61,
  },
];

/** The new members' ids, stable across runs. */
export const demoExploreMemberIds = () => DEMO_EXPLORE_MEMBERS.map((m) => demoId(`explore-member:${m.handle}`));

/** Ages of existing sample members, from their bios (Vikram: "52."). */
const KNOWN_AGES: Record<string, number> = { 'vikram.walks': 52 };

interface PlannedActivity {
  /** Days after the member's first activity. */
  day: number;
  sport: Sport;
  /** `gps`: recorded live in the app (route); `session`: a guided session; `device`: imported from a watch. */
  how: 'gps' | 'session' | 'device';
  km: number | null;
  minutes: number;
  title: string;
  /** UTC hour it starts. */
  hourUtc: number;
}

const YOGA_FOUNDATIONS = ['Breath and posture', 'Standing poses', 'Balance', 'Floor flow', 'Rest and reset'];

/**
 * Lucía: three pram walks a week from day 0 (one in the weeks with broken
 * nights), five Yoga Foundations lessons at nap time, a weekly run-walk in
 * weeks 9–14, her first continuous 5 km on day 112 (exactly 16 weeks after
 * her first walk), then a 4–5.4 km run each week. Day 139, her last run, is
 * two days before the run of the seed.
 */
function luciaPlan(): PlannedActivity[] {
  const r = rng('explore:lucia:plan');
  const out: PlannedActivity[] = [];
  const quietWeeks = new Set([3, 7, 12]);
  for (let week = 0; week < 20; week++) {
    const walkDays = week < 9 ? [0, 2, 5] : [2, 4];
    const days = quietWeeks.has(week) ? walkDays.slice(0, 1) : walkDays;
    for (const d of days) {
      const km = Math.round((2.2 + r() * 1.4) * 100) / 100;
      out.push({ day: week * 7 + d, sport: 'walk', how: 'gps', km, minutes: Math.round((km / 4.3) * 60), title: 'Pram walk, old riverbed', hourUtc: 9 });
    }
    if (week >= 1 && week <= 5) {
      out.push({ day: week * 7 + 4, sport: 'yoga', how: 'session', km: null, minutes: [15, 20, 20, 25, 15][week - 1]!, title: `Yoga Foundations: ${YOGA_FOUNDATIONS[week - 1]}`, hourUtc: 13 });
    }
    if (week >= 9 && week <= 14) {
      const km = Math.round((2.0 + (week - 9) * 0.22 + r() * 0.25) * 100) / 100;
      out.push({ day: week * 7 + 6, sport: 'run', how: 'gps', km, minutes: Math.round(km * 8.6), title: 'Run-walk: one minute on, two off', hourUtc: 8 });
    }
    if (week >= 16) {
      const km = Math.round((4.2 + r() * 1.2) * 100) / 100;
      out.push({ day: week * 7 + 6, sport: 'run', how: 'gps', km, minutes: Math.round(km * 6.7), title: 'Morning run', hourUtc: 8 });
    }
  }
  out.push({ day: 112, sport: 'run', how: 'gps', km: 5.08, minutes: 35, title: 'First 5 km without walking', hourUtc: 8 });
  // The last run is 5 km or more (her reel says "5 km again").
  const last = out.filter((a) => a.sport === 'run').sort((a, b) => b.day - a.day)[0]!;
  if (last.km! < 5) Object.assign(last, { km: 5.21, minutes: 35 });
  return out.sort((a, b) => a.day - b.day);
}

const GYM_FOUNDATIONS = ['Squat, push and pull', 'Hinge and press', 'Machines and the bench', 'Full-body circuit', 'Put it together'];
const DUMBBELL_AT_HOME = ['Legs and back', 'Shoulders and arms', 'Hinge and lunge'];

/**
 * Maggie: two guided GymCraft sessions a week (Gym Foundations for the first
 * four weeks, then Dumbbell strength at home's first three lessons in turn;
 * one session in two quiet weeks), and a longer walk once a week measured by
 * her watch. 28 weeks; day 195, the last walk, is two days before the run.
 */
function maggiePlan(): PlannedActivity[] {
  const r = rng('explore:maggie:plan');
  const out: PlannedActivity[] = [];
  const quietWeeks = new Set([5, 11]);
  let gym = 0;
  for (let week = 0; week < 28; week++) {
    const days = quietWeeks.has(week) ? [1] : [1, 3];
    for (const d of days) {
      const title = week < 4 ? `Gym Foundations: ${GYM_FOUNDATIONS[Math.min(gym, 4)]}` : `Dumbbell strength at home: ${DUMBBELL_AT_HOME[gym % 3]}`;
      out.push({ day: week * 7 + d, sport: 'strength', how: 'session', km: null, minutes: 30 + Math.round(r() * 12), title, hourUtc: 10 });
      gym++;
    }
    const km = Math.round((3.0 + r() * 2.0) * 100) / 100;
    out.push({ day: week * 7 + 6, sport: 'walk', how: 'device', km, minutes: Math.round((km / 4.8) * 60), title: 'Long walk', hourUtc: 11 });
  }
  return out;
}

const PLANS: Record<string, { firstDaysAgo: number; centre: { lat: number; lng: number }; plan: () => PlannedActivity[] }> = {
  // Jardín del Turia, Valencia.
  'lucia.walks': { firstDaysAgo: 141, centre: { lat: 39.4766, lng: -0.3752 }, plan: luciaPlan },
  // Roundhay Park, Leeds (watch walks carry no route here).
  'maggie.lifts': { firstDaysAgo: 197, centre: { lat: 53.8386, lng: -1.4985 }, plan: maggiePlan },
};

/** Courses the new members took (FitCraft records: progress rows). */
const COURSE_PROGRESS: { who: string; course: string; startedDaysAgo: number; done: number; finishedDaysAgo: number | null }[] = [
  // Her five lessons are days 11–39 of her plan (130–102 days ago).
  { who: 'lucia.walks', course: 'yoga-foundations', startedDaysAgo: 130, done: 5, finishedDaysAgo: 101 },
  // Lessons 1–5 are her first five sessions (196–182 days ago).
  { who: 'maggie.lifts', course: 'gym-foundations', startedDaysAgo: 196, done: 5, finishedDaysAgo: 181 },
  { who: 'maggie.lifts', course: 'dumbbell-strength-at-home', startedDaysAgo: 168, done: 3, finishedDaysAgo: null },
];

/** Community challenges the new members joined (by slug; skipped when the base seed's challenge is missing). */
const CHALLENGE_ENTRIES: { who: string; slug: string; daysAgo: number }[] = [{ who: 'lucia.walks', slug: 'move-20', daysAgo: 4 }];

function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** A closed, slightly irregular loop of about `km` around a place (as demo.ts draws them). */
function loop(place: { lat: number; lng: number }, km: number, seed: string) {
  const r = rng(seed);
  const radiusKm = km / (2 * Math.PI) / 1.05;
  const stretch = 0.7 + r() * 0.6;
  const rot = r() * Math.PI;
  const pts: { lat: number; lng: number }[] = [];
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const wobble = 1 + 0.12 * Math.sin(a * 3 + r() * 0.3) + 0.05 * Math.sin(a * 7);
    const x = Math.cos(a) * radiusKm * wobble * stretch;
    const y = Math.sin(a) * radiusKm * wobble;
    const xr = x * Math.cos(rot) - y * Math.sin(rot);
    const yr = x * Math.sin(rot) + y * Math.cos(rot);
    pts.push({ lat: place.lat + yr / 111, lng: place.lng + xr / (111 * Math.cos((place.lat * Math.PI) / 180)) });
  }
  const length = (ps: { lat: number; lng: number }[]) => ps.slice(1).reduce((sum, q, i) => sum + haversine(ps[i]!, q), 0);
  const k = (km * 1000) / length(pts);
  const scaled = pts.map((q) => ({ lat: place.lat + (q.lat - place.lat) * k, lng: place.lng + (q.lng - place.lng) * k }));
  return { polyline: encodePolyline(scaled), distanceM: Math.round(length(scaled)) };
}

// ---------------------------------------------------------------- reels

type NextStepRef =
  | { type: 'club'; slug: string }
  | { type: 'course'; slug: string }
  | { type: 'challenge'; slug: string }
  | { type: 'lesson'; course: string; position: number };

export interface DemoReel {
  /** Stable id label: the post id is `demoId('explore-reel:' + key)`. */
  key: string;
  /** The sample member who posts it. */
  who: string;
  /** EXPLORE_MEDIA.reel key. */
  clip: string;
  hoursAgo: number;
  caption: string;
  topics: ReelTopic[];
  /**
   * The seeded activity behind the stats line: a demo.ts post index (that
   * post's activity, which must be the author's own), or the author's latest
   * activity of a sport (the new members). None: no stats line.
   */
  activity?: { postIndex: number } | { latest: Sport };
  nextStep?: NextStepRef;
  /** The author asked verified experts for a form check (see DEMO_FORM_CHECK). */
  askFormCheck?: boolean;
  /** Views, finishes and cheers from other sample members, and their comments. */
  views: number;
  finished: number;
  cheers: number;
  comments: string[];
}

/** Twelve reels: running 2, strength and form tips 3, yoga 2, walking 1, cycling 1, mobility 1, beginners 1, a group class 1. */
export const DEMO_REELS: DemoReel[] = [
  {
    key: 'ananya-tempo',
    who: 'ananya.runs',
    clip: 'run-overcast-park',
    hoursAgo: 1.5,
    caption: 'Sunday tempo: negative splits for the first time this year. What worked for me: the first 3 km slower than felt right, then let the last 2 km come to you.',
    topics: ['running'],
    activity: { postIndex: 0 },
    nextStep: { type: 'challenge', slug: 'move-20' },
    views: 14,
    finished: 11,
    cheers: 8,
    comments: ['Negative splits are the best feeling.', 'Saving this for tomorrow morning.'],
  },
  {
    key: 'karan-long-run',
    who: 'karan.marathon',
    clip: 'run-rain-street',
    hoursAgo: 6,
    caption: 'Week 9 of 16. First 21 km of the block, slow enough to talk the whole way. Two dates: one at 10 km, one at 16 km.',
    topics: ['running'],
    activity: { postIndex: 4 },
    nextStep: { type: 'club', slug: 'mumbai-sea-face-runners' },
    views: 12,
    finished: 8,
    cheers: 6,
    comments: ['Seven weeks to go. You have got this.', 'Dates at 10 and 16, noted.'],
  },
  {
    key: 'arjun-squat-depth',
    who: 'arjun.lifts',
    clip: 'squat-depth',
    hoursAgo: 20,
    caption: 'Squat depth check: film yourself once a week. Hips just below the knees, chest up, knees following the toes. Slow progress is still progress.',
    topics: ['strength', 'form_tips', 'beginners'],
    nextStep: { type: 'course', slug: 'gym-foundations' },
    askFormCheck: true,
    views: 10,
    finished: 6,
    cheers: 4,
    comments: ['Filming myself was the best thing I did for my squat.'],
  },
  {
    key: 'farhan-lunges',
    who: 'farhan.plays',
    clip: 'lunge-knee-track',
    hoursAgo: 30,
    caption: 'Lunges twice a week for badminton footwork. The cue that fixed mine: front knee follows the middle toes, back knee drops straight down.',
    topics: ['strength', 'form_tips'],
    nextStep: { type: 'club', slug: 'strength-foundations' },
    views: 8,
    finished: 5,
    cheers: 3,
    comments: [],
  },
  {
    key: 'arjun-press-rows',
    who: 'arjun.lifts',
    clip: 'barbell-grip',
    hoursAgo: 56,
    caption: 'Press and rows today. Before every set: grip, brace, breathe, then move. The overhead press finally moved.',
    topics: ['strength', 'form_tips'],
    activity: { postIndex: 17 },
    nextStep: { type: 'lesson', course: 'gym-foundations', position: 1 },
    views: 7,
    finished: 4,
    cheers: 3,
    comments: ['Grip, brace, breathe. Simple and it works.'],
  },
  {
    key: 'meera-cat-cow',
    who: 'meera.yoga',
    clip: 'yoga-cat-cow',
    hoursAgo: 25,
    caption: 'Forty-five minutes before the house wakes up. Cat and cow first, one breath for each movement, then hip openers and a long rest.',
    topics: ['yoga'],
    activity: { postIndex: 11 },
    nextStep: { type: 'club', slug: 'morning-yoga-flow' },
    views: 11,
    finished: 8,
    cheers: 5,
    comments: ['One breath per movement changes everything.'],
  },
  {
    key: 'divya-cobra',
    who: 'divya.eats',
    clip: 'yoga-cobra-light',
    hoursAgo: 11,
    caption: 'New to Morning Yoga Flow this week. Cobra, small and slow: elbows soft, shoulders away from the ears. Nobody is watching, so nobody minds how low it is.',
    topics: ['yoga', 'beginners'],
    nextStep: { type: 'course', slug: 'yoga-foundations' },
    views: 9,
    finished: 7,
    cheers: 5,
    comments: ['Small and slow is the way.'],
  },
  {
    key: 'vikram-walk',
    who: 'vikram.walks',
    clip: 'walk-gravel-pov',
    hoursAgo: 9,
    caption: 'Six months after knee surgery: 4.8 km around the garden without stopping. On stiff mornings the rule is ten slow minutes, and most days ten turns into forty.',
    topics: ['walking', 'beginners'],
    activity: { postIndex: 5 },
    nextStep: { type: 'club', slug: '40-day-transformation' },
    views: 13,
    finished: 10,
    cheers: 7,
    comments: ['The ten-minute rule is going on my fridge.', 'Brilliant consistency!'],
  },
  {
    key: 'rohan-loops',
    who: 'rohan.rides',
    clip: 'ride-city-bridge',
    hoursAgo: 4,
    caption: 'Four loops before the traffic. Headwind on the way back, as always, so the second half is about keeping the effort steady, not the speed.',
    topics: ['cycling'],
    activity: { postIndex: 2 },
    views: 9,
    finished: 6,
    cheers: 4,
    comments: ['Who is riding the Sea Link route this Sunday?'],
  },
  {
    key: 'maggie-shoulders',
    who: 'maggie.lifts',
    clip: 'mobility-shoulders',
    hoursAgo: 44,
    caption: 'Between GymCraft sessions: hands behind my back, lift the chest, five slow breaths. Thirty seconds at the kitchen counter.',
    topics: ['form_tips', 'beginners'],
    nextStep: { type: 'lesson', course: 'yoga-foundations', position: 1 },
    views: 8,
    finished: 6,
    cheers: 4,
    comments: ['Doing this right now at my desk.'],
  },
  {
    key: 'lucia-laces',
    who: 'lucia.walks',
    clip: 'first-run-laces',
    hoursAgo: 40,
    caption: 'Double knot, pram handed over, out of the door. 5 km again this week. Twenty weeks ago my whole plan was a slow walk with the pram.',
    topics: ['running', 'beginners'],
    activity: { latest: 'run' },
    nextStep: { type: 'challenge', slug: 'move-20' },
    views: 12,
    finished: 9,
    cheers: 6,
    comments: ['Twenty weeks! Lovely to see.'],
  },
  {
    key: 'sneha-class-warmup',
    who: 'sneha.moves',
    clip: 'group-mobility-class',
    hoursAgo: 70,
    caption: 'Ten minutes of mobility before the class starts: hips, shoulders, slow breathing. Everyone moves within their own range, and nobody compares.',
    topics: ['beginners', 'form_tips'],
    nextStep: { type: 'course', slug: 'hips-and-lower-back' },
    views: 7,
    finished: 5,
    cheers: 3,
    comments: [],
  },
];

/**
 * A sample verified expert's form check on Arjun's squat reel (which asks for
 * one): her own reel, soft-trimmed from the same clip, answering his question.
 * Skipped when the sample expert isn't there. Words: cues only, no numbers or claims.
 */
export const DEMO_FORM_CHECK = {
  key: 'aditi-form-check',
  /** A DEMO_EXPERTS handle (verified in demo-clubs.ts). */
  expert: 'coach.aditi',
  replyTo: 'arjun-squat-depth',
  clip: 'squat-depth',
  trim: { start: 2, end: 12 },
  hoursAgo: 14,
  caption: 'Form check for Arjun: depth looks good, hips just below the knees. Two cues for next time: press through the middle of your foot, and pause for one breath at the bottom on your lighter sets.',
  topics: ['strength', 'form_tips'] as ReelTopic[],
} as const;

// ---------------------------------------------------------------- real stories

/** Picks one computed milestone: by exact key, or by key prefix plus a word in the title. */
type MilestonePick = { key: string } | { prefix: string; title: string };

type HelpedRef = { type: 'club'; slug: string } | { type: 'course'; slug: string } | { type: 'challenge'; slug: string } | { type: 'marathon'; title: string };

export interface DemoLifeStory {
  /** Stable id label: `demoId('life-story:' + key)`; also the EXPLORE_MEDIA.cover key. */
  key: string;
  who: string;
  title: string;
  summary: string;
  theme: LifeStoryTheme;
  place: string;
  showAgeRange: boolean;
  /** Published this many hours ago (after everything the words mention). */
  publishedHoursAgo: number;
  /** The Story of the week. */
  featured?: boolean;
  sections: Partial<Record<LifeStoryPromptKey, string>>;
  milestones: MilestonePick[];
  helped: HelpedRef[];
  /** Kind words from other sample members (private to the author). */
  kindWords: { who: string; body: string }[];
  /** A published "update" chapter, added this many hours ago (after publishing). */
  update?: { title: string; body: string; hoursAgo: number };
  reads: number;
  helpedBy: number;
}

export const DEMO_LIFE_STORIES: DemoLifeStory[] = [
  {
    key: 'lucia',
    who: 'lucia.walks',
    title: 'Pram walks to my first 5 km',
    summary:
      'After my daughter was born I wanted one thing that was mine. It started with slow walks with the pram along the old riverbed, and sixteen weeks later I ran 5 km without stopping.',
    theme: 'new_parents',
    place: 'Valencia, Spain',
    showAgeRange: true,
    publishedHoursAgo: 30,
    featured: true,
    sections: {
      start:
        "My daughter was eight weeks old. I was tired in a way I didn't know existed, and I hadn't exercised for more than a year. My midwife said gentle walking was fine for me, so that's where I started: half an hour with the pram, very slowly.",
      why: 'I wanted one thing in the day that was mine. Logging the walks made them feel like a plan, not just a way to get the baby to sleep.',
      change:
        'Three walks a week, always the same loop through the park in the old riverbed. At nap times I did Yoga Foundations on the living-room floor. When the walks felt easy, I added a run-walk once a week while my partner had the pram: one minute running, two walking.',
      hard: 'Broken nights. Some weeks I managed one walk, not three, and I had to stop calling that failing. Nothing in the app tells you off for a gap; the next walk just goes on the list.',
      now: "Sixteen weeks after my first logged walk I ran 5 km without a break. I still walk with the pram twice a week and run once a week, and I've just joined Move 20.",
      advice: "Start smaller than you think, and if you've just had a baby, check with your midwife or doctor first. Ten minutes outside counts.",
    },
    milestones: [{ key: 'member_since' }, { key: 'first_activity' }, { key: 'active_days' }, { key: 'first_5k' }],
    helped: [
      { type: 'course', slug: 'yoga-foundations' },
      { type: 'challenge', slug: 'move-20' },
    ],
    kindWords: [
      { who: 'kavya.trails', body: 'Ten minutes outside counts. Exactly what I needed to read today.' },
      { who: 'divya.eats', body: 'Pram walks by the river sound lovely. Well done, Lucía.' },
    ],
    update: {
      title: 'A thank-you, a day later',
      body: 'Thank you for every kind word. A few of you asked how the run-walk worked: one minute running, two walking, the same loop each time, while my partner had the pram. That is still the whole plan.',
      hoursAgo: 6,
    },
    reads: 13,
    helpedBy: 7,
  },
  {
    key: 'vikram',
    who: 'vikram.walks',
    title: 'Walking again at 52, one morning at a time',
    summary:
      "Six months after knee surgery, I turned my physiotherapist's walking plan into a habit, with a cohort and an early walking group keeping me honest.",
    theme: 'comebacks',
    place: 'Delhi',
    showAgeRange: true,
    publishedHoursAgo: 3,
    sections: {
      start:
        'After the operation on my knee, the stairs at home felt like a hill. My physiotherapist gave me a simple plan: walk a little every day and add a few minutes each week. I am 52, and I had never kept to any plan for more than a fortnight.',
      why: 'My daughter put FitCraft on my phone and said: just log the walks, nothing else. Seeing the days add up on the screen made the plan feel like mine, not like homework from the clinic.',
      change:
        'I stopped waiting to feel ready. I walk before breakfast now, with a group that starts at six and finishes with chai. I joined the 40-Day Transformation cohort so that somebody would notice if I disappeared for a week, and this week I signed up for Move 20.',
      hard: 'Cold mornings, when the knee is stiff and the bed is warm. On those days my rule is ten minutes, slowly. Most days ten minutes turns into forty. Some days it stays at ten, and that still counts.',
      now: 'This week I walked 4.8 km around Lodhi Garden without stopping. I finished the Mandala Mission with 18 qualifying days, and I have used two grace days without any guilt. My physio is pleased; I am mostly surprised.',
      advice: 'Start with the smallest walk you can do every day, and follow the plan your physio or doctor gives you. Ten slow minutes on a bad day is still a walk.',
    },
    milestones: [
      { key: 'member_since' },
      { prefix: 'marathon:', title: 'TGIF Mission' },
      { prefix: 'marathon:', title: 'Mandala Mission' },
      { prefix: 'win:', title: 'Daily Walk' },
    ],
    helped: [
      { type: 'club', slug: '40-day-transformation' },
      { type: 'challenge', slug: 'move-20' },
    ],
    kindWords: [
      { who: 'meera.yoga', body: 'The ten-minute rule is going on my fridge. Thank you for writing this.' },
      { who: 'karan.marathon', body: 'Two grace days, zero guilt. I needed that line.' },
    ],
    reads: 11,
    helpedBy: 6,
  },
  {
    key: 'karan',
    who: 'karan.marathon',
    title: 'Seven weeks to my first marathon',
    summary:
      "I'm training for my first full marathon in January. Week 9 of 16 brought my first 21 km, run slowly on purpose, and a lesson about eating on the move.",
    theme: 'running',
    place: 'Delhi',
    showAgeRange: false,
    publishedHoursAgo: 5,
    sections: {
      start: 'Two years ago my longest run was a 5 km office fun run, and I walked half of it. I liked the idea of running far more than I liked running.',
      why: 'A friend finished a marathon and told me the hard part was not race day, it was the sixteen weeks before it. I wanted to find out whether I could be consistent for sixteen weeks.',
      change:
        'I slowed down. Most of my runs are easy enough to talk through, with one track session a week; this week it was six 800-metre repeats. I record every run with GPS, so I can see the plan working instead of guessing.',
      hard: 'Fuelling. My first long runs ended on a bench, completely empty. Now I carry two dates and eat one at 10 km and one at 16 km. It sounds small, but it changed the last hour of every long run.',
      now: "Week 9 of 16. This week I ran 21.2 km for the first time and kept it conversational the whole way. I also came first in the last TGIF Ambition marathon, with 16.3 accepted kilometres on my Friday, which I'm still a little embarrassed about.",
      advice: "Run slower than your ego wants. Write the plan down, then let the app keep the score so you don't have to.",
    },
    milestones: [{ key: 'member_since' }, { prefix: 'marathon:', title: 'TGIF Ambition' }, { key: 'half_marathon' }],
    helped: [
      { type: 'club', slug: 'mumbai-sea-face-runners' },
      { type: 'club', slug: '40-day-transformation' },
      { type: 'marathon', title: 'TGIF Ambition' },
    ],
    kindWords: [
      { who: 'ananya.runs', body: 'Run slower than your ego wants. Reading this before my Sunday long run.' },
      { who: 'rohan.rides', body: 'Seven weeks to go. We will all be cheering.' },
    ],
    reads: 12,
    helpedBy: 5,
  },
  {
    key: 'divya',
    who: 'divya.eats',
    title: 'Eating for energy, not for guilt',
    summary:
      'I used to skip lunch and pay for it by four o\'clock. Photographing my meals and walking after dinner taught me to eat for the afternoon I want.',
    theme: 'weight_health',
    place: 'Kochi',
    showAgeRange: false,
    publishedHoursAgo: 20,
    sections: {
      start: 'I cook for a family of five, and for years I ate whatever was left, standing up, usually late. By four in the afternoon I had no energy and a lot of guilt.',
      why: "A friend showed me the photo scan in FitCraft. I liked that it didn't judge the food; it just showed what was on the plate. For the first time I could see that my problem was the meals I skipped, not the ones I ate.",
      change:
        'I sit down for lunch now: red rice, avial, sambar, sometimes a small fish fry, the same food my mother made, just on a plate at a proper time. I plan dal, curd or paneer into most days, and I walk for ten minutes after every meal.',
      hard: "Old habits. Some days I still catch myself eating over the stove. I've stopped treating those days as failures; I log them anyway and carry on.",
      now: "I'm nearly two weeks into the 40-Day Transformation cohort, and I started Morning Yoga Flow this week. The after-dinner walks around Fort Kochi have become my favourite part of the day.",
      advice: 'Look at what you eat with curiosity, not punishment. Write it down, notice how you feel two hours later, and change one meal at a time.',
    },
    milestones: [{ key: 'member_since' }, { key: 'first_activity' }],
    helped: [
      { type: 'club', slug: 'morning-yoga-flow' },
      { type: 'club', slug: '40-day-transformation' },
    ],
    kindWords: [
      { who: 'vikram.walks', body: 'Ten minutes after every meal. I am stealing that one.' },
      { who: 'sneha.moves', body: 'Curiosity, not punishment. Thank you for this.' },
    ],
    reads: 10,
    helpedBy: 5,
  },
  {
    key: 'maggie',
    who: 'maggie.lifts',
    title: 'I picked up my first dumbbell at 60',
    summary: "I'd never set foot in a gym. Two short guided sessions a week and a long weekly walk later, I carry the shopping up our hill in one go.",
    theme: 'over_50',
    place: 'Leeds, UK',
    showAgeRange: true,
    publishedHoursAgo: 26,
    sections: {
      start: 'I had never lifted anything heavier than a shopping bag on purpose. Gyms felt like places for young people who already knew what they were doing, and I was sixty.',
      why: "My granddaughter was moving flat and I couldn't carry a box of books up the stairs. That annoyed me more than it worried me.",
      change:
        'I did Gym Foundations at home first, with each guided session telling me how many to do and how long to rest. Then two sessions most weeks, and a long walk once a week with my watch on. I started with the lightest dumbbells in the shop.',
      hard: 'Feeling silly. My first goblet squats looked nothing like the video. I kept going because the session told me what to do next, so I never had to think about it.',
      now: "I'm 61 now. I finished Gym Foundations, I'm working through Dumbbell strength at home, and I carry the shopping up our hill in one go.",
      advice: "It's never too late to start, but start light. If you have a health condition, have a word with your GP first, then follow a plan that tells you exactly what to do.",
    },
    milestones: [{ key: 'member_since' }, { key: 'first_activity' }, { prefix: 'course_finished:', title: 'Gym Foundations' }, { key: 'active_days' }],
    helped: [
      { type: 'course', slug: 'gym-foundations' },
      { type: 'course', slug: 'dumbbell-strength-at-home' },
    ],
    kindWords: [
      { who: 'arjun.lifts', body: 'Start light is the best advice there is.' },
      { who: 'vikram.walks', body: 'Never too late. Thank you, Maggie.' },
    ],
    reads: 9,
    helpedBy: 4,
  },
];

/** Every word of the sample stories and reels, for the banned-claims checks. */
export function demoExploreText(): string[] {
  return [
    ...DEMO_REELS.flatMap((r) => [r.caption, ...r.comments]),
    DEMO_FORM_CHECK.caption,
    ...DEMO_LIFE_STORIES.flatMap((s) => [s.title, s.summary, ...Object.values(s.sections), ...s.kindWords.map((k) => k.body), ...(s.update ? [s.update.title, s.update.body] : [])]),
    ...DEMO_EXPLORE_MEMBERS.map((m) => m.bio),
  ];
}

// ---------------------------------------------------------------- seeding

export interface DemoExploreMade {
  members: number;
  activities: number;
  reels: number;
  /** 1 when the sample expert's form check was made. */
  formChecks: number;
  stories: number;
  updates: number;
  featured: string | null;
}

interface People {
  /** The demo.ts members' ids by handle. */
  ids: Record<string, string>;
}

/**
 * What a member's story could cite, worked out from their rows the way the
 * server's `GET /life-stories/milestones` does (LifeStoriesService
 * `loadCandidates`, same queries and wording): milestones with the shared
 * `computeMilestones`, and "what helped" candidates from their club
 * enrolments and memberships, challenge entries, courses and marathons. The
 * demo-seed test checks every snapshot against that endpoint.
 */
async function candidatesOf(tx: Tx, userId: string, timeZone: string, now: number): Promise<{ milestones: StoredLifeStoryMilestone[]; helped: StoredLifeStoryHelped[] }> {
  const [u] = await tx.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, userId));
  if (!u) return { milestones: [], helped: [] };
  const today = localDateOf(new Date(now), timeZone);
  const acts = await tx
    .select({
      id: activities.id,
      sport: activities.sport,
      startedAt: activities.startedAt,
      localDate: activities.localDate,
      distanceM: activities.distanceM,
      elevationGainM: activities.elevationGainM,
      bestEfforts: activities.bestEfforts,
      movingSeconds: activities.movingSeconds,
      trustLevel: activities.trustLevel,
      proofFlags: activities.proofFlags,
      verification: activities.verification,
    })
    .from(activities)
    .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt)));
  const enrolled = await tx
    .select({ e: enrolments, slug: clubs.slug, name: clubs.name, days: programs.durationDays })
    .from(enrolments)
    .innerJoin(clubs, eq(clubs.id, enrolments.clubId))
    .innerJoin(programs, eq(programs.id, enrolments.programId))
    .where(and(eq(enrolments.userId, userId), eq(clubs.state, 'published')))
    .orderBy(asc(enrolments.createdAt));
  const memberOf = await tx
    .select({ clubId: clubs.id, slug: clubs.slug, name: clubs.name, goal: clubs.goal })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(and(eq(clubMembers.userId, userId), eq(clubs.state, 'published')))
    .orderBy(asc(clubMembers.joinedAt));
  const entries = await tx
    .select({ id: challenges.id, slug: challenges.slug, title: challenges.title, organiser: challenges.organiser })
    .from(challengeEntries)
    .innerJoin(challenges, eq(challenges.id, challengeEntries.challengeId))
    .where(and(eq(challengeEntries.userId, userId), eq(challenges.state, 'published')))
    .orderBy(asc(challengeEntries.joinedAt));
  const progress = await tx
    .select({ id: courses.id, slug: courses.slug, title: courses.title, craft: courses.craft, finishedAt: courseProgress.finishedAt })
    .from(courseProgress)
    .innerJoin(courses, eq(courses.id, courseProgress.courseId))
    .where(and(eq(courseProgress.userId, userId), eq(courses.state, 'published')))
    .orderBy(asc(courseProgress.startedAt));
  const marathonRows = await tx
    .select({
      id: web3Marathons.id,
      slug: web3Marathons.slug,
      title: web3Marathons.title,
      endsAt: web3Marathons.endsAt,
      settledAt: web3Marathons.settledAt,
      rank: web3MarathonEntries.rank,
      completed: web3MarathonEntries.completed,
      entrants: sql<number>`(select count(*)::int from ${web3MarathonEntries} e2 where e2.marathon_id = ${web3Marathons.id})`,
    })
    .from(web3MarathonEntries)
    .innerJoin(web3Marathons, eq(web3Marathons.id, web3MarathonEntries.marathonId))
    .where(eq(web3MarathonEntries.userId, userId));
  const winRows = await tx
    .select({ id: wins.id, title: wins.title, completedOn: wins.completedOn })
    .from(wins)
    .where(and(eq(wins.userId, userId), eq(wins.kind, 'personal'), eq(wins.bodyData, false)));

  // A finished programme: completed, or active and past its last day.
  const clubsFinished = enrolled.flatMap(({ e, name, days }) => {
    const tzToday = localDateOf(new Date(now), e.timeZone);
    const done = e.state === 'completed' || (e.state === 'active' && programDay(e.startLocalDate, tzToday) > days);
    if (!done) return [];
    const lastDay = addDays(e.startLocalDate, Math.max(0, days - 1));
    return [{ enrolmentId: e.id, name, days, on: lastDay < tzToday ? lastDay : tzToday }];
  });
  const milestones = computeMilestones({
    joinedOn: localDateOf(u.createdAt, timeZone),
    today,
    activities: acts.map((a) => ({ ...a, sport: a.sport as Sport, proofFlags: Array.isArray(a.proofFlags) ? a.proofFlags : [] })),
    clubsFinished,
    coursesFinished: progress.filter((c) => c.finishedAt).map((c) => ({ courseId: c.id, title: c.title, on: localDateOf(c.finishedAt!, timeZone) })),
    marathons: marathonRows
      .filter((m) => m.settledAt)
      .map((m) => ({ marathonId: m.id, title: m.title, rank: m.rank, entrants: m.entrants, completed: m.completed, on: localDateOf(m.endsAt, timeZone) })),
    wins: winRows.map((w) => ({ winId: w.id, title: w.title, on: w.completedOn })),
  });

  const helped: StoredLifeStoryHelped[] = [];
  const add = (h: Omit<StoredLifeStoryHelped, 'key'>) => {
    const key = `${h.type}:${h.id}`;
    const at = helped.findIndex((x) => x.key === key);
    if (at === -1) helped.push({ ...h, key });
    else if (h.finished && !helped[at]!.finished) helped[at] = { ...h, key };
  };
  for (const { e, slug, name, days } of enrolled) {
    add({ type: 'club', id: e.clubId, slug, title: name, subtitle: `${days}-day programme`, finished: clubsFinished.some((c) => c.enrolmentId === e.id) });
  }
  for (const m of memberOf) add({ type: 'club', id: m.clubId, slug: m.slug, title: m.name, subtitle: m.goal || null, finished: false });
  for (const c of entries) add({ type: 'challenge', id: c.id, slug: c.slug, title: c.title, subtitle: c.organiser, finished: false });
  for (const c of progress) add({ type: 'course', id: c.id, slug: c.slug, title: c.title, subtitle: CRAFT_LABEL[c.craft] ?? null, finished: c.finishedAt != null });
  for (const m of marathonRows) add({ type: 'marathon', id: m.id, slug: m.slug, title: m.title, subtitle: null, finished: m.completed });
  return { milestones, helped };
}

function pickMilestones(all: readonly StoredLifeStoryMilestone[], picks: readonly MilestonePick[]): StoredLifeStoryMilestone[] {
  const out: StoredLifeStoryMilestone[] = [];
  for (const p of picks) {
    const hit = all.find((m) => ('key' in p ? m.key === p.key : m.key.startsWith(p.prefix) && m.title.includes(p.title)));
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** "What helped": only candidates from the member's own records (so finished only when the record says so). */
function pickHelped(all: readonly StoredLifeStoryHelped[], refs: readonly HelpedRef[]): StoredLifeStoryHelped[] {
  const out: StoredLifeStoryHelped[] = [];
  for (const ref of refs) {
    const hit = all.find((h) => h.type === ref.type && ('slug' in ref ? h.slug === ref.slug : h.title.includes(ref.title)));
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

async function nextStepOf(tx: Tx, ref: NextStepRef | undefined): Promise<{ type: ReelNextStepType; id: string } | null> {
  if (!ref) return null;
  if (ref.type === 'club') {
    const [c] = await tx.select({ id: clubs.id }).from(clubs).where(and(eq(clubs.slug, ref.slug), eq(clubs.state, 'published')));
    return c ? { type: 'club', id: c.id } : null;
  }
  if (ref.type === 'course') {
    const [c] = await tx.select({ id: courses.id }).from(courses).where(eq(courses.slug, ref.slug));
    return c ? { type: 'course', id: c.id } : null;
  }
  if (ref.type === 'challenge') {
    const [c] = await tx.select({ id: challenges.id }).from(challenges).where(and(eq(challenges.slug, ref.slug), eq(challenges.state, 'published')));
    return c ? { type: 'challenge', id: c.id } : null;
  }
  const [l] = await tx
    .select({ id: courseLessons.id })
    .from(courseLessons)
    .innerJoin(courses, eq(courses.id, courseLessons.courseId))
    .where(and(eq(courses.slug, ref.course), eq(courseLessons.position, ref.position)));
  return l ? { type: 'lesson', id: l.id } : null;
}

/** `n` distinct members from the pool, in a stable order for the label. */
function sample<T>(pool: readonly T[], n: number, label: string): T[] {
  const r = rng(label);
  return [...pool]
    .map((x) => ({ x, k: r() }))
    .sort((a, b) => a.k - b.k)
    .slice(0, Math.min(n, pool.length))
    .map((y) => y.x);
}

/**
 * Creates the two new sample members (with their activity, courses and a
 * challenge entry), the sample reels and the sample real stories, with views,
 * cheers, comments, reads, "helped" marks and kind words from other sample
 * members. Run after the rest of the demo community exists.
 */
export async function seedDemoExplore(tx: Tx, people: People, now: number): Promise<DemoExploreMade> {
  // ------------------------------------------------------------ the new members
  const newIds = Object.fromEntries(DEMO_EXPLORE_MEMBERS.map((m) => [m.handle, demoId(`explore-member:${m.handle}`)]));
  // Replace them (cascades to their posts, activities, progress, entries and stories).
  await tx.delete(users).where(inArray(users.id, Object.values(newIds)));
  // A real member who already holds a demo handle keeps it; the sample member gets a suffixed one.
  const taken = new Set(
    (await tx.select({ handle: users.handle }).from(users).where(inArray(sql`lower(${users.handle})`, DEMO_EXPLORE_MEMBERS.map((m) => m.handle)))).map((r) => r.handle.toLowerCase()),
  );
  await tx.insert(users).values(
    DEMO_EXPLORE_MEMBERS.map((m) => ({
      id: newIds[m.handle]!,
      handle: taken.has(m.handle) ? `${m.handle}.fc` : m.handle,
      displayName: m.name,
      bio: `${m.bio} · ${m.city}`,
      timeZone: m.timeZone,
      isDemo: true,
      onboardedAt: new Date(now - m.joinedDaysAgo * DAY_MS),
      createdAt: new Date(now - m.joinedDaysAgo * DAY_MS),
    })),
  );
  const ids: Record<string, string> = { ...people.ids, ...newIds };
  const tzOf = (handle: string) => DEMO_EXPLORE_MEMBERS.find((m) => m.handle === handle)?.timeZone ?? 'Asia/Kolkata';
  const year = new Date(now).getUTCFullYear();

  // Birth years (private) for the age ranges the stories show.
  const ages: Record<string, number> = { ...KNOWN_AGES, ...Object.fromEntries(DEMO_EXPLORE_MEMBERS.map((m) => [m.handle, m.age])) };
  for (const [handle, age] of Object.entries(ages)) {
    if (!ids[handle]) continue;
    await tx
      .insert(healthProfiles)
      .values({ userId: ids[handle]!, birthYear: year - age })
      .onConflictDoUpdate({ target: healthProfiles.userId, set: { birthYear: year - age } });
  }

  // Their activity history.
  let activityCount = 0;
  for (const [handle, p] of Object.entries(PLANS)) {
    const tz = tzOf(handle);
    const rows: (typeof activities.$inferInsert)[] = p.plan().map((a, i) => {
      const daysAgo = p.firstDaysAgo - a.day;
      const started = new Date(now - daysAgo * DAY_MS);
      started.setUTCHours(a.hourUtc, 10 + ((i * 7) % 40), 0, 0);
      const moving = a.minutes * 60;
      const route = a.how === 'gps' && a.km ? loop(p.centre, a.km, `explore-route:${handle}:${i}`) : null;
      const distanceM = route?.distanceM ?? (a.km ? Math.round(a.km * 1000) : 0);
      return {
        id: demoId(`explore-activity:${handle}:${i}`),
        ownerId: ids[handle]!,
        idempotencyKey: `demo-explore-${i}`,
        sport: a.sport,
        source: a.how === 'gps' ? 'recorded' : a.how === 'session' ? 'session' : 'healthkit',
        title: a.title,
        startedAt: started,
        timeZone: tz,
        localDate: localDateOf(started, tz),
        elapsedSeconds: moving + (a.how === 'gps' ? 180 : 60),
        movingSeconds: moving,
        distanceM,
        avgSpeedMps: distanceM ? distanceM / moving : null,
        avgHr: a.how === 'device' ? 96 + ((i * 5) % 14) : null,
        maxHr: a.how === 'device' ? 118 + ((i * 3) % 12) : null,
        kcalEstimate: Math.round(a.minutes * (a.sport === 'run' ? 9 : a.sport === 'walk' ? 4.5 : a.sport === 'yoga' ? 3 : 5)),
        kcalMethod: 'met',
        visibility: 'everyone',
        polyline: route?.polyline ?? null,
        deviceName: a.how === 'device' ? 'Apple Watch' : null,
        deviceKind: a.how === 'device' ? 'watch' : null,
        trustLevel: a.how === 'gps' ? 'gps' : a.how === 'session' ? 'in_app' : 'device',
        proofFlags: [],
        createdAt: new Date(started.getTime() + (moving + 300) * 1000),
      } as typeof activities.$inferInsert;
    });
    await tx.insert(activities).values(rows);
    activityCount += rows.length;
  }

  // Their courses (FitCraft records) and the challenge Lucía joined.
  for (const c of COURSE_PROGRESS) {
    const [course] = await tx.select({ id: courses.id }).from(courses).where(eq(courses.slug, c.course));
    if (!course) continue;
    await tx.insert(courseProgress).values({
      userId: ids[c.who]!,
      courseId: course.id,
      currentPosition: Math.min(c.done + 1, 5),
      doneCount: c.done,
      startedAt: new Date(now - c.startedDaysAgo * DAY_MS),
      finishedAt: c.finishedDaysAgo == null ? null : new Date(now - c.finishedDaysAgo * DAY_MS),
    });
  }
  for (const e of CHALLENGE_ENTRIES) {
    const [c] = await tx.select({ id: challenges.id }).from(challenges).where(and(eq(challenges.slug, e.slug), eq(challenges.state, 'published')));
    if (c) await tx.insert(challengeEntries).values({ challengeId: c.id, userId: ids[e.who]!, joinedAt: new Date(now - e.daysAgo * DAY_MS) }).onConflictDoNothing();
  }

  // Who views, cheers, comments and reads: the sample community, with the sample experts and teachers who exist.
  const crowd: Record<string, string> = { ...ids };
  const staff = [...DEMO_EXPERTS.map((x) => x.handle), ...DEMO_CRAFT_TEACHERS.map((x) => x.handle)];
  const present = new Set(
    (await tx.select({ id: users.id }).from(users).where(inArray(users.id, staff.map((h) => demoId(`expert:${h}`))))).map((u) => u.id),
  );
  for (const h of staff) if (present.has(demoId(`expert:${h}`))) crowd[h] = demoId(`expert:${h}`);
  const everyone = Object.keys(crowd);

  // ------------------------------------------------------------ reels
  let reelCount = 0;
  for (const r of DEMO_REELS) {
    const clip = EXPLORE_MEDIA.reel[r.clip];
    const video = https(clip?.video);
    const authorId = ids[r.who];
    if (!clip || !video || !authorId) continue;
    const at = new Date(now - r.hoursAgo * HOUR_MS);
    const postId = demoId(`explore-reel:${r.key}`);

    // The stats line: the author's own activity, finished before the reel was posted.
    let activityId: string | null = null;
    if (r.activity) {
      const [a] =
        'postIndex' in r.activity
          ? await tx
              .select({ id: activities.id })
              .from(activities)
              .where(and(eq(activities.id, demoId(`activity:${r.activity.postIndex}`)), eq(activities.ownerId, authorId)))
          : await tx
              .select({ id: activities.id })
              .from(activities)
              .where(and(eq(activities.ownerId, authorId), eq(activities.sport, r.activity.latest), sql`${activities.startedAt} < ${at.toISOString()}::timestamptz`))
              .orderBy(sql`${activities.startedAt} desc`)
              .limit(1);
      activityId = a?.id ?? null;
    }
    const next = await nextStepOf(tx, r.nextStep);

    await tx.insert(posts).values({ id: postId, authorId, type: 'reel', body: r.caption.slice(0, REEL_CAPTION_MAX), visibility: 'everyone', isDemo: true, createdAt: at });
    await tx.insert(reels).values({
      postId,
      videoKey: video,
      posterKey: https(clip.poster),
      durationSeconds: clip.durationSeconds,
      width: clip.width,
      height: clip.height,
      topics: r.topics,
      activityId,
      showStats: true,
      allowComments: true,
      nextStepType: next?.type ?? null,
      nextStepId: next?.id ?? null,
      // Sample reels are in Explore from the start, as a moderator approved them.
      exploreState: 'approved',
      exploreReviewedAt: at,
      askFormCheck: r.askFormCheck ?? false,
      createdAt: at,
    });

    // Views, finishes, cheers and comments from other sample members, after the reel was posted.
    const others = everyone.filter((h) => h !== r.who);
    const since = Math.max(r.hoursAgo * HOUR_MS - 10 * MIN_MS, 10 * MIN_MS);
    const viewers = sample(others, r.views, `explore-reel-views:${r.key}`);
    if (viewers.length) {
      await tx.insert(reelViews).values(
        viewers.map((h, i) => {
          const first = new Date(at.getTime() + ((i + 1) * since) / (viewers.length + 1));
          const finished = i < r.finished;
          return {
            postId,
            viewerId: crowd[h]!,
            watchedSeconds: finished ? clip.durationSeconds : Math.round(clip.durationSeconds * (0.3 + (i % 4) * 0.12) * 10) / 10,
            finished,
            firstViewedAt: first,
            lastViewedAt: first,
            finishedAt: finished ? new Date(first.getTime() + clip.durationSeconds * 1000) : null,
          };
        }),
      );
    }
    const cheerers = viewers.slice(0, r.cheers);
    if (cheerers.length) {
      await tx.insert(postCheers).values(cheerers.map((h, i) => ({ postId, userId: crowd[h]!, createdAt: new Date(at.getTime() + ((i + 1) * since) / (cheerers.length + 2)) })));
    }
    const commenters = viewers.slice(-r.comments.length || viewers.length).slice(0, r.comments.length);
    for (const [i, body] of r.comments.entries()) {
      const who = commenters[i];
      if (!who) break;
      await tx.insert(comments).values({ id: demoId(`explore-reel-comment:${r.key}:${i}`), postId, authorId: crowd[who]!, body, createdAt: new Date(at.getTime() + ((i + 1) * since) / (r.comments.length + 1)) });
    }
    await tx
      .update(posts)
      .set({ cheerCount: cheerers.length, commentCount: Math.min(r.comments.length, commenters.length) })
      .where(eq(posts.id, postId));
    reelCount++;
  }

  // ------------------------------------------------------------ the form check
  let formChecks = 0;
  const fc = DEMO_FORM_CHECK;
  const expertId = demoId(`expert:${fc.expert}`);
  const fcClip = EXPLORE_MEDIA.reel[fc.clip];
  const fcVideo = https(fcClip?.video);
  const askedId = demoId(`explore-reel:${fc.replyTo}`);
  const fcId = demoId(`explore-reel:${fc.key}`);
  await tx.delete(posts).where(eq(posts.id, fcId));
  const [asked] = await tx.select({ createdAt: posts.createdAt }).from(posts).where(eq(posts.id, askedId));
  if (present.has(expertId) && fcClip && fcVideo && asked) {
    const at = new Date(Math.max(now - fc.hoursAgo * HOUR_MS, asked.createdAt.getTime() + 30 * MIN_MS));
    await tx.insert(posts).values({ id: fcId, authorId: expertId, type: 'reel', body: fc.caption.slice(0, REEL_CAPTION_MAX), visibility: 'everyone', isDemo: true, createdAt: at });
    await tx.insert(reels).values({
      postId: fcId,
      videoKey: fcVideo,
      posterKey: https(fcClip.poster),
      durationSeconds: fcClip.durationSeconds,
      trimStart: fc.trim.start,
      trimEnd: Math.min(fc.trim.end, fcClip.durationSeconds),
      width: fcClip.width,
      height: fcClip.height,
      topics: [...fc.topics],
      showStats: false,
      allowComments: true,
      exploreState: 'approved',
      exploreReviewedAt: at,
      replyTo: askedId,
      createdAt: at,
    });
    formChecks = 1;
  }

  // ------------------------------------------------------------ real stories
  let storyCount = 0;
  let updateCount = 0;
  let featured: string | null = null;
  for (const s of DEMO_LIFE_STORIES) {
    const authorId = ids[s.who];
    if (!authorId) continue;
    const tz = tzOf(s.who);
    const storyId = demoId(`life-story:${s.key}`);
    const published = new Date(now - s.publishedHoursAgo * HOUR_MS);
    const submitted = new Date(published.getTime() - 40 * MIN_MS);
    const created = new Date(published.getTime() - 2 * DAY_MS);
    const sections: StoredLifeStorySection[] = (['start', 'why', 'change', 'hard', 'now', 'advice'] as const)
      .filter((k) => s.sections[k])
      .map((k) => ({ promptKey: k, body: s.sections[k]!, photos: [] }));
    const candidates = await candidatesOf(tx, authorId, tz, now);
    const milestones = pickMilestones(candidates.milestones, s.milestones);
    const helped = pickHelped(candidates.helped, s.helped);

    const others = everyone.filter((h) => h !== s.who);
    const readers = sample(others, s.reads, `explore-story-reads:${s.key}`);
    const helpers = readers.slice(0, s.helpedBy);
    const kind = s.kindWords.filter((k) => k.who !== s.who && ids[k.who]);
    const span = Math.max(s.publishedHoursAgo * HOUR_MS - 10 * MIN_MS, 10 * MIN_MS);
    const featuredAt = s.featured ? new Date(published.getTime() + Math.min(4 * HOUR_MS, span / 2)) : null;

    await tx.insert(lifeStories).values({
      id: storyId,
      authorId,
      title: s.title,
      summary: s.summary,
      coverKey: https(EXPLORE_MEDIA.cover[s.key]),
      theme: s.theme,
      sections,
      milestones,
      helped,
      visibility: 'everyone',
      state: 'published',
      place: s.place,
      showAgeRange: s.showAgeRange,
      contentNote: null,
      language: 'en',
      aiEdited: false,
      flags: [],
      reviewedAt: published,
      submittedAt: submitted,
      approvedAt: published,
      publishedAt: published,
      featuredAt,
      readCount: readers.length,
      helpedCount: helpers.length,
      kindWordCount: kind.length,
      isDemo: true,
      createdAt: created,
      updatedAt: published,
    });
    if (readers.length) {
      await tx.insert(lifeStoryReads).values(readers.map((h, i) => ({ storyId, readerId: crowd[h]!, readAt: new Date(published.getTime() + ((i + 1) * span) / (readers.length + 1)) })));
    }
    if (helpers.length) {
      await tx.insert(lifeStoryReactions).values(helpers.map((h, i) => ({ storyId, userId: crowd[h]!, kind: 'helped' as const, createdAt: new Date(published.getTime() + ((i + 1.5) * span) / (readers.length + 2)) })));
    }
    for (const [i, k] of kind.entries()) {
      await tx.insert(lifeStoryKindWords).values({ id: demoId(`life-story-kind-word:${s.key}:${i}`), storyId, fromId: ids[k.who]!, body: k.body, createdAt: new Date(published.getTime() + ((i + 1) * span) / (kind.length + 1)) });
    }
    if (s.update) {
      const added = new Date(Math.max(now - s.update.hoursAgo * HOUR_MS, published.getTime() + HOUR_MS));
      await tx.insert(lifeStoryUpdates).values({
        id: demoId(`life-story-update:${s.key}:0`),
        storyId,
        title: s.update.title,
        body: s.update.body,
        state: 'published',
        flags: [],
        createdAt: added,
        reviewedAt: new Date(added.getTime() + 20 * MIN_MS),
        publishedAt: new Date(added.getTime() + 20 * MIN_MS),
      });
      updateCount++;
    }
    if (s.featured) featured = storyId;
    storyCount++;
  }

  const made = { members: DEMO_EXPLORE_MEMBERS.length, activities: activityCount, reels: reelCount, formChecks, stories: storyCount, updates: updateCount, featured };
  console.log(
    `Sample Explore: ${made.reels} reels (${made.formChecks} with an expert's form check), ${made.stories} real stories (one Story of the week, ${made.updates} with an update), ${made.members} more sample members with ${made.activities} activities.`,
  );
  return made;
}
