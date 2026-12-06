/**
 * Sample clubs for the demo (FitCraft 2.0 Clubs): three sample experts, two
 * community clubs (Bengaluru Morning Walkers from the slide, and Mumbai Sea
 * Face Runners), two expert-led clubs, and a 40-Day Transformation club with
 * a running cohort (check-ins, Day 0 and Day 10 checkpoints, sample expert
 * notes) and a next cohort. Each expert club has three live sessions on Jitsi
 * links (one of each access level), and two Circles have private check-ins,
 * cheers and their chats. Everything is `isDemo`, and every date is relative
 * to the run (Asia/Kolkata).
 *
 * Called by seedDemoCommunity inside its transaction, after the earlier
 * sample clubs and members were removed.
 */
import {
  addDays,
  localDateOf,
  programDay,
  type CheckpointAnswers,
  type CheckpointDay,
  type ClubKind,
  type PlanAdjustment,
  type SessionAccess,
} from '@fitcraft/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { accessTierOf, cohortLabel, sampleExpertNote, summarize } from '../../modules/clubs/rules';
import { systemLine } from '../../modules/messaging/views';
import type { Database } from '../db.module';
import {
  checkins,
  circleCheckinCheers,
  circleCheckins,
  circleMembers,
  circles,
  clubCheckpoints,
  clubCohorts,
  clubMembers,
  clubSessions,
  clubs,
  conversationMembers,
  conversations,
  enrolments,
  experts,
  messages,
  posts,
  programs,
  programTasks,
  users,
} from '../schema';
import { demoId, rng } from './demo-util';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type ProgramRow = typeof programs.$inferSelect;
type TaskRow = { id: string; dayIndex: number };

const TZ = 'Asia/Kolkata';
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

interface DemoExpert {
  handle: string;
  name: string;
  discipline: string;
  city: string;
  headline: string;
  biography: string;
  languages: string[];
  areas: string[];
  credential: string;
}

/** Sample experts: neutral credentials, clearly marked as samples, never listed in the real expert directory. */
export const DEMO_EXPERTS: DemoExpert[] = [
  {
    handle: 'coach.aditi',
    name: 'Aditi Rao',
    discipline: 'strength_coach',
    city: 'Bengaluru',
    headline: 'Strength coach. Form first, steady progress.',
    biography: 'Sample expert for the demo. Coaches people through their first months of strength training with simple plans and plenty of rest.',
    languages: ['English', 'Kannada', 'Hindi'],
    areas: ['Strength training', 'Beginners'],
    credential: 'Strength and conditioning certificate',
  },
  {
    handle: 'yoga.nikhil',
    name: 'Nikhil Joshi',
    discipline: 'yoga_teacher',
    city: 'Pune',
    headline: 'Yoga teacher. Breath, mobility and calm mornings.',
    biography: 'Sample expert for the demo. Teaches short daily practices for people who sit a lot and sleep too little.',
    languages: ['English', 'Marathi', 'Hindi'],
    areas: ['Yoga', 'Mobility', 'Breathing'],
    credential: '200-hour yoga teacher training',
  },
  {
    handle: 'coach.sara',
    name: 'Sara Thomas',
    discipline: 'fitness_coach',
    city: 'Mumbai',
    headline: 'Fitness coach. Habits that last past day 40.',
    biography: 'Sample expert for the demo. Runs group programs built on small daily habits and honest check-ins.',
    languages: ['English', 'Malayalam', 'Hindi'],
    areas: ['General fitness', 'Habit building'],
    credential: 'Personal training certificate',
  },
];

/** The sample experts' ids, so the demo seed replaces them with the rest of the demo community. */
export const demoExpertIds = () => DEMO_EXPERTS.map((x) => demoId(`expert:${x.handle}`));

interface DemoEnrolment {
  who: string;
  /** Self-paced programs: today's program day. Cohort members follow the cohort. */
  day?: number;
  /** Share of past days with a check-in. */
  rate: number;
  checkpoints: CheckpointDay[];
  /** Checkpoints the sample expert has already answered. */
  notes: CheckpointDay[];
  plan?: PlanAdjustment;
}

interface DemoCircle {
  name: string;
  purpose: string;
  capacity: number;
  organiser: string;
  members: string[];
  checkins: { who: string; hoursAgo: number; body: string; minutes?: number; cheers: string[] }[];
  messages: { who: string; hoursAgo: number; body: string }[];
}

interface DemoClub {
  slug: string;
  name: string;
  kind: ClubKind;
  city: string | null;
  /** A sample expert's handle; null for FitCraft. */
  organiser: string | null;
  goal: string;
  description: string;
  forWho: string;
  includes: string[];
  tracks: string[];
  /** Free members (the discussion). Enrolled members and the organiser are members too. */
  members: string[];
  /** Premium enrolments: self-paced in expert-led clubs, the current cohort in the 40-day club. */
  enrolled: DemoEnrolment[];
  /** Cohort starts relative to today; the first is the current one. */
  cohorts?: number[];
  /** Three sessions: tomorrow (everyone), in 3 days (members), in 6 days (premium). */
  sessions: [topic: string, description: string][];
  posts: { who: string; hoursAgo: number; body: string }[];
  circle?: DemoCircle;
}

const SESSION_SLOTS: { days: number; access: SessionAccess; minutes: number }[] = [
  { days: 1, access: 'everyone', minutes: 30 },
  { days: 3, access: 'members', minutes: 45 },
  { days: 6, access: 'premium', minutes: 45 },
];

export const DEMO_CLUBS: DemoClub[] = [
  {
    slug: 'bengaluru-morning-walkers',
    name: 'Bengaluru Morning Walkers',
    kind: 'community',
    city: 'Bengaluru',
    organiser: null,
    goal: 'Walk before work, together',
    description:
      'A free club for people who like to start the day on foot. Members post their morning walks, meet for weekend loops around Cubbon Park and Lalbagh, and keep each other going on the slow days.',
    forWho: 'Anyone who wants a steady morning walking habit, at any pace.',
    includes: ['Morning walk check-ins', 'Weekend group walks', 'Circles for smaller groups', 'Encouragement, never speed rankings'],
    tracks: [],
    members: ['ananya.runs', 'vikram.walks', 'divya.eats', 'meera.yoga', 'kavya.trails', 'sneha.moves', 'farhan.plays', 'rohan.rides'],
    enrolled: [],
    sessions: [],
    posts: [
      { who: 'ananya.runs', hoursAgo: 5, body: 'Cubbon Park, 6:10 tomorrow by the bandstand. Slow pace, chai after. Who is in?' },
      { who: 'vikram.walks', hoursAgo: 27, body: '8,000 steps before 8 am today. The knee felt fine the whole way.' },
    ],
    circle: {
      name: 'Cubbon Park 6 am',
      purpose: 'Early walkers who check in before work and keep each other going on slow days.',
      capacity: 12,
      organiser: 'ananya.runs',
      members: ['vikram.walks', 'divya.eats', 'meera.yoga', 'kavya.trails', 'sneha.moves'],
      checkins: [
        { who: 'vikram.walks', hoursAgo: 3, body: 'Two laps of the park before the rain. Felt easy today.', minutes: 45, cheers: ['ananya.runs', 'meera.yoga', 'divya.eats'] },
        { who: 'divya.eats', hoursAgo: 8, body: 'A short one: 20 minutes around the lake, then breakfast.', minutes: 20, cheers: ['ananya.runs'] },
        { who: 'ananya.runs', hoursAgo: 26, body: 'Walked with my mother today. The slowest walk this month and the best one.', minutes: 35, cheers: ['vikram.walks', 'kavya.trails', 'sneha.moves', 'meera.yoga'] },
      ],
      messages: [
        { who: 'ananya.runs', hoursAgo: 30, body: 'Welcome in, everyone. Post a check-in whenever you walk, even a short one.' },
        { who: 'kavya.trails', hoursAgo: 6, body: 'Anyone up for the Lalbagh loop on Saturday?' },
      ],
    },
  },
  {
    slug: 'mumbai-sea-face-runners',
    name: 'Mumbai Sea Face Runners',
    kind: 'community',
    city: 'Mumbai',
    organiser: null,
    goal: 'Easy runs by the sea, every pace welcome',
    description:
      'A free club for runners and run-walkers along Marine Drive and Worli Sea Face. Post your runs, find company for the weekend long run, and cheer on the people just starting out.',
    forWho: 'Runners of every pace, including run-walk beginners.',
    includes: ['Run check-ins', 'Weekend long-run meetups', 'Circles for smaller groups'],
    tracks: [],
    members: ['rohan.rides', 'karan.marathon', 'kavya.trails', 'arjun.lifts', 'sneha.moves'],
    enrolled: [],
    sessions: [],
    posts: [{ who: 'karan.marathon', hoursAgo: 11, body: 'Sunday long run from Nariman Point at 6. Conversational pace, 14 km, turn back whenever you like.' }],
  },
  {
    slug: 'strength-foundations',
    name: 'Strength Foundations',
    kind: 'expert',
    city: null,
    organiser: 'coach.aditi',
    goal: 'Lift safely, three times a week',
    description:
      'An expert-led club for people new to strength training. Follow the 40-day program at your own pace, check in after each session, and review your progress with Aditi on Day 10, 20 and 40.',
    forWho: 'Beginners and returners who want a simple, safe strength routine.',
    includes: ['A 40-day program with daily tasks', 'Checkpoint reviews with your expert', 'Live form clinics'],
    tracks: [],
    members: ['farhan.plays'],
    enrolled: [
      { who: 'arjun.lifts', day: 8, rate: 0.9, checkpoints: [0], notes: [0] },
      { who: 'sneha.moves', day: 15, rate: 0.75, checkpoints: [0, 10], notes: [0] },
    ],
    sessions: [
      ['Squat form clinic', 'Bring a chair and a phone stand. We check depth and knee tracking together.'],
      ['Building a three-day routine', 'How to fit three short sessions into a busy week.'],
      ['Q&A: progress without pain', 'Your questions on soreness, rest days and adding weight.'],
    ],
    posts: [{ who: 'arjun.lifts', hoursAgo: 16, body: 'Week two of the program. Goblet squats feel steady now, adding 2 kg next time.' }],
  },
  {
    slug: 'morning-yoga-flow',
    name: 'Morning Yoga Flow',
    kind: 'expert',
    city: null,
    organiser: 'yoga.nikhil',
    goal: 'Twenty minutes of yoga before the day starts',
    description:
      'An expert-led club for a short daily practice: gentle flows, breathing and mobility. Nikhil reviews your checkpoints and runs live sessions every week.',
    forWho: 'Anyone who wants a calm, consistent morning practice, from complete beginners up.',
    includes: ['A 40-day program with daily tasks', 'Checkpoint reviews with your expert', 'Live flow and breathing sessions'],
    tracks: [],
    members: ['vikram.walks'],
    enrolled: [
      { who: 'meera.yoga', day: 22, rate: 0.95, checkpoints: [0, 10, 20], notes: [0, 10], plan: 'harder' },
      { who: 'divya.eats', day: 3, rate: 1, checkpoints: [0], notes: [] },
    ],
    sessions: [
      ['Morning flow for stiff backs', 'A gentle 30-minute flow. A mat and a cushion are enough.'],
      ['Breathing for better sleep', 'Simple breathing to wind down in the evening.'],
      ['Q&A: making practice stick', 'How to keep going on busy mornings.'],
    ],
    posts: [{ who: 'meera.yoga', hoursAgo: 9, body: 'Day 22, and the second half asks a little more. Twenty-five minutes this morning and it felt good.' }],
  },
  {
    slug: '40-day-transformation',
    name: '40-Day Transformation',
    kind: 'transformation',
    city: null,
    organiser: 'coach.sara',
    goal: 'Forty days to a routine that lasts',
    description:
      'One course, two ways to take part. Join the discussion for free, or take the 40-day program in a cohort with a fixed start date and review your progress with Sara on Day 0, 10, 20 and 40.',
    forWho: 'Anyone ready for forty days of movement and small daily habits, with a group that starts together.',
    includes: ['Free discussion for everyone', 'The 40-day program in cohorts', 'Checkpoints on Day 0, 10, 20 and 40', 'Live sessions with your expert'],
    tracks: ['Daily steps', 'Active minutes', 'How you feel'],
    members: ['ananya.runs', 'meera.yoga', 'sneha.moves', 'arjun.lifts'],
    cohorts: [-12, 12],
    enrolled: [
      { who: 'karan.marathon', rate: 0.95, checkpoints: [0, 10], notes: [0, 10] },
      { who: 'vikram.walks', rate: 0.9, checkpoints: [0, 10], notes: [0] },
      { who: 'divya.eats', rate: 0.85, checkpoints: [0, 10], notes: [10] },
      { who: 'kavya.trails', rate: 0.7, checkpoints: [0, 10], notes: [0, 10] },
      { who: 'rohan.rides', rate: 0.6, checkpoints: [0], notes: [0] },
      { who: 'farhan.plays', rate: 0.5, checkpoints: [0, 10], notes: [] },
    ],
    sessions: [
      ['Welcome to your 40 days', 'How the program, daily check-ins and checkpoints work.'],
      ['Day 10: what your numbers say', 'Reading your first ten days, and what to change.'],
      ['Planning your second half', 'Choosing to keep the plan, go lighter or go harder on Day 20.'],
    ],
    posts: [
      { who: 'vikram.walks', hoursAgo: 4, body: 'Day 13 of the cohort. Checked in every day this week, even the rainy ones.' },
      { who: 'ananya.runs', hoursAgo: 20, body: 'Not in the cohort this time, but following along. The next one starts soon if anyone wants company.' },
    ],
    circle: {
      name: 'Evening Check-in Crew',
      purpose: 'Cohort members who check in after work and keep each other honest.',
      capacity: 15,
      organiser: 'vikram.walks',
      members: ['karan.marathon', 'divya.eats', 'kavya.trails', 'rohan.rides', 'farhan.plays', 'ananya.runs'],
      checkins: [
        { who: 'karan.marathon', hoursAgo: 2, body: 'Day 13 done: 30 minutes easy and the stretching task.', minutes: 30, cheers: ['vikram.walks', 'kavya.trails'] },
        { who: 'farhan.plays', hoursAgo: 7, body: 'Missed two days, back today with a short walk. Starting again.', minutes: 15, cheers: ['vikram.walks', 'divya.eats', 'karan.marathon', 'rohan.rides'] },
        { who: 'divya.eats', hoursAgo: 23, body: 'Walked after dinner instead of scrolling. Small win.', minutes: 20, cheers: ['kavya.trails'] },
        { who: 'vikram.walks', hoursAgo: 28, body: 'Day 11 and my energy is better than on Day 0.', minutes: 40, cheers: ['karan.marathon', 'farhan.plays', 'ananya.runs'] },
      ],
      messages: [
        { who: 'vikram.walks', hoursAgo: 50, body: 'Glad you are all here. A quick check-in each evening is enough.' },
        { who: 'kavya.trails', hoursAgo: 5, body: 'Day 10 checkpoint done. The summary was more honest than I expected.' },
      ],
    },
  },
];

/** "strength-foundations" → "StrengthFoundations". */
const pascal = (slug: string) =>
  slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');

function sampleAnswers(day: CheckpointDay, r: () => number, plan: PlanAdjustment | undefined): CheckpointAnswers {
  if (day === 10) return { day: 10, energy: 3 + Math.floor(r() * 2) };
  if (day === 20) return { day: 20, plan: plan ?? 'keep' };
  return {
    day,
    activeMinutes: 15 + Math.floor(r() * 25),
    steps: 4000 + Math.floor(r() * 45) * 100,
    energy: 2 + Math.floor(r() * 3),
    sleepHours: Math.round((6 + r() * 1.5) * 10) / 10,
    weightKg: Math.round((58 + r() * 30) * 10) / 10,
    shareWeight: r() < 0.4,
  };
}

interface People {
  ids: Record<string, string>;
  names: Record<string, string>;
  handleOf: (handle: string) => string;
}

/**
 * Creates the sample experts and clubs. Returns what it made, or null when
 * there is no published 40-day program yet (run the base seed first).
 */
export async function seedDemoClubs(tx: Tx, people: People, now: number): Promise<{ clubs: number; circles: number; sessions: number } | null> {
  const [program] = await tx
    .select()
    .from(programs)
    .where(and(eq(programs.state, 'published'), eq(programs.durationDays, 40)))
    .orderBy(asc(programs.createdAt), asc(programs.id))
    .limit(1);
  if (!program) {
    console.log('Demo clubs: no published 40-day program yet (run the base seed first), so no sample clubs.');
    return null;
  }
  const taskRows = await tx
    .select({ id: programTasks.id, dayIndex: programTasks.dayIndex })
    .from(programTasks)
    .where(and(eq(programTasks.programId, program.id), eq(programTasks.programVersion, program.version)))
    .orderBy(asc(programTasks.dayIndex), asc(programTasks.title));
  const tasksByDay = new Map<number, TaskRow[]>();
  for (const t of taskRows) tasksByDay.set(t.dayIndex, [...(tasksByDay.get(t.dayIndex) ?? []), t]);
  const today = localDateOf(new Date(now), TZ);

  // ------------------------------------------------------------ sample experts
  const ids: Record<string, string> = { ...people.ids };
  const names: Record<string, string> = { ...people.names };
  for (const x of DEMO_EXPERTS) {
    ids[x.handle] = demoId(`expert:${x.handle}`);
    names[x.handle] = x.name;
  }
  await tx.insert(users).values(
    DEMO_EXPERTS.map((x, i) => ({
      id: ids[x.handle]!,
      handle: people.handleOf(x.handle),
      displayName: x.name,
      bio: `${x.headline} · ${x.city}`,
      isDemo: true,
      onboardedAt: new Date(now - (90 + i) * DAY_MS),
      createdAt: new Date(now - (90 + i) * DAY_MS),
    })),
  );
  await tx.insert(experts).values(
    DEMO_EXPERTS.map((x) => ({
      userId: ids[x.handle]!,
      discipline: x.discipline,
      headline: x.headline,
      biography: x.biography,
      languages: x.languages,
      areas: x.areas,
      services: [{ title: 'Club program reviews', format: 'In the app' }],
      credentials: [{ title: x.credential, issuer: 'Sample credential (demo)', year: 2020 }],
      availabilityNote: 'Sample expert for the demo. Not available for bookings.',
      verifiedAt: new Date(now - 60 * DAY_MS),
      // Kept out of the real expert directory.
      isListed: false,
    })),
  );

  // ------------------------------------------------------------ clubs
  const premium = new Set<string>();
  let circleCount = 0;
  let sessionCount = 0;
  for (const c of DEMO_CLUBS) {
    const clubId = demoId(`club:${c.slug}`);
    const organiserId = c.organiser ? ids[c.organiser]! : null;
    await tx.insert(clubs).values({
      id: clubId,
      slug: c.slug,
      name: c.name,
      description: c.description,
      goal: c.goal,
      forWho: c.forWho,
      includes: c.includes,
      tracks: c.tracks,
      city: c.city,
      kind: c.kind,
      accessTier: accessTierOf(c.kind),
      programId: c.kind === 'community' ? null : program.id,
      organiserId,
      state: 'published',
      isDemo: true,
      createdAt: new Date(now - 120 * DAY_MS),
    });

    const cohortIds: string[] = [];
    const labels: string[] = [];
    for (const [i, startsIn] of (c.cohorts ?? []).entries()) {
      const startsOn = addDays(today, startsIn);
      const label = cohortLabel(startsOn, labels);
      labels.push(label);
      const id = demoId(`cohort:${c.slug}:${i}`);
      await tx.insert(clubCohorts).values({ id, clubId, label, startsOn, capacity: 30, createdAt: new Date(now - 40 * DAY_MS) });
      cohortIds.push(id);
    }

    // Members: the organiser, the free members and everyone enrolled (enrolling makes you a member).
    const memberHandles = [...new Set([...(c.organiser ? [c.organiser] : []), ...c.members, ...c.enrolled.map((e) => e.who)])];
    await tx.insert(clubMembers).values(
      memberHandles.map((h, i) => ({ clubId, userId: ids[h]!, status: 'active' as const, timeZone: TZ, joinedAt: new Date(now - (45 - i) * DAY_MS) })),
    );
    await tx.update(clubs).set({ memberCount: memberHandles.length }).where(eq(clubs.id, clubId));

    for (const en of c.enrolled) {
      const start = c.cohorts ? addDays(today, c.cohorts[0]!) : addDays(today, -((en.day ?? 1) - 1));
      await seedEnrolment(tx, {
        id: demoId(`enrolment:${c.slug}:${en.who}`),
        userId: ids[en.who]!,
        name: names[en.who]!,
        clubId,
        program,
        tasksByDay,
        start,
        today,
        cohortId: c.cohorts ? cohortIds[0]! : null,
        en,
        expertId: organiserId,
      });
      premium.add(ids[en.who]!);
    }

    if (organiserId) {
      for (const [i, [topic, description]] of c.sessions.entries()) {
        const slot = SESSION_SLOTS[i]!;
        await tx.insert(clubSessions).values({
          id: demoId(`session:${c.slug}:${i}`),
          clubId,
          expertId: organiserId,
          createdBy: organiserId,
          topic,
          description,
          // 07:30 in India.
          startsAt: new Date(`${addDays(today, slot.days)}T02:00:00Z`),
          durationMin: slot.minutes,
          access: slot.access,
          meetingUrl: `https://meet.jit.si/FitCraftDemo-${pascal(c.slug)}-${i + 1}`,
          isDemo: true,
          createdAt: new Date(now - 2 * DAY_MS),
        });
        sessionCount++;
      }
    }

    if (c.posts.length) {
      await tx.insert(posts).values(
        c.posts.map((p, i) => ({
          id: demoId(`club-post:${c.slug}:${i}`),
          authorId: ids[p.who]!,
          type: 'club' as const,
          body: p.body,
          visibility: 'everyone' as const,
          clubId,
          linkedType: 'club',
          linkedId: clubId,
          isDemo: true,
          createdAt: new Date(now - p.hoursAgo * HOUR_MS),
        })),
      );
    }

    if (c.circle) {
      await seedCircle(tx, { slug: c.slug, clubId, circle: c.circle, ids, names, now });
      circleCount++;
    }
  }

  // Premium (demo switch) for the sample members with a premium enrolment.
  if (premium.size) await tx.update(users).set({ premiumSince: new Date(now - 30 * DAY_MS) }).where(inArray(users.id, [...premium]));
  return { clubs: DEMO_CLUBS.length, circles: circleCount, sessions: sessionCount };
}

/** A premium enrolment with check-ins on most past days, its checkpoints and some sample expert notes. */
async function seedEnrolment(
  tx: Tx,
  o: {
    id: string;
    userId: string;
    name: string;
    clubId: string;
    program: ProgramRow;
    tasksByDay: Map<number, TaskRow[]>;
    start: string;
    today: string;
    cohortId: string | null;
    en: DemoEnrolment;
    expertId: string | null;
  },
): Promise<void> {
  const r = rng(`enrolment:${o.id}`);
  const rawDay = programDay(o.start, o.today);
  await tx.insert(enrolments).values({
    id: o.id,
    userId: o.userId,
    clubId: o.clubId,
    programId: o.program.id,
    programVersion: o.program.version,
    startLocalDate: o.start,
    timeZone: TZ,
    cohortId: o.cohortId,
    premium: true,
    plan: o.en.plan ?? 'keep',
    createdAt: new Date(`${addDays(o.start, -2)}T04:00:00Z`),
  });

  // Check-ins on the days before today; some days are missed.
  const rows: (typeof checkins.$inferInsert)[] = [];
  for (let d = 1; d < Math.min(rawDay, o.program.durationDays + 1); d++) {
    if (r() > o.en.rate) continue;
    const date = addDays(o.start, d - 1);
    (o.tasksByDay.get(d) ?? []).forEach((t, i) => {
      if (i > 0 && r() < 0.35) return;
      rows.push({
        enrolmentId: o.id,
        taskId: t.id,
        dayIndex: d,
        idempotencyKey: `demo:${o.id}:${d}:${i}`,
        completedAt: new Date(`${date}T${String(1 + i).padStart(2, '0')}:30:00Z`),
        isLate: false,
      });
    });
  }
  if (rows.length) await tx.insert(checkins).values(rows);

  for (const day of o.en.checkpoints) {
    const answers = sampleAnswers(day, r, o.en.plan);
    const at = new Date(`${addDays(o.start, Math.max(day, 1) - 1)}T13:30:00Z`);
    const upTo = rows.filter((x) => x.dayIndex <= day);
    const summary =
      day === 0
        ? null
        : summarize({
            daysCheckedIn: new Set(upTo.map((x) => x.dayIndex)).size,
            daysSoFar: day,
            tasksDone: upTo.length,
            tasksAvailable: [...o.tasksByDay.entries()].filter(([d]) => d <= day).reduce((n, [, ts]) => n + ts.length, 0),
            movingMinutes: null,
            stepDays: [],
          });
    const note = o.expertId && o.en.notes.includes(day) ? sampleExpertNote({ name: o.name, answers, summary, comparison: null }) : null;
    await tx.insert(clubCheckpoints).values({
      enrolmentId: o.id,
      day,
      answers,
      submittedAt: at,
      updatedAt: at,
      noteBody: note,
      noteAuthorId: note ? o.expertId : null,
      noteAt: note ? new Date(at.getTime() + 3 * HOUR_MS) : null,
      noteSample: !!note,
    });
  }
}

/** A sample Circle: approved sample members, private check-ins with cheers, and its chat with a few messages. */
async function seedCircle(
  tx: Tx,
  o: { slug: string; clubId: string; circle: DemoCircle; ids: Record<string, string>; names: Record<string, string>; now: number },
): Promise<void> {
  const c = o.circle;
  const circleId = demoId(`circle:${o.slug}`);
  const conversationId = demoId(`circle-chat:${o.slug}`);
  const organiserId = o.ids[c.organiser]!;
  const organiserName = o.names[c.organiser]!;
  const created = new Date(o.now - 10 * DAY_MS);
  const joinedAt = (i: number) => new Date(created.getTime() + (i + 1) * HOUR_MS);

  const lines: (typeof messages.$inferInsert)[] = [
    { conversationId, kind: 'system', body: systemLine.created(organiserName, c.name), createdAt: created },
    ...c.members.map((h, i) => ({ conversationId, kind: 'system' as const, body: systemLine.added(organiserName, [o.names[h]!]), createdAt: joinedAt(i) })),
    ...c.messages.map((m) => ({ conversationId, senderId: o.ids[m.who]!, kind: 'text' as const, body: m.body, createdAt: new Date(o.now - m.hoursAgo * HOUR_MS) })),
  ];
  const lastAt = new Date(Math.max(...lines.map((l) => (l.createdAt as Date).getTime())));
  await tx.insert(conversations).values({ id: conversationId, kind: 'circle', title: c.name, createdBy: organiserId, createdAt: created, lastMessageAt: lastAt });
  await tx.insert(conversationMembers).values([
    { conversationId, userId: organiserId, role: 'owner', status: 'active', joinedAt: created },
    ...c.members.map((h, i) => ({ conversationId, userId: o.ids[h]!, role: 'member' as const, status: 'active' as const, joinedAt: joinedAt(i) })),
  ]);
  await tx.insert(messages).values(lines);

  await tx.insert(circles).values({
    id: circleId,
    clubId: o.clubId,
    name: c.name,
    purpose: c.purpose,
    capacity: c.capacity,
    organiserId,
    conversationId,
    isDemo: true,
    createdAt: created,
  });
  await tx.insert(circleMembers).values([
    { circleId, userId: organiserId, role: 'organiser', status: 'approved', requestedAt: created, decidedAt: created },
    ...c.members.map((h, i) => ({
      circleId,
      userId: o.ids[h]!,
      role: 'member' as const,
      status: 'approved' as const,
      sample: true,
      requestedAt: new Date(joinedAt(i).getTime() - 30 * 60_000),
      decidedAt: joinedAt(i),
    })),
  ]);
  for (const [i, k] of c.checkins.entries()) {
    const checkinId = demoId(`circle-checkin:${o.slug}:${i}`);
    await tx.insert(circleCheckins).values({ id: checkinId, circleId, userId: o.ids[k.who]!, body: k.body, minutes: k.minutes ?? null, createdAt: new Date(o.now - k.hoursAgo * HOUR_MS) });
    const cheerers = k.cheers.filter((h) => h !== k.who);
    if (cheerers.length) await tx.insert(circleCheckinCheers).values(cheerers.map((h) => ({ checkinId, userId: o.ids[h]! })));
  }
}
