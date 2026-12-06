import { addDays, localDateOf, type Marathon, type MyChallenge, type MyChallengeDetail, type StartChallengeInput, type Win } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client';
import { activities, challengeRuns, exerciseSets, follows, healthProfiles, users, web3MarathonEntries, web3Marathons } from '../../db/schema';
import { caller, createTestApp, type Caller, type TestApp } from '../../test-utils/app';
import { day } from '../intelligence/format';
import * as E from '../vault/economy';

/**
 * Challenges over HTTP: personalised challenges, My Wins, sharing, the feed
 * link, the hub and marathons, on the whole app with an in-memory PGlite
 * database. Dates follow each member's own time zone.
 */

const TZ = 'Asia/Kolkata';
const todayIn = (tz = TZ) => localDateOf(new Date(), tz);

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
}, 90_000);
afterAll(async () => t?.close());

async function member(o: { birthYear?: number; timeZone?: string } = {}): Promise<Caller & { handle: string }> {
  const m = await caller(t.app);
  const me = await m.call('GET', '/me');
  if (o.timeZone) await t.db.update(users).set({ timeZone: o.timeZone }).where(eq(users.id, m.id));
  if (o.birthYear) await t.db.insert(healthProfiles).values({ userId: m.id, birthYear: o.birthYear });
  return Object.assign(m, { handle: me.body.handle as string });
}

async function addActivity(db: Database, ownerId: string, localDate: string, over: Partial<typeof activities.$inferInsert> = {}) {
  const [row] = await db
    .insert(activities)
    .values({
      ownerId,
      idempotencyKey: randomUUID(),
      sport: 'walk',
      source: 'recorded',
      title: 'Walk',
      startedAt: new Date(`${localDate}T01:00:00Z`),
      timeZone: TZ,
      localDate,
      elapsedSeconds: 1900,
      movingSeconds: 1800,
      distanceM: 2400,
      trustLevel: 'gps',
      ...over,
    })
    .returning();
  return row!;
}

const pushups = (over: Partial<StartChallengeInput> = {}) => ({
  goal: 'pushups',
  title: '25 Push-Ups',
  rule: 'best_set',
  unit: 'reps',
  target: 25,
  start: 8,
  weeks: 8,
  startDate: todayIn(),
  days: [1, 3, 5],
  ...over,
});

const weightLoss = (over: Partial<StartChallengeInput> = {}) => ({
  goal: 'weight_loss',
  title: 'Lose 5 kg',
  rule: 'reach_down',
  unit: 'kg',
  target: 5,
  targetIsChange: true,
  start: 83.7,
  weeks: 10,
  startDate: todayIn(),
  days: [1],
  ...over,
});

const dailySteps = (over: Partial<StartChallengeInput> = {}) => ({
  goal: 'daily_walk',
  title: 'Daily steps',
  rule: 'daily_target',
  unit: 'steps',
  target: 8000,
  weeks: 2,
  startDate: todayIn(),
  days: [1, 2, 3, 4, 5, 6, 7],
  ...over,
});

async function start(m: Caller, body: object): Promise<MyChallenge> {
  const res = await m.call<MyChallenge>('POST', '/challenges/personal', body);
  expect(res.status, res.raw).toBe(201);
  return res.body;
}

const notificationsOf = async (m: Caller) => (await m.call<{ items: { kind: string; actor: { id: string } | null; targetType: string | null; targetId: string | null }[] }>('GET', '/notifications')).body.items;

// ---------------------------------------------------------------- personalised challenges

describe('starting and reading a challenge', () => {
  it('starts from a template with the exact win condition; only its owner can see or change it', async () => {
    const a = await member();
    const b = await member();
    const run = await start(a, pushups());
    expect(run).toMatchObject({ start: 8, goalValue: 25, state: 'active', startedFrom: 'template', logLabel: 'Log a set', progress: { rule: 'best_set', start: 8, best: null, target: 25, share: 0 } });
    expect(run.endDate).toBe(addDays(run.startDate, 55));
    expect(run.challenge).toMatchObject({ goal: 'pushups', variation: 'Standard push-up', participants: 1, creator: { id: a.id }, bodyData: false });
    expect(run.challenge.winCondition).toBe(`Win by doing 25 consecutive standard push-ups in one set, logged by ${day(run.endDate)}. Separate sets don't add together.`);

    expect((await a.call('GET', `/challenges/personal/${run.id}`)).status).toBe(200);
    expect((await a.call('GET', '/challenges/personal/mine')).body.map((r: MyChallenge) => r.id)).toEqual([run.id]);
    for (const [method, url, body] of [
      ['GET', `/challenges/personal/${run.id}`],
      ['POST', `/challenges/personal/${run.id}/logs`, { kind: 'set', value: 10 }],
      ['DELETE', `/challenges/personal/${run.id}/logs/${randomUUID()}`],
      ['POST', `/challenges/personal/${run.id}/leave`],
      ['GET', `/challenges/personal/defs/${run.challenge.id}/preview`],
      ['POST', `/challenges/personal/defs/${run.challenge.id}/join`, { start: 5, startDate: todayIn() }],
    ] as const) {
      expect((await b.call(method, url, body)).status, `${method} ${url}`).toBe(404);
    }
    expect((await b.call('GET', '/challenges/personal/mine')).body).toEqual([]);
    expect((await a.call('GET', `/challenges/personal/${randomUUID()}`)).status).toBe(404);
  });

  it('checks the template, adults-only goals and the weight-loss pace', async () => {
    const noYear = await member();
    expect((await noYear.call('POST', '/challenges/personal', weightLoss())).body.error.code).toBe('adult_only');
    const teen = await member({ birthYear: new Date().getUTCFullYear() - 16 });
    expect((await teen.call('POST', '/challenges/personal', weightLoss())).body.error.code).toBe('adult_only');

    const a = await member({ birthYear: 1990 });
    const fast = await a.call('POST', '/challenges/personal', weightLoss({ target: 10, weeks: 6 }));
    expect(fast.status).toBe(400);
    expect(fast.body.error).toEqual({
      code: 'pace_too_fast',
      message: 'Losing 10 kg safely takes at least 10 weeks: no more than 1 kg a week. Choose 10 weeks or more.',
      details: { minWeeks: 10 },
    });
    expect((await a.call('POST', '/challenges/personal', { ...weightLoss(), goal: 'fat_loss', unit: 'percent', targetIsChange: false, target: 45, start: 50 })).body.error.code).toBe('invalid_target');
    expect((await a.call('POST', '/challenges/personal', pushups({ start: 30 }))).body.error.code).toBe('invalid_target');
    expect((await a.call('POST', '/challenges/personal', pushups({ rule: 'daily_target' }))).body.error.code).toBe('invalid_rule');
    expect((await a.call('POST', '/challenges/personal', pushups({ startDate: addDays(todayIn(), -1) }))).body.error.code).toBe('invalid_date');

    const ok = await start(a, weightLoss());
    expect(ok).toMatchObject({ start: 83.7, goalValue: 78.7, logLabel: 'Add a check-in', challenge: { bodyData: true } });
  });
});

describe('logging and winning', () => {
  it('never adds separate sets together and wins the moment one set reaches the goal', async () => {
    const a = await member();
    const run = await start(a, pushups());
    const logs = `/challenges/personal/${run.id}/logs`;
    await a.call('POST', logs, { kind: 'set', value: 15 });
    const d = (await a.call<MyChallengeDetail>('POST', logs, { kind: 'set', value: 12 })).body;
    expect(d.progress).toMatchObject({ best: 15, share: 0.41 });
    expect(d.logs.map((l) => l.value)).toEqual([12, 15]);

    expect((await a.call('POST', logs, { kind: 'check_in', value: 15 })).body.error.code).toBe('wrong_log_kind');
    expect((await a.call('POST', logs, { kind: 'set', value: 15, localDate: addDays(todayIn(), 1) })).body.error.code).toBe('invalid_date');
    expect((await a.call('POST', logs, { kind: 'set', value: 15, source: 'health' })).body.error.code).toBe('health_steps_only');

    const won = (await a.call<MyChallengeDetail>('POST', logs, { kind: 'set', value: 25 })).body;
    expect(won).toMatchObject({ state: 'won', wonOn: todayIn(), progress: { best: 25, share: 1 } });
    expect(won.winId).toBeTruthy();
    const [win] = (await a.call<Win[]>('GET', '/me/wins')).body;
    expect(win).toEqual({
      id: won.winId,
      kind: 'personal',
      title: '25 Push-Ups Challenge Winner',
      result: 'Started at 8. Completed 25 in one set.',
      completedOn: todayIn(),
      marathon: null,
      refId: run.id,
      sharedPostId: null,
      bodyData: false,
    });
    expect((await notificationsOf(a)).find((n) => n.kind === 'challenge_won')).toMatchObject({ actor: null, targetType: 'challenge_run', targetId: run.id });
    expect((await a.call('POST', logs, { kind: 'set', value: 30 })).body.error.code).toBe('challenge_not_active');
  });

  it('counts GymCraft push-up sets and recorded sessions on read, and ends runs past their last day', async () => {
    const a = await member();
    const run = await start(a, pushups());
    const workout = await addActivity(t.db, a.id, todayIn(), { sport: 'strength', source: 'session', title: 'Strength', distanceM: 0, trustLevel: 'in_app' });
    await t.db.insert(exerciseSets).values([
      { activityId: workout.id, exercise: 'Push-ups', setNo: 1, reps: 18 },
      { activityId: workout.id, exercise: 'Knee push-ups', setNo: 2, reps: 30 },
    ]);
    const d = (await a.call<MyChallengeDetail>('GET', `/challenges/personal/${run.id}`)).body;
    expect(d.progress).toMatchObject({ best: 18 });
    expect(d.logs).toEqual([expect.objectContaining({ source: 'gymcraft', value: 18, activityId: workout.id })]);

    // Yoga recorded today meets a one-week, twice-a-week YogaCraft challenge: won on read.
    const yoga = await start(a, { goal: 'yoga_weekly', title: 'YogaCraft', rule: 'weekly_sessions', unit: 'sessions', target: 2, perWeek: 2, weeks: 1, startDate: todayIn(), days: [1, 2, 3, 4, 5, 6, 7] });
    await addActivity(t.db, a.id, todayIn(), { sport: 'yoga', source: 'session', title: 'Yoga', distanceM: 0, trustLevel: 'in_app' });
    await addActivity(t.db, a.id, todayIn(), { sport: 'yoga', source: 'timer', title: 'Yoga', distanceM: 0, trustLevel: 'in_app' });
    const mine = (await a.call<MyChallenge[]>('GET', '/challenges/personal/mine')).body;
    expect(mine.find((r) => r.id === yoga.id)).toMatchObject({ state: 'won', progress: { rule: 'weekly_sessions', thisWeek: 2, weeksMet: 1 } });
    expect((await a.call<Win[]>('GET', '/me/wins')).body[0]).toMatchObject({ title: 'YogaCraft Challenge Winner', result: 'Completed 2 YogaCraft sessions every week for 1 week.' });

    // A run past its last day without a win has ended.
    await t.db.update(challengeRuns).set({ startDate: addDays(todayIn(), -60), endDate: addDays(todayIn(), -5) }).where(eq(challengeRuns.id, run.id));
    expect((await a.call('GET', `/challenges/personal/${run.id}`)).body.state).toBe('ended');
  });

  it("takes the phone's step count once per day, replaced and never added; only manual logs can be removed", async () => {
    const a = await member();
    const run = await start(a, dailySteps());
    const logs = `/challenges/personal/${run.id}/logs`;
    expect(run.logLabel).toBe("Add today's steps");
    await a.call('POST', logs, { kind: 'session', value: 4200, localDate: todayIn(), source: 'health' });
    const d = (await a.call<MyChallengeDetail>('POST', logs, { kind: 'session', value: 8500, localDate: todayIn(), source: 'health' })).body;
    expect(d.logs.filter((l) => l.source === 'health').map((l) => l.value)).toEqual([8500]);
    expect(d.progress).toMatchObject({ rule: 'daily_target', today: 'met', todayValue: 8500, daysMet: 1 });

    const health = d.logs[0]!;
    expect((await a.call('DELETE', `${logs}/${health.id}`)).body.error.code).toBe('not_manual');
    const manual = (await a.call<MyChallengeDetail>('POST', logs, { kind: 'session', value: 3000 })).body.logs.find((l) => l.source === 'manual')!;
    expect((await a.call('GET', `/challenges/personal/${run.id}`)).body.progress.todayValue).toBe(8500);
    expect((await a.call('DELETE', `${logs}/${manual.id}`)).status).toBe(204);
    expect((await a.call('DELETE', `${logs}/${manual.id}`)).status).toBe(404);

    // A daily walk in minutes counts recorded walks by itself: nothing to log.
    const walk = await start(a, dailySteps({ unit: 'minutes', target: 30, title: 'Daily walk' }));
    expect(walk.logLabel).toBeNull();
    expect((await a.call('POST', `/challenges/personal/${walk.id}/logs`, { kind: 'session', value: 30 })).body.error.code).toBe('recorded_sessions_count');
  });
});

describe('friends, posts and privacy', () => {
  it('joins from a post with your own start: counted for that post, the creator told, nobody’s body numbers shown', async () => {
    const creator = await member({ birthYear: 1990 });
    const friend = await member({ birthYear: 1992 });
    const stranger = await member({ birthYear: 1985 });
    const young = await member({ birthYear: new Date().getUTCFullYear() - 15 });
    const run = await start(creator, weightLoss());
    const defId = run.challenge.id;

    expect((await stranger.call('POST', '/posts', { body: 'Mine now', linkedType: 'personal_challenge', linkedId: defId })).body.error.code).toBe('invalid_link');
    const post = (await creator.call('POST', '/posts', { body: 'Who is in?', visibility: 'everyone', linkedType: 'personal_challenge', linkedId: defId })).body;
    expect(post.challenge).toMatchObject({ kind: 'personal', id: defId, slug: defId, title: 'Lose 5 kg', goalLabel: 'Lose 5 kg in 10 weeks', takenCount: 0, hasTaken: true, open: true, creator: { id: creator.id } });
    expect((await stranger.call('POST', `/posts/${post.id}/challenge`)).body.error.code).toBe('personal_challenge');

    // Without the post the stranger has no way in; with it, the preview opens and carries no body numbers.
    expect((await stranger.call('GET', `/challenges/personal/defs/${defId}/preview`)).status).toBe(404);
    const preview = await friend.call('GET', `/challenges/personal/defs/${defId}/preview?post=${post.id}`);
    expect(preview.body).toMatchObject({ fromPost: { id: post.id, author: { id: creator.id } }, mine: null, open: true, closedReason: null, startQuestion: 'Your weight today?' });
    expect(preview.body.challenge.winCondition).toContain('within 10 weeks of your start');
    expect(preview.raw).not.toContain('83.7');
    expect(preview.raw).not.toContain('78.7');
    const youngPreview = (await young.call('GET', `/challenges/personal/defs/${defId}/preview?post=${post.id}`)).body;
    expect(youngPreview).toMatchObject({ open: false, closedReason: 'This challenge is for adults (18+).' });
    expect((await young.call('POST', `/challenges/personal/defs/${defId}/join`, { start: 60, startDate: todayIn(), sourcePostId: post.id })).body.error.code).toBe('adult_only');

    const join = { start: 90.4, startDate: todayIn(), sourcePostId: post.id };
    const joined = await friend.call<MyChallenge>('POST', `/challenges/personal/defs/${defId}/join`, join);
    expect(joined.status).toBe(200);
    expect(joined.body).toMatchObject({ start: 90.4, goalValue: 85.4, startedFrom: 'post', sourcePostId: post.id, state: 'active', withFriends: true, challenge: { participants: 2 } });
    // Joining again changes nothing and is not counted twice.
    expect((await friend.call<MyChallenge>('POST', `/challenges/personal/defs/${defId}/join`, join)).body.id).toBe(joined.body.id);

    expect((await stranger.call('GET', `/posts/${post.id}`)).body.challenge).toMatchObject({ takenCount: 1, hasTaken: false });
    expect((await friend.call('GET', `/posts/${post.id}`)).body.challenge).toMatchObject({ takenCount: 1, hasTaken: true });
    expect((await notificationsOf(creator)).filter((n) => n.kind === 'challenge_joined')).toEqual([
      expect.objectContaining({ actor: expect.objectContaining({ id: friend.id }), targetType: 'personal_challenge', targetId: defId }),
    ]);

    // Friends' boards show share and a line, never body numbers: each side sees only their own.
    const friendView = await friend.call<MyChallengeDetail>('GET', `/challenges/personal/${joined.body.id}`);
    expect(friendView.body.friends.map((f) => [f.user.id, f.isMe, f.line])).toEqual(
      expect.arrayContaining([
        [creator.id, false, null],
        [friend.id, true, null],
      ]),
    );
    expect(friendView.raw).not.toContain('83.7');
    const creatorView = await creator.call('GET', `/challenges/personal/${run.id}`);
    expect(creatorView.raw).not.toContain('90.4');
    expect(creatorView.raw).not.toContain('85.4');

    // Once the creator leaves, nobody new can join; the friend carries on.
    expect((await creator.call('POST', `/challenges/personal/${run.id}/leave`)).status).toBe(204);
    expect((await stranger.call('GET', `/posts/${post.id}`)).body.challenge.open).toBe(false);
    expect((await stranger.call('POST', `/challenges/personal/defs/${defId}/join`, { start: 70, startDate: todayIn(), sourcePostId: post.id })).body.error.code).toBe('challenge_closed');
    expect((await friend.call('GET', `/challenges/personal/${joined.body.id}`)).body.state).toBe('active');
  });

  it('invites only people the creator follows', async () => {
    const creator = await member();
    const followed = await member();
    const other = await member();
    await t.db.insert(follows).values({ followerId: creator.id, followeeId: followed.id, status: 'accepted' });
    const run = await start(creator, pushups({ withFriends: true, invite: [followed.id, other.id] }));
    expect(run.withFriends).toBe(true);
    expect((await notificationsOf(followed)).find((n) => n.kind === 'challenge_invite')).toMatchObject({ actor: { id: creator.id }, targetType: 'personal_challenge', targetId: run.challenge.id });
    expect((await notificationsOf(other)).some((n) => n.kind === 'challenge_invite')).toBe(false);
    expect((await followed.call('GET', `/challenges/personal/defs/${run.challenge.id}/preview`)).status).toBe(200);
    expect((await other.call('GET', `/challenges/personal/defs/${run.challenge.id}/preview`)).status).toBe(404);
    const joined = (await followed.call<MyChallenge>('POST', `/challenges/personal/defs/${run.challenge.id}/join`, { start: 3, startDate: todayIn() })).body;
    expect(joined).toMatchObject({ startedFrom: 'invite', sourcePostId: null, start: 3, goalValue: 25 });
    const board = (await creator.call<MyChallengeDetail>('GET', `/challenges/personal/${run.id}`)).body.friends;
    expect(board.find((f) => f.user.id === followed.id)).toMatchObject({ line: 'No set yet', isMe: false });
  });

  it("shares a win in the member's words; body numbers only if included, and others see body wins only once shared", async () => {
    const a = await member({ birthYear: 1990 });
    const viewer = await member();
    const run = await start(a, weightLoss());
    const won = (await a.call<MyChallengeDetail>('POST', `/challenges/personal/${run.id}/logs`, { kind: 'check_in', value: 78.5 })).body;
    expect(won.state).toBe('won');
    const [mine] = (await a.call<Win[]>('GET', '/me/wins')).body;
    expect(mine).toMatchObject({ title: 'Lose 5 kg Challenge Winner', result: 'Started at 83.7 kg. Reached 78.5 kg.', bodyData: true });

    // Not shared: invisible to anyone else.
    expect((await viewer.call('GET', `/users/${a.handle}/wins`)).body).toEqual([]);

    const shared = await a.call('POST', `/me/wins/${mine!.id}/share`, { caption: 'Done, slowly and steadily.', visibility: 'everyone' });
    expect(shared.status).toBe(201);
    expect(shared.body).toMatchObject({
      body: 'Done, slowly and steadily.',
      linked: { type: 'win', id: mine!.id, title: 'Lose 5 kg Challenge Winner', subtitle: 'Reached the goal.', meta: { kind: 'personal' } },
      challenge: { kind: 'personal', id: run.challenge.id },
    });
    expect(shared.raw).not.toContain('83.7');
    expect(shared.raw).not.toContain('78.5');
    expect((await a.call('POST', `/me/wins/${mine!.id}/share`, { caption: 'Again' })).body.error.code).toBe('already_shared');

    const theirs = (await viewer.call<Win[]>('GET', `/users/${a.handle}/wins`)).body;
    expect(theirs).toEqual([expect.objectContaining({ id: mine!.id, result: 'Reached the goal.', sharedPostId: shared.body.id, bodyData: true })]);
    expect((await a.call<Win[]>('GET', '/me/wins')).body[0]).toMatchObject({ sharedPostId: shared.body.id, result: 'Started at 83.7 kg. Reached 78.5 kg.' });

    // A records section kept to the owner hides wins from everyone else.
    await a.call('PATCH', '/me', { profilePrivacy: { records: 'only_me' } });
    expect((await viewer.call('GET', `/users/${a.handle}/wins`)).body).toEqual([]);
    expect((await viewer.call(`GET`, `/users/no-such-member-${randomUUID().slice(0, 6)}/wins`)).status).toBe(404);
    expect((await viewer.call('POST', `/me/wins/${mine!.id}/share`, { caption: 'Not mine' })).status).toBe(404);
  });

  it('shares a win with the numbers when the member includes them', async () => {
    const a = await member({ birthYear: 1990 });
    const run = await start(a, weightLoss());
    await a.call('POST', `/challenges/personal/${run.id}/logs`, { kind: 'check_in', value: 78.2 });
    const [win] = (await a.call<Win[]>('GET', '/me/wins')).body;
    const shared = (await a.call('POST', `/me/wins/${win!.id}/share`, { caption: '', visibility: 'followers', includeNumbers: true })).body;
    expect(shared.linked.subtitle).toBe('Started at 83.7 kg. Reached 78.2 kg.');
  });
});

describe('suggestions and the Pulse', () => {
  it('suggests from your own records, never weight or body fat, and nothing when activity is off', async () => {
    const a = await member();
    for (const d of [0, 2, 5]) await addActivity(t.db, a.id, addDays(todayIn(), -d), { movingSeconds: 32 * 60 });
    const s = (await a.call('GET', '/challenges/suggestions')).body as { goal: string; reason: string }[];
    expect(s.map((x) => x.goal)).toEqual(['daily_walk']);
    expect(s[0]!.reason).toMatch(/^You walked on 3 of the last 14 days, usually about 30 minutes/);
    expect(s.some((x) => x.goal === 'weight_loss' || x.goal === 'fat_loss')).toBe(false);
    await a.call('PATCH', '/intelligence/permissions', { domains: { activity: false } });
    expect((await a.call('GET', '/challenges/suggestions')).body).toEqual([]);
  });

  it('puts an active challenge in the Pulse, pointing at the run', async () => {
    const a = await member();
    for (const d of [0, 1, 2]) await addActivity(t.db, a.id, addDays(todayIn(), -d));
    const run = await start(a, pushups());
    await a.call('POST', `/challenges/personal/${run.id}/logs`, { kind: 'set', value: 15 });
    const pulse = (await a.call('GET', '/intelligence/pulse')).body;
    expect(pulse).toMatchObject({ ruleKey: 'personal_challenge', observation: '25 Push-Ups: best set 15 of 25.', action: { type: 'OPEN_CHALLENGE', targetId: run.id } });
    await a.call('POST', `/challenges/personal/${run.id}/logs`, { kind: 'set', value: 18 });
    expect((await a.call('GET', '/intelligence/pulse')).body.observation).toBe('25 Push-Ups: best set 18 of 25.');
  });
});

// ---------------------------------------------------------------- marathons and the hub

describe('marathons', () => {
  it('lists the four current editions in each member’s own time zone', async () => {
    const akl = await member({ timeZone: 'Pacific/Auckland' });
    const nyc = await member({ timeZone: 'America/New_York' });
    for (const [m, tz] of [
      [akl, 'Pacific/Auckland'],
      [nyc, 'America/New_York'],
    ] as const) {
      const list = (await m.call<Marathon[]>('GET', '/marathons')).body;
      expect(list.map((x) => `${x.format}:${x.tier}`)).toEqual(['tgif:mission', 'tgif:ambition', 'mandala:mission', 'mandala:ambition']);
      const today = todayIn(tz);
      const tgif = E.currentEdition('tgif', today);
      const mandala = E.currentEdition('mandala', today);
      expect(list[0]).toMatchObject({
        edition: E.editionLabel(tgif),
        status: E.windowStatus(tgif, today),
        startsAt: E.memberWindow(tgif, tz).start.toISOString(),
        acceptedActivity: 'Run or walk, 5 km',
        joined: false,
        progress: null,
        entryFee: 0,
      });
      expect(list[1]).toMatchObject({ title: 'TGIF Ambition Marathon', entryFee: 100 });
      expect(list[3]).toMatchObject({ edition: E.editionLabel(mandala), status: 'live', acceptedActivity: 'Any activity, 20 accepted minutes a day' });
      // The old Vault route is an alias.
      expect((await m.call<Marathon[]>('GET', '/vault/marathons')).body.map((x) => x.id)).toEqual(list.map((x) => x.id));
    }
  });

  it('needs a sneaker for every tier and accepted terms for Ambition; the fee goes on the ledger', async () => {
    const a = await member();
    const [mission, ambition] = (await a.call<Marathon[]>('GET', '/marathons')).body;
    expect((await a.call('POST', `/marathons/${mission!.id}/join`, {})).body.error.code).toBe('no_sneaker');
    expect((await a.call('POST', '/vault/starter', { class: 'runner' })).status).toBe(201);
    expect((await a.call('POST', `/marathons/${ambition!.id}/join`, {})).body.error.code).toBe('terms_required');
    expect((await a.call('POST', `/vault/marathons/${ambition!.id}/join`)).body.error.code).toBe('terms_required');
    const entered = await a.call<Marathon>('POST', `/marathons/${ambition!.id}/join`, { acceptTerms: true });
    expect(entered.status).toBe(200);
    expect(entered.body).toMatchObject({ joined: true, entrants: 1, me: { rank: 1, completed: false }, progress: { kind: 'tgif', target: 5, accepted: 0, remaining: 5 } });
    expect((await a.call('GET', '/vault')).body.balances.FTC).toBe(900);
    const [entry] = await t.db.select().from(web3MarathonEntries).where(eq(web3MarathonEntries.marathonId, ambition!.id));
    expect(entry!.termsAcceptedAt).toBeInstanceOf(Date);
    expect((await a.call('GET', '/challenges/hub')).body.hasSneaker).toBe(true);
  });

  it('completes a TGIF Mission with accepted distance on your Friday: the badge, the reward and pending sessions', async () => {
    const a = await member();
    await a.call('POST', '/vault/starter', { class: 'walker' });
    const [mission] = (await a.call<Marathon[]>('GET', '/marathons')).body;
    const joined = (await a.call<Marathon>('POST', `/marathons/${mission!.id}/join`, {})).body;
    const friday = joined.progress!.kind === 'tgif' ? joined.progress!.localDate : '';
    await addActivity(t.db, a.id, friday, { sport: 'walk', distanceM: 3200 });
    await addActivity(t.db, a.id, friday, { sport: 'run', distanceM: 2200 });
    await addActivity(t.db, a.id, friday, { sport: 'run', distanceM: 4000, proofFlags: ['speed_implausible'] });
    await addActivity(t.db, a.id, friday, { sport: 'walk', distanceM: 9000, source: 'manual', trustLevel: 'self_reported' });
    const detail = (await a.call('GET', `/marathons/${mission!.id}`)).body;
    expect(detail.progress).toMatchObject({ kind: 'tgif', localDate: friday, accepted: 5.4, remaining: 0, pending: 1 });
    expect(detail.me).toMatchObject({ completed: true, rank: null, payout: 50 });
    const win = (await a.call<Win[]>('GET', '/me/wins')).body.find((w) => w.refId === mission!.id)!;
    expect(win).toMatchObject({ kind: 'marathon', title: 'TGIF Mission Marathon Challenge Winner', result: `5.4 km accepted on Friday ${day(friday)}`, marathon: { format: 'tgif', tier: 'mission', rank: null } });
    expect((await notificationsOf(a)).find((n) => n.kind === 'challenge_won')).toMatchObject({ targetType: 'marathon', targetId: mission!.id });
    expect((await a.call('GET', '/vault')).body.balances.PROFIT).toBe(150);

    // Shared while the edition is open, the post links the marathon so friends can still join.
    const post = (await a.call('POST', `/me/wins/${win.id}/share`, { caption: 'Friday done' })).body;
    expect(post.linked).toMatchObject({ type: 'win', title: 'TGIF Mission Marathon Challenge Winner', meta: { kind: 'marathon', marathonId: mission!.id, open: true } });
    expect(post.challenge).toBeNull();
  });

  it('settles an Ambition edition after every time zone has finished: places, prizes, badges and history', async () => {
    const [x, y, z] = [await member(), await member(), await member()];
    const friday = E.fridayOnOrAfter(addDays(todayIn('UTC'), -21));
    const e = E.editionOf('tgif', friday);
    const [m] = await t.db
      .insert(web3Marathons)
      .values({ slug: E.marathonSlug('tgif', 'ambition', friday), tier: 'ambition', format: 'tgif', title: 'TGIF Ambition Marathon', startsAt: e.startsAt, endsAt: e.endsAt, entryFee: 100, sponsorPool: 500 })
      .returning();
    for (const [i, u] of [x, y, z].entries()) await t.db.insert(web3MarathonEntries).values({ marathonId: m!.id, userId: u.id, joinedAt: new Date(e.startsAt.getTime() + i * 60_000) });
    await addActivity(t.db, x.id, friday, { sport: 'run', distanceM: 12_000 });
    await addActivity(t.db, y.id, friday, { sport: 'run', distanceM: 25_000 });
    await addActivity(t.db, z.id, friday, { sport: 'run', distanceM: 3_000 });

    const history = (await x.call('GET', '/me/marathon-history')).body;
    expect(history).toEqual([
      { marathonId: m!.id, title: 'TGIF Ambition Marathon', format: 'tgif', tier: 'ambition', edition: `Friday ${day(friday)}`, completed: true, rank: 2, entrants: 3, result: '12.0 km accepted', endedOn: friday },
    ]);
    expect((await z.call('GET', '/me/marathon-history')).body[0]).toMatchObject({ completed: false, rank: 3, result: '3.0 km accepted' });
    // Pool 3 × 100 + 500 = 800; 80% to finishers in places 1–3: 320 and 192 (place 3 did not finish).
    expect((await y.call('GET', '/vault')).body.balances.FTC).toBe(320);
    expect((await x.call('GET', '/vault')).body.balances.FTC).toBe(192);
    expect((await z.call('GET', '/vault')).body.balances.FTC).toBe(0);
    expect((await x.call<Win[]>('GET', '/me/wins')).body[0]).toMatchObject({
      title: 'TGIF Ambition Marathon Challenge Winner',
      result: `12.0 km accepted on Friday ${day(friday)}`,
      marathon: { format: 'tgif', tier: 'ambition', rank: 2, entrants: 3 },
    });
    expect((await z.call<Win[]>('GET', '/me/wins')).body).toEqual([]);
    const standings = (await x.call('GET', `/marathons/${m!.id}`)).body;
    expect(standings).toMatchObject({ settled: true, status: 'ended', me: { rank: 2, score: 12, completed: true, payout: 192 } });
    expect(standings.standings.map((s: { user: { id: string }; rank: number; score: number }) => [s.user.id, s.rank, s.score])).toEqual([
      [y.id, 1, 21.1],
      [x.id, 2, 12],
      [z.id, 3, 3],
    ]);
    expect((await x.call('POST', `/marathons/${m!.id}/join`, {})).body.error.code).toBe('ended');
  });

  it('puts it all in the hub: four marathons, active challenges, the latest wins and the sneaker', async () => {
    const a = await member();
    const run = await start(a, pushups());
    const hub = (await a.call('GET', '/challenges/hub')).body;
    expect(hub.marathons).toHaveLength(4);
    expect(hub.personal.map((r: MyChallenge) => r.id)).toEqual([run.id]);
    expect(hub.wins).toEqual([]);
    expect(hub.hasSneaker).toBe(false);
  });
});
