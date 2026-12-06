import {
  addDays,
  type CheckpointDetail,
  type ClubDetail,
  type ClubsDiscover,
  type ClubsHome,
  type EnrolmentToday,
  type ExpertHome,
  type ExpertMemberDetail,
  type ExpertMemberRow,
  type ExpertSession,
  type ProgramDetail,
  type Win,
} from '@fitcraft/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activities, checkins, clubCheckpoints, clubCohorts, clubs, clubSessions, enrolments, programTasks, sleepLogs, weightLogs } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { addFortyDayProgram, insertClub, member, sampleMember, todayIn, type Member } from '../../test-utils/clubs';

/**
 * Clubs over HTTP on the whole app with an in-memory PGlite database:
 * creating clubs, membership and premium enrolment, cohorts, checkpoints,
 * the expert's review (and Expert view, demo), live sessions, time zones and
 * the landing pages. Dates follow each member's own time zone.
 */

const TZ = 'Asia/Kolkata';
let t: TestApp;
let programId: string;

beforeAll(async () => {
  t = await createTestApp();
  programId = await addFortyDayProgram(t.db);
}, 90_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}
const code = (res: { status: number; body: unknown }) => (res.body as { error?: { code: string } } | null)?.error?.code ?? `status ${res.status}`;

const clubInput = (over: Record<string, unknown> = {}) => ({
  kind: 'community',
  name: `Walkers ${randomUUID().slice(0, 6)}`,
  goal: 'Walk before work, together',
  description: 'A free club for people who start the day on foot.',
  forWho: 'Anyone who likes a morning walk.',
  includes: ['Morning walk check-ins'],
  ...over,
});

const enrolBody = (over: Record<string, unknown> = {}) => ({ timeZone: TZ, consent: true, ...over });

/** Moves an enrolment's start so that today (the member's own day) is `day`. */
async function setDay(enrolmentId: string, day: number, tz = TZ) {
  await t.db
    .update(enrolments)
    .set({ startLocalDate: addDays(todayIn(tz), -(day - 1)) })
    .where(eq(enrolments.id, enrolmentId));
}

/** Check-ins written straight to the database: one task on each of these program days. */
async function checkInDays(enrolmentId: string, days: number[]) {
  const tasks = await t.db.select().from(programTasks).where(eq(programTasks.programId, programId));
  for (const d of days) {
    const task = tasks.find((x) => x.dayIndex === d && x.taskType === 'habit')!;
    await t.db.insert(checkins).values({ enrolmentId, taskId: task.id, dayIndex: d, idempotencyKey: `test:${enrolmentId}:${d}` });
  }
}

const notificationsOf = async (m: Member) =>
  (await m.call<{ items: { kind: string; actor: { id: string } | null; targetType: string | null; targetId: string | null }[] }>('GET', '/notifications')).body.items;

// ---------------------------------------------------------------- creating clubs

describe('creating clubs', () => {
  it('only FitCraft (admins) and verified experts create clubs; reserved words never become slugs', async () => {
    const plain = await member(t);
    const unverified = await member(t, { expert: 'unverified' });
    expect((await plain.call('POST', '/clubs', clubInput())).status).toBe(403);
    expect((await unverified.call('POST', '/clubs', clubInput())).status).toBe(403);
    expect(ok(await plain.call<ClubsHome>('GET', '/clubs/home')).canCreateClub).toBe(false);

    const admin = await member(t, { admin: true });
    const c = ok(await admin.call<ClubDetail>('POST', '/clubs', clubInput({ name: 'Home' })), 201);
    expect(c.slug).toBe('home-club');
    expect(c).toMatchObject({
      kind: 'community',
      access: 'free',
      organiser: { kind: 'fitcraft', title: 'FitCraft', verified: true },
      program: null,
      canManage: true,
      member: false,
      sample: false,
      nextCohort: null,
    });
    expect(ok(await admin.call<ClubDetail>('POST', '/clubs', clubInput({ name: 'Home' })), 201).slug).toBe('home-club-2');
    expect(ok(await admin.call<ClubsHome>('GET', '/clubs/home')).canCreateClub).toBe(true);
    expect(ok(await plain.call<ClubDetail>('GET', `/clubs/${c.slug}`)).canManage).toBe(false);
    expect(ok(await plain.call<ClubsDiscover>('GET', '/clubs/discover')).clubs.some((x) => x.slug === 'home-club')).toBe(true);
  });

  it('a verified expert leads an expert-led club on the 40-day program, with its first cohort', async () => {
    const expert = await member(t, { expert: 'verified', discipline: 'strength_coach', name: 'Aditi Rao' });
    const startsOn = addDays(todayIn(TZ), 14);
    const c = ok(await expert.call<ClubDetail>('POST', '/clubs', clubInput({ kind: 'expert', name: 'Lift Club', cohortStartsOn: startsOn })), 201);
    const month = new Date(`${startsOn}T00:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
    expect(c).toMatchObject({
      kind: 'expert',
      access: 'premium',
      organiser: { kind: 'expert', title: 'Strength coach', verified: true, user: { id: expert.id } },
      nextCohort: { label: `${month} cohort`, startsOn, startsInDays: 14, state: 'open', seatsLeft: null, enrolled: 0 },
      program: { durationDays: 40, premium: true, selfPaced: false },
      member: true,
      memberCount: 1,
      canManage: true,
    });
    expect(ok(await expert.call<ClubsHome>('GET', '/clubs/home')).expert).toMatchObject({ clubs: 1, notesDue: 0, demo: false });

    const program = ok(await expert.call<ProgramDetail>('GET', `/clubs/${c.slug}/program`));
    expect(program.expert?.user.id).toBe(expert.id);
    expect(program.cohorts.map((x) => x.startsOn)).toEqual([startsOn]);
    expect(program.phases[0]).toMatchObject({ from: 1, to: 10, title: 'Build the habit' });
    expect(program.checkpoints.map((x) => x.day)).toEqual([0, 10, 20, 40]);
    expect(program.premium.included.length).toBeGreaterThan(0);
    expect(program.myEnrolmentId).toBeNull();

    // 40-day clubs need their first cohort date, from today on.
    expect(code(await expert.call('POST', '/clubs', clubInput({ kind: 'transformation' })))).toBe('cohort_required');
    expect(code(await expert.call('POST', '/clubs', clubInput({ kind: 'transformation', cohortStartsOn: addDays(todayIn(TZ), -1) })))).toBe('invalid_cohort_date');
    const forty = ok(await expert.call<ClubDetail>('POST', '/clubs', clubInput({ kind: 'transformation', name: 'Forty Together', cohortStartsOn: addDays(todayIn(TZ), 3) })), 201);
    expect(forty).toMatchObject({ access: 'free_premium', tracks: ['Daily steps', 'Active minutes', 'How you feel'] });
  });
});

// ---------------------------------------------------------------- membership and enrolment

describe('membership and enrolment', () => {
  it('joining the discussion is a free membership; only members post in the club, anyone reads it', async () => {
    const admin = await member(t, { admin: true });
    const club = ok(await admin.call<ClubDetail>('POST', '/clubs', clubInput()), 201);
    const a = await member(t);
    const b = await member(t);
    const joined = ok(await a.call<ClubDetail>('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201);
    expect(joined).toMatchObject({ member: true, joined: true, enrolment: null, memberCount: 1 });
    expect(joined.howToJoin[0]).toBe('You are a member.');

    const post = (m: Member) => m.call<{ id: string }>('POST', '/posts', { type: 'club', body: 'Morning walk done', visibility: 'everyone', linkedType: 'club', linkedId: club.id });
    expect(code(await post(b))).toBe('invalid_link');
    const posted = ok(await post(a), 201);
    expect(ok(await b.call<{ items: { id: string }[] }>('GET', `/clubs/${club.slug}/posts`)).items.map((p) => p.id)).toContain(posted.id);
    expect(ok(await a.call<{ items: { id: string }[] }>('GET', '/feed?tab=clubs')).items.map((p) => p.id)).toContain(posted.id);
    expect(ok(await b.call<{ items: { id: string }[] }>('GET', '/feed?tab=clubs')).items).toEqual([]);

    expect((await a.call('DELETE', `/clubs/${club.slug}/membership`)).status).toBe(204);
    expect(ok(await a.call<ClubDetail>('GET', `/clubs/${club.slug}`))).toMatchObject({ member: false, joined: false, memberCount: 0 });
    expect(code(await post(a))).toBe('invalid_link');
  });

  it('a community club with a free program starts it on joining; the older routes keep working', async () => {
    const club = await insertClub(t.db, { kind: 'community', programId });
    const a = await member(t);
    const joined = ok(await a.call<ClubDetail & { myEnrolmentId: string | null; accessTier: string; durationDays: number | null }>('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201);
    expect(joined.enrolment).toMatchObject({ dayIndex: 1, durationDays: 40, premium: false, state: 'active', startsInDays: null });
    expect(joined.program).toMatchObject({ selfPaced: true, premium: false });
    // Older builds read these from the club page.
    expect(joined).toMatchObject({ myEnrolmentId: joined.enrolment!.id, accessTier: 'free', durationDays: 40 });
    const list = ok(await a.call<{ slug: string; myEnrolmentId: string | null }[]>('GET', '/clubs'));
    expect(list.find((c) => c.slug === club.slug)?.myEnrolmentId).toBe(joined.enrolment!.id);
    expect(code(await a.call('POST', `/clubs/${club.slug}/join`, { timeZone: TZ }))).toBe('already_joined');

    // The old join still starts the program, and makes you a member too.
    const b = await member(t);
    const today = ok(await b.call<EnrolmentToday>('POST', `/clubs/${club.slug}/join`, { timeZone: TZ }), 201);
    expect(today).toMatchObject({ dayIndex: 1, kind: 'community', premium: false, nextMilestone: 0, cohort: null, plan: 'keep', canJumpAhead: false, sample: false });
    expect(ok(await b.call<ClubDetail>('GET', `/clubs/${club.slug}`))).toMatchObject({ member: true, memberCount: 2 });
    expect(ok(await b.call<{ milestones: unknown[] }>('GET', `/enrolments/${today.enrolmentId}/milestones`)).milestones).toHaveLength(4);
    expect(ok(await b.call<{ entries: unknown[] }>('GET', `/clubs/${club.slug}/board`)).entries).toHaveLength(2);

    // Leaving the club ends the free program as well.
    expect((await a.call('DELETE', `/clubs/${club.slug}/membership`)).status).toBe(204);
    expect(ok(await a.call<EnrolmentToday>('GET', `/enrolments/${joined.enrolment!.id}/today`)).state).toBe('left');
  });

  it('premium (a demo switch, no payment) unlocks expert-led enrolment; switching it off keeps the enrolment', async () => {
    const expert = await member(t, { expert: 'verified' });
    const club = ok(await expert.call<ClubDetail>('POST', '/clubs', clubInput({ kind: 'expert', name: 'Self-paced strength' })), 201);
    const a = await member(t);
    expect(ok(await a.call<{ premium: unknown; demo: unknown }>('GET', '/me'))).toMatchObject({ premium: { active: false, since: null, demo: true }, demo: { expertView: false } });
    expect(code(await a.call('POST', `/clubs/${club.slug}/enrol`, enrolBody()))).toBe('premium_required');
    // The older join never opens a premium program.
    expect(code(await a.call('POST', `/clubs/${club.slug}/join`, { timeZone: TZ }))).toBe('paid_unavailable');
    // Consent (the expert sees check-ins and checkpoints) is required.
    expect((await a.call('POST', `/clubs/${club.slug}/enrol`, { timeZone: TZ })).status).toBe(400);

    const on = ok(await a.call<{ active: boolean; since: string | null; demo: boolean }>('PUT', '/me/premium', { active: true }));
    expect(on).toMatchObject({ active: true, demo: true });
    expect(on.since).toEqual(expect.any(String));
    expect(ok(await a.call<{ premium: unknown }>('GET', '/me')).premium).toEqual(on);
    const e = ok(await a.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, enrolBody()), 201);
    expect(e).toMatchObject({ kind: 'expert', premium: true, dayIndex: 1, cohort: null, startsInDays: null, nextMilestone: 0, canJumpAhead: false, sample: false });
    expect(e.checkpoints.map((c) => c.state)).toEqual(['open', 'upcoming', 'upcoming', 'upcoming']);
    expect(code(await a.call('POST', `/clubs/${club.slug}/enrol`, enrolBody()))).toBe('already_enrolled');
    expect(ok(await a.call<ClubDetail>('GET', `/clubs/${club.slug}`))).toMatchObject({ member: true, joined: true, enrolment: { id: e.enrolmentId, premium: true } });

    expect(ok(await a.call('PUT', '/me/premium', { active: false }))).toEqual({ active: false, since: null, demo: true });
    expect(ok(await a.call<EnrolmentToday>('GET', `/enrolments/${e.enrolmentId}/today`))).toMatchObject({ state: 'active', premium: true });
  });

  it('cohorts: day 0 before the start (no check-ins yet, Day 0 open), full and closed cohorts', async () => {
    const expert = await member(t, { expert: 'verified' });
    const club = ok(await expert.call<ClubDetail>('POST', '/clubs', clubInput({ kind: 'transformation', name: 'Forty Cohorts', cohortStartsOn: addDays(todayIn(TZ), 5) })), 201);
    await t.db.update(clubCohorts).set({ capacity: 1 }).where(eq(clubCohorts.id, club.nextCohort!.id));
    const a = await member(t, { premium: true });
    const e = ok(await a.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, enrolBody()), 201);
    expect(e).toMatchObject({
      dayIndex: 0,
      startsInDays: 5,
      tasks: [],
      totalTaskCountToDate: 0,
      nextMilestone: 0,
      kind: 'transformation',
      cohort: { id: club.nextCohort!.id, startsOn: addDays(todayIn(TZ), 5) },
    });
    expect(e.checkpoints[0]).toMatchObject({ day: 0, state: 'open', opensOn: todayIn(TZ) });
    const [task] = await t.db
      .select()
      .from(programTasks)
      .where(and(eq(programTasks.programId, programId), eq(programTasks.dayIndex, 1)));
    expect(code(await a.call('POST', `/enrolments/${e.enrolmentId}/checkins`, { taskId: task!.id, idempotencyKey: randomUUID() }))).toBe('cohort_not_started');
    expect(ok(await a.call<CheckpointDetail>('PUT', `/enrolments/${e.enrolmentId}/checkpoints/0`, { day: 0, activeMinutes: 20, steps: 5000, energy: 3 }))).toMatchObject({ state: 'done', canEdit: true });
    expect(ok(await a.call<ClubsHome>('GET', '/clubs/home')).clubs.find((r) => r.club.slug === club.slug)?.status).toBe('Cohort starts in 5 days');

    const b = await member(t, { premium: true });
    expect(code(await b.call('POST', `/clubs/${club.slug}/enrol`, enrolBody()))).toBe('cohort_full');
    // A cohort takes enrolments until 3 days after it starts.
    const [closed] = await t.db.insert(clubCohorts).values({ clubId: club.id, label: 'Old cohort', startsOn: addDays(todayIn(TZ), -4) }).returning();
    expect(code(await b.call('POST', `/clubs/${club.slug}/enrol`, enrolBody({ cohortId: closed!.id })))).toBe('cohort_closed');
    const [late] = await t.db.insert(clubCohorts).values({ clubId: club.id, label: 'Late cohort', startsOn: addDays(todayIn(TZ), -2) }).returning();
    expect(ok(await b.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, enrolBody({ cohortId: late!.id })), 201)).toMatchObject({ dayIndex: 3, startsInDays: null });
  });

  it('expert-led clubs: a full cohort is full; with no cohort to join, the program starts today', async () => {
    const expert = await member(t, { expert: 'verified' });
    const club = ok(await expert.call<ClubDetail>('POST', '/clubs', clubInput({ kind: 'expert', name: 'Expert Cohorts', cohortStartsOn: addDays(todayIn(TZ), 2) })), 201);
    await t.db.update(clubCohorts).set({ capacity: 1 }).where(eq(clubCohorts.id, club.nextCohort!.id));
    const a = await member(t, { premium: true });
    expect(ok(await a.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, enrolBody()), 201)).toMatchObject({ dayIndex: 0, startsInDays: 2 });
    const b = await member(t, { premium: true });
    expect(code(await b.call('POST', `/clubs/${club.slug}/enrol`, enrolBody()))).toBe('cohort_full');
    // Once the cohort has closed, the expert-led program is self-paced again.
    await t.db
      .update(clubCohorts)
      .set({ startsOn: addDays(todayIn(TZ), -10) })
      .where(eq(clubCohorts.id, club.nextCohort!.id));
    expect(ok(await b.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, enrolBody()), 201)).toMatchObject({ dayIndex: 1, cohort: null, premium: true });
  });
});

// ---------------------------------------------------------------- checkpoints

describe('checkpoints', () => {
  it('open windows, saving again, a prefill from the member own records, and closed windows', async () => {
    const club = await insertClub(t.db, { kind: 'community', programId });
    const a = await member(t);
    const id = ok(await a.call<ClubDetail>('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201).enrolment!.id;
    const yesterday = addDays(todayIn(TZ), -1);
    await t.db.insert(activities).values({
      ownerId: a.id,
      idempotencyKey: randomUUID(),
      sport: 'walk',
      source: 'recorded',
      title: 'Walk',
      startedAt: new Date(`${yesterday}T01:00:00Z`),
      timeZone: TZ,
      localDate: yesterday,
      elapsedSeconds: 2900,
      movingSeconds: 2800,
      distanceM: 3000,
    });
    await t.db.insert(sleepLogs).values({ ownerId: a.id, localDate: yesterday, minutes: 450 });
    await t.db.insert(weightLogs).values({ ownerId: a.id, localDate: yesterday, weightKg: 80.2 });

    const d0 = ok(await a.call<CheckpointDetail>('GET', `/enrolments/${id}/checkpoints/0`));
    expect(d0).toMatchObject({ day: 0, title: 'Set a baseline', state: 'open', canEdit: true, answers: null, summary: null, expertNote: null, reviewer: null });
    // The last 14 days of the member's own records: 2,800 s of moving time is about 3 minutes a day.
    expect(d0.suggested).toEqual({ activeMinutes: 3, steps: null, energy: null, sleepHours: 7.5, weightKg: 80.2 });

    expect(ok(await a.call<CheckpointDetail>('GET', `/enrolments/${id}/checkpoints/10`))).toMatchObject({ state: 'upcoming', canEdit: false, summary: null });
    expect(code(await a.call('PUT', `/enrolments/${id}/checkpoints/10`, { day: 10, energy: 3 }))).toBe('checkpoint_not_open');
    expect(code(await a.call('PUT', `/enrolments/${id}/checkpoints/0`, { day: 10, energy: 3 }))).toBe('day_mismatch');
    expect((await a.call('GET', `/enrolments/${id}/checkpoints/5`)).status).toBe(400);
    expect((await (await member(t)).call('GET', `/enrolments/${id}/checkpoints/0`)).status).toBe(404);

    const saved = ok(await a.call<CheckpointDetail>('PUT', `/enrolments/${id}/checkpoints/0`, { day: 0, activeMinutes: 20, steps: 5000, energy: 3, weightKg: 81, shareWeight: false }));
    expect(saved).toMatchObject({ state: 'done', canEdit: true, answers: { day: 0, energy: 3, weightKg: 81 } });
    const again = ok(await a.call<CheckpointDetail>('PUT', `/enrolments/${id}/checkpoints/0`, { day: 0, activeMinutes: 20, steps: 5000, energy: 4, weightKg: 81 }));
    expect(again.answers).toMatchObject({ energy: 4 });
    expect(ok(await a.call<EnrolmentToday>('GET', `/enrolments/${id}/today`))).toMatchObject({ nextMilestone: 10 });

    // Day 11: Day 0 has closed (still done); Day 10 is open, with what the records show so far.
    await setDay(id, 11);
    await checkInDays(id, [1, 2, 3, 4, 5, 6, 7, 8]);
    expect(ok(await a.call<CheckpointDetail>('GET', `/enrolments/${id}/checkpoints/0`))).toMatchObject({ state: 'done', canEdit: false });
    expect(code(await a.call('PUT', `/enrolments/${id}/checkpoints/0`, { day: 0, activeMinutes: 20, steps: 5000, energy: 5 }))).toBe('checkpoint_closed');
    const d10 = ok(await a.call<CheckpointDetail>('GET', `/enrolments/${id}/checkpoints/10`));
    expect(d10).toMatchObject({ state: 'open', canEdit: true, suggested: null });
    expect(d10.summary).toEqual({
      daysCheckedIn: 8,
      daysSoFar: 11,
      tasksDone: 8,
      tasksAvailable: 22,
      activeMinutesPerDay: 4,
      stepsPerDay: null,
      headline: 'Checked in 8 of 11 days',
    });
  });

  it('Day 20 sets the plan, and task minutes after day 20 follow it', async () => {
    const club = await insertClub(t.db, { kind: 'community', programId });
    const a = await member(t);
    const id = ok(await a.call<ClubDetail>('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201).enrolment!.id;
    await setDay(id, 20);
    await checkInDays(id, [1, 2, 3, 4, 5, 6, 7, 8]);
    // Day 10 was never answered: missed. Later checkpoints still work.
    expect(ok(await a.call<CheckpointDetail>('GET', `/enrolments/${id}/checkpoints/10`))).toMatchObject({ state: 'missed', canEdit: false });
    const d20 = ok(await a.call<CheckpointDetail>('GET', `/enrolments/${id}/checkpoints/20`));
    expect(d20.suggestion).toEqual({ plan: 'lighter', reason: 'You checked in on 8 of 20 days so far. A lighter plan for the second half makes it easier to keep going.' });
    ok(await a.call('PUT', `/enrolments/${id}/checkpoints/20`, { day: 20, plan: 'harder' }));
    await setDay(id, 22);
    const today = ok(await a.call<EnrolmentToday>('GET', `/enrolments/${id}/today`));
    expect(today.plan).toBe('harder');
    // Day 22's movement task is 20 minutes in the program; harder makes it 25. Habits have no minutes.
    expect(today.tasks.map((x) => [x.title, x.targetMinutes])).toEqual([
      ['Habit day 22', null],
      ['Move day 22', 25],
    ]);
    expect(today.missedTasks.find((x) => x.title === 'Move day 21')?.targetMinutes).toBe(25);
    // Day 20 itself keeps its program minutes (15).
    expect(today.missedTasks.find((x) => x.title === 'Move day 20')?.targetMinutes).toBe(15);
  });

  it('Day 40 compares with Day 0 and adds a finisher badge to My Wins, once', async () => {
    const club = await insertClub(t.db, { kind: 'community', programId, name: 'Steady Steps' });
    const a = await member(t);
    const viewer = await member(t);
    const id = ok(await a.call<ClubDetail>('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201).enrolment!.id;
    ok(await a.call('PUT', `/enrolments/${id}/checkpoints/0`, { day: 0, activeMinutes: 20, steps: 5000, energy: 3, sleepHours: 6.5, weightKg: 82 }));
    await setDay(id, 40);
    await checkInDays(
      id,
      Array.from({ length: 32 }, (_, i) => i + 1),
    );
    const d40 = ok(await a.call<CheckpointDetail>('PUT', `/enrolments/${id}/checkpoints/40`, { day: 40, activeMinutes: 35, steps: 7500, energy: 4, sleepHours: 7, weightKg: 79 }));
    expect(d40.comparison?.map((r) => [r.key, r.day0, r.day40])).toEqual([
      ['activeMinutes', 20, 35],
      ['steps', 5000, 7500],
      ['energy', 3, 4],
      ['sleepHours', 6.5, 7],
      ['weightKg', 82, 79],
    ]);
    expect(d40.summary).toMatchObject({ daysCheckedIn: 32, daysSoFar: 40 });
    ok(await a.call('PUT', `/enrolments/${id}/checkpoints/40`, { day: 40, activeMinutes: 36, steps: 7500, energy: 4 }));

    const wins = ok(await a.call<Win[]>('GET', '/me/wins')).filter((w) => w.kind === 'club');
    expect(wins).toEqual([expect.objectContaining({ kind: 'club', title: 'Steady Steps Finisher', result: 'Checked in 32 of 40 days', refId: id, bodyData: false, marathon: null })]);
    expect(ok(await viewer.call<Win[]>('GET', `/users/${a.handle}/wins`)).map((w) => w.title)).toContain('Steady Steps Finisher');
    // The badge is shared like any other win.
    const shared = ok(await a.call<{ linked: { type: string; title: string } | null }>('POST', `/me/wins/${wins[0]!.id}/share`, { caption: 'Forty days done' }), 201);
    expect(shared.linked).toMatchObject({ type: 'win', title: 'Steady Steps Finisher' });
  });
});

// ---------------------------------------------------------------- the expert's review

describe("the expert's review", () => {
  it('the expert sees weight only when the member shares it, and a note reaches the member', async () => {
    const expert = await member(t, { expert: 'verified', name: 'Aditi Rao' });
    const club = ok(await expert.call<ClubDetail>('POST', '/clubs', clubInput({ kind: 'expert', name: 'Reviewed strength' })), 201);
    const a = await member(t, { premium: true });
    const free = await member(t);
    const e = ok(await a.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, enrolBody()), 201);
    ok(await free.call('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201);
    ok(await a.call('PUT', `/enrolments/${e.enrolmentId}/checkpoints/0`, { day: 0, activeMinutes: 20, steps: 5000, energy: 3, weightKg: 82, shareWeight: false }));

    const home = ok(await expert.call<ExpertHome>('GET', '/expert/home'));
    expect(home.demo).toBe(false);
    expect(home.clubs.find((c) => c.club.slug === club.slug)).toMatchObject({ enrolled: 1, notesDue: 1, nextSession: null });
    // Premium enrolments only: a free member of the discussion is not under review.
    const rows = ok(await expert.call<ExpertMemberRow[]>('GET', `/expert/clubs/${club.slug}/members`));
    expect(rows.map((r) => [r.user.id, r.noteDue, r.sample, r.dayIndex])).toEqual([[a.id, 0, false, 1]]);

    const hidden = ok(await expert.call<ExpertMemberDetail>('GET', `/expert/enrolments/${e.enrolmentId}`));
    expect(hidden).toMatchObject({ user: { id: a.id }, club: { slug: club.slug }, dayIndex: 1, plan: 'keep' });
    expect(hidden.checkpoints[0]).toMatchObject({ state: 'done', answers: { energy: 3, weightKg: null }, suggested: null });
    ok(await a.call('PUT', `/enrolments/${e.enrolmentId}/checkpoints/0`, { day: 0, activeMinutes: 20, steps: 5000, energy: 3, weightKg: 82, shareWeight: true }));
    expect(ok(await expert.call<ExpertMemberDetail>('GET', `/expert/enrolments/${e.enrolmentId}`)).checkpoints[0]!.answers).toMatchObject({ weightKg: 82, shareWeight: true });

    expect(code(await expert.call('PUT', `/expert/enrolments/${e.enrolmentId}/checkpoints/10/note`, { body: 'Good start, keep going.' }))).toBe('checkpoint_not_submitted');
    const noted = ok(await expert.call<CheckpointDetail>('PUT', `/expert/enrolments/${e.enrolmentId}/checkpoints/0/note`, { body: 'Great baseline. Keep the first week easy.' }));
    expect(noted.expertNote).toMatchObject({ body: 'Great baseline. Keep the first week easy.', sample: false, author: { id: expert.id } });
    expect(ok(await a.call<CheckpointDetail>('GET', `/enrolments/${e.enrolmentId}/checkpoints/0`))).toMatchObject({ expertNote: { sample: false }, reviewer: { id: expert.id } });
    expect((await notificationsOf(a)).find((n) => n.kind === 'club_note')).toMatchObject({ actor: { id: expert.id }, targetType: 'enrolment', targetId: e.enrolmentId });
    expect(ok(await expert.call<ExpertHome>('GET', '/expert/home')).clubs.find((c) => c.club.slug === club.slug)?.notesDue).toBe(0);
    // Nobody else gets in.
    expect(code(await a.call('GET', `/expert/enrolments/${e.enrolmentId}`))).toBe('expert_only');
    expect(code(await a.call('GET', '/expert/home'))).toBe('expert_only');
    expect(code(await free.call('GET', `/expert/clubs/${club.slug}/members`))).toBe('expert_only');
  });

  it('Expert view (demo) opens sample clubs with sample members only, never a real member', async () => {
    const coach = await sampleMember(t.db, 'Sara Thomas', { expert: 'fitness_coach' });
    const club = await insertClub(t.db, { kind: 'transformation', programId, organiserId: coach, sample: true, cohorts: [{ startsIn: -3 }] });
    const sample = await sampleMember(t.db, 'Sample Sam');
    const [se] = await t.db
      .insert(enrolments)
      .values({ userId: sample, clubId: club.id, programId, programVersion: 1, startLocalDate: addDays(todayIn(TZ), -3), timeZone: TZ, cohortId: club.cohortIds[0], premium: true })
      .returning();
    await t.db.insert(clubCheckpoints).values({ enrolmentId: se!.id, day: 0, answers: { day: 0, activeMinutes: 10, steps: 3000, energy: 2, weightKg: 70, shareWeight: false } });
    const real = await member(t, { premium: true });
    const re = ok(await real.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, enrolBody()), 201);
    expect(re).toMatchObject({ sample: true, canJumpAhead: true, dayIndex: 4 });

    const v = await member(t);
    expect(code(await v.call('GET', '/expert/home'))).toBe('expert_only');
    expect(ok(await v.call('PUT', '/me/demo', { expertView: true }))).toEqual({ expertView: true });
    expect(ok(await v.call<{ demo: unknown }>('GET', '/me')).demo).toEqual({ expertView: true });
    const home = ok(await v.call<ExpertHome>('GET', '/expert/home'));
    expect(home.demo).toBe(true);
    expect(home.clubs.find((c) => c.club.slug === club.slug)).toMatchObject({ enrolled: 1, notesDue: 1 });
    const rows = ok(await v.call<ExpertMemberRow[]>('GET', `/expert/clubs/${club.slug}/members`));
    expect(rows.map((r) => [r.user.id, r.sample])).toEqual([[sample, true]]);
    // Never a real member's data.
    expect((await v.call('GET', `/expert/enrolments/${re.enrolmentId}`)).status).toBe(404);
    expect((await v.call('PUT', `/expert/enrolments/${re.enrolmentId}/checkpoints/0/note`, { body: 'Looking good so far.' })).status).toBe(404);
    const noted = ok(await v.call<CheckpointDetail>('PUT', `/expert/enrolments/${se!.id}/checkpoints/0/note`, { body: 'Nice baseline, take it easy this week.' }));
    expect(noted.expertNote).toMatchObject({ sample: true, author: { id: coach } });
    expect(noted.answers).toMatchObject({ weightKg: null });
    expect(ok(await v.call<ClubsHome>('GET', '/clubs/home')).expert).toMatchObject({ demo: true });
    expect((await notificationsOf(v)).some((n) => n.kind === 'club_note')).toBe(false);

    // Expert view can schedule sessions for sample clubs, never for real ones.
    const startsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const session = { topic: 'Demo session', startsAt, durationMin: 30, access: 'everyone', meetingUrl: 'https://meet.jit.si/FitCraftDemo-Test' };
    expect(ok(await v.call<ExpertSession>('POST', `/clubs/${club.slug}/sessions`, session), 201)).toMatchObject({ sample: true, expert: { id: coach }, expertTitle: 'Fitness coach' });
    const realClub = await insertClub(t.db, { kind: 'expert', programId });
    expect((await v.call('POST', `/clubs/${realClub.slug}/sessions`, session)).status).toBe(403);
    ok(await v.call('PUT', '/me/demo', { expertView: false }));
    expect(code(await v.call('GET', '/expert/home'))).toBe('expert_only');
  });
});

// ---------------------------------------------------------------- live sessions

describe('expert sessions', () => {
  it('eligibility by access, the meeting link only while open or live, reminders and cancelling', async () => {
    const expert = await member(t, { expert: 'verified', discipline: 'yoga_teacher' });
    const club = ok(await expert.call<ClubDetail>('POST', '/clubs', clubInput({ kind: 'expert', name: 'Session club' })), 201);
    const url = 'https://meet.jit.si/FitCraftDemo-Flow';
    const create = (over: Record<string, unknown>) =>
      expert.call<ExpertSession>('POST', `/clubs/${club.slug}/sessions`, {
        topic: 'Morning flow',
        durationMin: 45,
        access: 'everyone',
        meetingUrl: url,
        startsAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        ...over,
      });
    expect(code(await create({ startsAt: new Date(Date.now() - 60_000).toISOString() }))).toBe('starts_in_past');
    expect(code(await create({ startsAt: new Date(Date.now() + 91 * 86_400_000).toISOString() }))).toBe('too_far_ahead');
    expect((await create({ meetingUrl: 'http://meet.jit.si/plain' })).status).toBe(400);
    const outsider = await member(t);
    const asOutsider = { topic: 'Morning flow', durationMin: 45, access: 'everyone', meetingUrl: url, startsAt: new Date(Date.now() + 3_600_000).toISOString() };
    expect((await outsider.call('POST', `/clubs/${club.slug}/sessions`, asOutsider)).status).toBe(403);

    const everyone = ok(await create({ access: 'everyone' }), 201);
    const members = ok(await create({ access: 'members' }), 201);
    const premium = ok(await create({ access: 'premium' }), 201);
    const later = ok(await create({ access: 'premium', startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString() }), 201);
    expect(everyone).toMatchObject({ expertTitle: 'Yoga teacher', accessLine: 'Open to everyone', state: 'open', eligible: true, joinUrl: url, club: { slug: club.slug }, reminded: false, sample: false });
    // The session's expert is always eligible.
    expect(premium).toMatchObject({ eligible: true, joinUrl: url });

    const get = async (m: Member, id: string) => ok(await m.call<ExpertSession>('GET', `/club-sessions/${id}`));
    expect(await get(outsider, everyone.id)).toMatchObject({ eligible: true, joinUrl: url });
    expect(await get(outsider, members.id)).toMatchObject({ eligible: false, ineligibleReason: 'Join the club to take part', joinUrl: null, accessLine: 'Club members' });
    expect(await get(outsider, premium.id)).toMatchObject({ eligible: false, ineligibleReason: 'Premium members only', joinUrl: null, accessLine: 'Premium members' });
    ok(await outsider.call('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201);
    expect(await get(outsider, members.id)).toMatchObject({ eligible: true, ineligibleReason: null, joinUrl: url });
    ok(await outsider.call('PUT', '/me/premium', { active: true }));
    expect(await get(outsider, premium.id)).toMatchObject({ eligible: true, state: 'open', joinUrl: url });
    // More than 10 minutes away: no link yet, even for eligible members.
    expect(await get(outsider, later.id)).toMatchObject({ eligible: true, state: 'upcoming', joinUrl: null });
    await t.db
      .update(clubSessions)
      .set({ startsAt: new Date(Date.now() - 5 * 60_000) })
      .where(eq(clubSessions.id, everyone.id));
    expect(await get(outsider, everyone.id)).toMatchObject({ state: 'live', joinUrl: url });

    expect(ok(await outsider.call<ExpertSession>('PUT', `/club-sessions/${later.id}/reminder`, { on: true })).reminded).toBe(true);
    expect((await get(outsider, later.id)).reminded).toBe(true);
    expect(ok(await outsider.call<ExpertSession>('PUT', `/club-sessions/${later.id}/reminder`, { on: false })).reminded).toBe(false);

    // The club page lists coming sessions (up to 3); Clubs home suggests the ones you can join.
    expect(ok(await outsider.call<ClubDetail>('GET', `/clubs/${club.slug}`)).sessions.map((s) => s.id)).toEqual([everyone.id, members.id, premium.id]);
    expect(ok(await outsider.call<ClubsHome>('GET', '/clubs/home')).sessions.map((s) => s.id)).toEqual([everyone.id, members.id]);
    expect(ok(await outsider.call<ClubsDiscover>('GET', '/clubs/discover')).sessions.length).toBeGreaterThan(0);

    expect((await outsider.call('DELETE', `/club-sessions/${later.id}`)).status).toBe(403);
    expect((await expert.call('DELETE', `/club-sessions/${later.id}`)).status).toBe(204);
    expect(await get(outsider, later.id)).toMatchObject({ state: 'cancelled', joinUrl: null });
    expect(code(await outsider.call('PUT', `/club-sessions/${later.id}/reminder`, { on: true }))).toBe('session_over');
  });
});

// ---------------------------------------------------------------- time zones

describe('time zones', () => {
  it("a cohort's start date is day 1 in each member's own time zone", async () => {
    // Kiritimati (UTC+14) is always exactly one calendar day ahead of Honolulu (UTC−10).
    const expert = await member(t, { expert: 'verified' });
    const startsOn = todayIn('Pacific/Kiritimati');
    const club = ok(await expert.call<ClubDetail>('POST', '/clubs', clubInput({ kind: 'transformation', name: 'Pacific Forty', cohortStartsOn: startsOn })), 201);
    const honolulu = await member(t, { timeZone: 'Pacific/Honolulu', premium: true });
    const kiritimati = await member(t, { timeZone: 'Pacific/Kiritimati', premium: true });
    const h = ok(await honolulu.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, enrolBody({ timeZone: 'Pacific/Honolulu' })), 201);
    const k = ok(await kiritimati.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, enrolBody({ timeZone: 'Pacific/Kiritimati' })), 201);
    expect(h).toMatchObject({ startLocalDate: startsOn, todayLocalDate: addDays(startsOn, -1), dayIndex: 0, startsInDays: 1, tasks: [] });
    expect(k).toMatchObject({ startLocalDate: startsOn, todayLocalDate: startsOn, dayIndex: 1, startsInDays: null });
    expect(h.checkpoints.map((c) => c.opensOn)).toEqual([addDays(startsOn, -1), addDays(startsOn, 9), addDays(startsOn, 19), addDays(startsOn, 39)]);

    const task = k.tasks[0]!;
    expect(code(await honolulu.call('POST', `/enrolments/${h.enrolmentId}/checkins`, { taskId: task.id, idempotencyKey: randomUUID() }))).toBe('cohort_not_started');
    expect(ok(await kiritimati.call<EnrolmentToday>('POST', `/enrolments/${k.enrolmentId}/checkins`, { taskId: task.id, idempotencyKey: randomUUID() })).completedTaskCount).toBe(1);
    // Each viewer sees the cohort from their own day.
    expect(ok(await honolulu.call<ClubDetail>('GET', `/clubs/${club.slug}`)).nextCohort).toMatchObject({ startsInDays: 1, state: 'open' });
    expect(ok(await kiritimati.call<ClubDetail>('GET', `/clubs/${club.slug}`)).nextCohort).toMatchObject({ startsInDays: 0, state: 'started' });
  });
});

// ---------------------------------------------------------------- landing

describe('Clubs home and Discover', () => {
  it('new members land on Discover; returning members on My Clubs, with the program that needs them next', async () => {
    const a = await member(t);
    expect(ok(await a.call<ClubsHome>('GET', '/clubs/home'))).toMatchObject({
      landing: 'discover',
      focus: null,
      clubs: [],
      circles: [],
      sessions: [],
      requestsToReview: 0,
      premium: { active: false, since: null, demo: true },
      canCreateClub: false,
      expert: null,
    });
    const club = await insertClub(t.db, { kind: 'community', programId, name: 'Home Steps' });
    const id = ok(await a.call<ClubDetail>('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201).enrolment!.id;
    let home = ok(await a.call<ClubsHome>('GET', '/clubs/home'));
    expect(home.landing).toBe('mine');
    expect(home.clubs).toEqual([expect.objectContaining({ enrolmentId: id, status: 'Day 1 of 40 · Day 0 checkpoint open' })]);
    expect(home.focus).toMatchObject({ enrolmentId: id, dayIndex: 1, tasksLeftToday: 2, checkpoint: { day: 0, state: 'open', inDays: 0 }, continueTo: { kind: 'checkpoint', day: 0 } });

    ok(await a.call('PUT', `/enrolments/${id}/checkpoints/0`, { day: 0, activeMinutes: 10, steps: null, energy: 3 }));
    home = ok(await a.call<ClubsHome>('GET', '/clubs/home'));
    expect(home.focus).toMatchObject({ continueTo: { kind: 'today' }, checkpoint: { day: 10, state: 'upcoming', inDays: 9 }, nextTask: { title: 'Habit day 1', targetMinutes: null } });
    expect(home.clubs[0]!.status).toBe('Day 1 of 40 · next check-in today');

    // A club you only joined the discussion of reads "Member since …".
    const walkers = await insertClub(t.db, { kind: 'community' });
    ok(await a.call('POST', `/clubs/${walkers.slug}/membership`, { timeZone: TZ }), 201);
    expect(ok(await a.call<ClubsHome>('GET', '/clubs/home')).clubs.find((r) => r.club.slug === walkers.slug)?.status).toMatch(/^Member since \d{1,2} [A-Z][a-z]{2}$/);
  });

  it('Discover features the 40-day club with the soonest open cohort; your clubs come after the rest, previews last', async () => {
    const a = await member(t);
    const mine = await insertClub(t.db, { kind: 'community', name: 'Joined Club' });
    ok(await a.call('POST', `/clubs/${mine.slug}/membership`, { timeZone: TZ }), 201);
    const preview = await insertClub(t.db, { kind: 'expert', name: 'Preview Club' });
    await t.db.update(clubs).set({ isPreview: true }).where(eq(clubs.id, preview.id));

    const d = ok(await a.call<ClubsDiscover>('GET', '/clubs/discover'));
    const forty = [d.featured!, ...d.clubs].filter((c) => c.kind === 'transformation' && !c.isPreview && c.nextCohort);
    expect(d.featured?.kind).toBe('transformation');
    expect(d.featured!.nextCohort!.startsOn).toBe(forty.map((c) => c.nextCohort!.startsOn).sort()[0]);
    expect(d.clubs.some((c) => c.id === d.featured!.id)).toBe(false);
    const groups = d.clubs.map((c) => (c.isPreview ? 2 : c.joined ? 1 : 0));
    expect(groups).toEqual([...groups].sort((x, y) => x - y));
    expect(d.clubs.at(-1)!.isPreview).toBe(true);
    expect(d.clubs.find((c) => c.slug === mine.slug)).toMatchObject({ joined: true });
  });
});
