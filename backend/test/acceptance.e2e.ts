/**
 * Release acceptance checks from the brief (§17), against a real database.
 * Run: pnpm --filter @fitcraft/backend test:e2e  (needs a migrated + seeded DB)
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import type {
  Activity,
  ActivityStreams,
  Board,
  ChallengeSummary,
  ClubMember,
  DaySummary,
  EnrolmentToday,
  Food,
  FoodEntry,
  FollowEntry,
  FollowRequest,
  LiveFriend,
  Me,
  Notification,
  Page,
  PactDetail,
  Post,
  PublicProfile,
  SuggestedPerson,
  UserSummary,
} from '@fitcraft/shared';
import { addDays, localDateOf } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import { DB, type Database } from '../src/db/db.module';
import { challengeEntries, challenges, checkins, clubs, enrolments, liveStatus, pactMembers, pacts, programTasks, programs, users } from '../src/db/schema';
import { createApp, key, member, onboard, uniq, type Member } from './helpers';

let app: NestFastifyApplication;
let a: Member;
let b: Member;
let db: Database;

before(async () => {
  app = await createApp();
  db = app.get(DB);
  a = await member(app);
  b = await member(app);
  await onboard(a, uniq('alice'));
  await onboard(b, uniq('bob'));
});

after(async () => {
  await app.close();
});

/** A short straight walk with 1 Hz fixes. */
function walkPoints(minutes: number, start = Date.now() - minutes * 60_000) {
  return Array.from({ length: minutes * 60 }, (_, s) => ({
    t: start + s * 1000,
    lat: 19.076 + (s * 1.4) / 110_574,
    lng: 72.8777,
    acc: 5,
  }));
}

describe('Access', () => {
  it('rejects requests without a token', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/me' });
    assert.equal(res.statusCode, 401);
    assert.equal(JSON.parse(res.body).error.code, 'unauthorized');
  });

  it('rejects a forged token', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/me', headers: { authorization: 'Bearer abc.def.ghi' } });
    assert.equal(res.statusCode, 401);
  });

  it('returns the onboarded profile and keeps consents off by default', async () => {
    const me = await a.call<Me>('GET', '/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.onboarded, true);
    assert.equal(me.body.consents.ai_context, undefined);
  });

  it('rejects members under 18', async () => {
    const c = await member(app);
    const res = await c.call('POST', '/me/onboarding', {
      displayName: 'Kid',
      handle: uniq('kid'),
      timeZone: 'Asia/Kolkata',
      goal: 'build_consistency',
      experience: 'beginner',
      movementPrefs: ['home'],
      minutesPerDay: 10,
      dietPref: 'vegetarian',
      birthYear: new Date().getFullYear() - 15,
    });
    assert.equal(res.status, 400);
  });
});

describe('Activity', () => {
  it('one recorded walk produces one record even after a retry', async () => {
    const body = {
      idempotencyKey: key(),
      sport: 'walk',
      source: 'recorded',
      startedAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      timeZone: 'Asia/Kolkata',
      visibility: 'only_me',
      points: walkPoints(15),
    };
    const first = await a.call<Activity>('POST', '/activities', body);
    const retry = await a.call<Activity>('POST', '/activities', body);
    assert.equal(first.status, 201);
    assert.equal(retry.status, 200);
    assert.equal(first.body.id, retry.body.id);
    assert.ok(Math.abs(first.body.distanceM - 15 * 60 * 1.4) < 40, `distance ${first.body.distanceM}`);
    assert.equal(first.body.source, 'recorded');
    assert.equal(first.body.verification, 'unverified');
  });

  it('chart samples carry distance and speed but never coordinates, and stay private', async () => {
    const res = await a.call<Activity>('POST', '/activities', {
      idempotencyKey: key(),
      sport: 'walk',
      source: 'recorded',
      startedAt: new Date(Date.now() - 40 * 60_000).toISOString(),
      timeZone: 'Asia/Kolkata',
      visibility: 'only_me',
      points: walkPoints(10, Date.now() - 40 * 60_000),
    });
    const streams = await a.call<ActivityStreams>('GET', `/activities/${res.body.id}/streams`);
    assert.equal(streams.status, 200);
    assert.ok(streams.body.t.length > 100 && streams.body.t.length <= 400);
    assert.ok(Math.abs(streams.body.d.at(-1)! - 600 * 1.4) < 40);
    assert.ok(Math.abs(streams.body.speed[50]! - 1.4) < 0.2);
    assert.equal('lat' in streams.body || 'lng' in streams.body, false);
    assert.equal((await b.call('GET', `/activities/${res.body.id}/streams`)).status, 404);
  });

  it('the owner sees their hide-map setting while others get no route', async () => {
    const res = await a.call<Activity>('POST', '/activities', {
      idempotencyKey: key(),
      sport: 'walk',
      source: 'recorded',
      startedAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      timeZone: 'Asia/Kolkata',
      visibility: 'everyone',
      hideMap: true,
      points: walkPoints(10),
    });
    assert.equal(res.body.hideMap, true);
    assert.ok(res.body.polyline, 'owner still sees their own route');
    const other = await b.call<Activity>('GET', `/activities/${res.body.id}`);
    assert.equal(other.status, 200);
    assert.equal(other.body.polyline, null);
  });

  it('a manual entry stays labelled manual', async () => {
    const res = await a.call<Activity>('POST', '/activities', {
      idempotencyKey: key(),
      sport: 'badminton',
      source: 'manual',
      startedAt: new Date(Date.now() - 3_600_000).toISOString(),
      timeZone: 'Asia/Kolkata',
      elapsedSeconds: 2400,
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.source, 'manual');
    assert.equal(res.body.title.endsWith('Badminton'), true);
  });
});

describe('Isolation', () => {
  it("member B cannot read or change member A's private records", async () => {
    const act = await a.call<Activity>('POST', '/activities', {
      idempotencyKey: key(),
      sport: 'yoga',
      source: 'manual',
      startedAt: new Date(Date.now() - 600_000).toISOString(),
      timeZone: 'Asia/Kolkata',
      elapsedSeconds: 900,
      visibility: 'only_me',
    });
    assert.equal((await b.call('GET', `/activities/${act.body.id}`)).status, 404);
    assert.equal((await b.call('PATCH', `/activities/${act.body.id}`, { title: 'hacked' })).status, 404);
    assert.equal((await b.call('DELETE', `/activities/${act.body.id}`)).status, 404);

    const today = localDateOf(new Date(), 'Asia/Kolkata');
    const entry = await a.call<FoodEntry>('POST', '/food-entries', {
      idempotencyKey: key(),
      localDate: today,
      meal: 'lunch',
      customName: 'Private lunch',
      quantity: 1,
      unit: 'plate',
      grams: 300,
      nutrients: { kcal: 450, proteinG: 15, carbsG: 60, fatG: 12 },
      source: 'manual',
      isEstimate: true,
    });
    assert.equal((await b.call('PATCH', `/food-entries/${entry.body.id}`, { grams: 1 })).status, 404);
    assert.equal((await b.call('DELETE', `/food-entries/${entry.body.id}`)).status, 404);
    const bDay = await b.call<DaySummary>('GET', `/days/${today}`);
    assert.equal(bDay.body.food.entries.some((e) => e.id === entry.body.id), false);
  });
});

describe('Proof of movement', () => {
  it('imports from a health platform once, keeping the device, its energy and device trust', async () => {
    const m = await person('dev');
    const body = {
      idempotencyKey: key(),
      sport: 'run',
      source: 'health_connect',
      externalId: `hc-${randomUUID()}`,
      device: { name: 'Galaxy Watch6', manufacturer: 'Samsung', kind: 'watch' },
      startedAt: new Date(Date.now() - 5 * 3_600_000).toISOString(),
      timeZone: 'Asia/Kolkata',
      elapsedSeconds: 1800,
      distanceMeters: 5000,
      avgHr: 152,
      maxHr: 171,
      deviceKcal: 368,
    };
    const first = await m.call<Activity>('POST', '/activities', body);
    assert.equal(first.status, 201);
    assert.equal(first.body.proof.trust, 'device');
    assert.deepEqual(first.body.proof.flags, []);
    assert.equal(first.body.proof.rewardEligible, true);
    assert.equal(first.body.proof.device?.name, 'Galaxy Watch6');
    assert.equal(first.body.kcalEstimate, 368);
    assert.equal(first.body.kcalMethod, 'device');
    assert.equal(first.body.avgHr, 152);

    // The same record synced again (new idempotency key) is not duplicated.
    const again = await m.call<Activity>('POST', '/activities', { ...body, idempotencyKey: key() });
    assert.equal(again.status, 200);
    assert.equal(again.body.id, first.body.id);
  });

  it('requires the source record id for imports', async () => {
    const res = await a.call('POST', '/activities', {
      idempotencyKey: key(),
      sport: 'walk',
      source: 'healthkit',
      startedAt: new Date(Date.now() - 3_600_000).toISOString(),
      timeZone: 'Asia/Kolkata',
      elapsedSeconds: 600,
    });
    assert.equal(res.status, 400);
  });

  it('flags implausible effort and the same workout from two sources, and keeps hand entries out of rewards', async () => {
    const m = await person('chk');
    const startedAt = new Date(Date.now() - 8 * 3_600_000).toISOString();
    const fast = await m.call<Activity>('POST', '/activities', {
      idempotencyKey: key(),
      sport: 'run',
      source: 'healthkit',
      externalId: `hk-${randomUUID()}`,
      device: { name: 'Apple Watch', kind: 'watch' },
      startedAt,
      timeZone: 'Asia/Kolkata',
      elapsedSeconds: 1200,
      distanceMeters: 20000,
      avgHr: 140,
    });
    assert.ok(fast.body.proof.flags.includes('speed_implausible'));
    assert.equal(fast.body.proof.rewardEligible, false);

    const copy = await m.call<Activity>('POST', '/activities', {
      idempotencyKey: key(),
      sport: 'run',
      source: 'manual',
      startedAt,
      timeZone: 'Asia/Kolkata',
      elapsedSeconds: 1200,
      distanceMeters: 4000,
    });
    assert.equal(copy.body.proof.trust, 'self_reported');
    assert.ok(copy.body.proof.flags.includes('overlaps_other_activity'));
    assert.equal(copy.body.proof.rewardEligible, false);
  });
});

describe('Live together', () => {
  it('followers see you moving now, strangers and blocked members do not, and you can switch it off', async () => {
    const runner = await person('lr');
    const fan = await person('lf');
    const stranger = await person('ls');
    await fan.call('POST', `/users/${runner.id}/follow`);

    const beat = { sport: 'run', startedAt: new Date(Date.now() - 10 * 60_000).toISOString(), movingSeconds: 540, distanceM: 1800 };
    assert.equal((await runner.call('PUT', '/me/live', beat)).status, 204);

    const seen = await fan.call<LiveFriend[]>('GET', '/live');
    const mine = seen.body.find((f) => f.user.id === runner.id);
    assert.ok(mine, 'a follower sees the live workout');
    assert.equal(mine.via, 'following');
    assert.equal(mine.distanceM, 1800);
    assert.equal((await stranger.call<LiveFriend[]>('GET', '/live')).body.some((f) => f.user.id === runner.id), false);

    // Cheers: once, then a pause; strangers can't cheer.
    assert.equal((await fan.call('POST', `/live/${runner.id}/cheer`)).status, 204);
    assert.equal((await fan.call('POST', `/live/${runner.id}/cheer`)).status, 409);
    assert.equal((await stranger.call('POST', `/live/${runner.id}/cheer`)).status, 404);
    const inbox = await runner.call<Page<Notification>>('GET', '/notifications');
    assert.ok(inbox.body.items.some((n) => n.kind === 'live_cheer'));

    // Switching sharing off hides it; so does finishing.
    await runner.call('PATCH', '/me', { shareLive: false });
    assert.equal((await fan.call<LiveFriend[]>('GET', '/live')).body.length, 0);
    await runner.call('PATCH', '/me', { shareLive: true });
    assert.equal((await fan.call<LiveFriend[]>('GET', '/live')).body.length, 1);
    assert.equal((await runner.call('DELETE', '/me/live')).status, 204);
    assert.equal((await fan.call<LiveFriend[]>('GET', '/live')).body.length, 0);

    // A recording that stopped sending updates drops off.
    await runner.call('PUT', '/me/live', beat);
    await db.update(liveStatus).set({ updatedAt: new Date(Date.now() - 10 * 60_000) }).where(eq(liveStatus.userId, runner.id));
    assert.equal((await fan.call<LiveFriend[]>('GET', '/live')).body.length, 0);
  });
});

describe('Pacts', () => {
  it('friends join by code, days count from clean activities, nudges are gentle, and the streak needs everyone', async () => {
    const owner = await person('pa');
    const friend = await person('pb');
    const created = await owner.call<PactDetail>('POST', '/pacts', { name: 'Weekday warriors', daysPerWeek: 2, minMinutes: 20 });
    assert.equal(created.status, 201);
    assert.match(created.body.inviteCode, /^[A-Z2-9]{6}$/);
    assert.equal(created.body.memberCount, 1);

    const joined = await friend.call<PactDetail>('POST', '/pacts/join', { code: created.body.inviteCode.toLowerCase() });
    assert.equal(joined.status, 200);
    assert.equal(joined.body.memberCount, 2);
    assert.equal((await b.call('GET', `/pacts/${created.body.id}`)).status, 404); // not a member

    // A 25-minute activity today counts; a 10-minute one doesn't.
    const today = new Date();
    await owner.call('POST', '/activities', { idempotencyKey: key(), sport: 'walk', source: 'manual', startedAt: new Date(today.getTime() - 3 * 3_600_000).toISOString(), timeZone: 'Asia/Kolkata', elapsedSeconds: 25 * 60 });
    await friend.call('POST', '/activities', { idempotencyKey: key(), sport: 'walk', source: 'manual', startedAt: new Date(today.getTime() - 3 * 3_600_000).toISOString(), timeZone: 'Asia/Kolkata', elapsedSeconds: 10 * 60 });
    const detail = await owner.call<PactDetail>('GET', `/pacts/${created.body.id}`);
    const me = detail.body.members.find((m) => m.isMe)!;
    const them = detail.body.members.find((m) => !m.isMe)!;
    assert.equal(me.activeDays, 1);
    assert.equal(them.activeDays, 0);

    // One nudge a day, never to yourself.
    assert.equal((await owner.call('POST', `/pacts/${created.body.id}/nudge/${them.user.id}`)).status, 204);
    assert.equal((await owner.call('POST', `/pacts/${created.body.id}/nudge/${them.user.id}`)).status, 409);
    assert.equal((await owner.call('POST', `/pacts/${created.body.id}/nudge/${me.user.id}`)).status, 400);
    const inbox = await friend.call<Page<Notification>>('GET', '/notifications');
    assert.ok(inbox.body.items.some((n) => n.kind === 'pact_nudge' && n.targetId === created.body.id));

    // Backdate the pact: last week only the owner met the goal, so there is no shared streak.
    await db.update(pacts).set({ createdAt: new Date(Date.now() - 21 * 86_400_000) }).where(eq(pacts.id, created.body.id));
    await db.update(pactMembers).set({ joinedAt: new Date(Date.now() - 21 * 86_400_000) }).where(eq(pactMembers.pactId, created.body.id));
    for (const d of [8, 9]) {
      await owner.call('POST', '/activities', { idempotencyKey: key(), sport: 'run', source: 'manual', startedAt: new Date(Date.now() - d * 86_400_000).toISOString(), timeZone: 'Asia/Kolkata', elapsedSeconds: 30 * 60 });
    }
    const later = await owner.call<PactDetail>('GET', `/pacts/${created.body.id}`);
    assert.ok(later.body.history.length >= 2);
    assert.equal(later.body.streakWeeks, 0);

    // A pact holds five people at most.
    for (let i = 0; i < 3; i++) assert.equal((await (await person(`pc${i}`)).call('POST', '/pacts/join', { code: created.body.inviteCode })).status, 200);
    assert.equal((await (await person('pd')).call('POST', '/pacts/join', { code: created.body.inviteCode })).status, 409);

    assert.equal((await friend.call('POST', `/pacts/${created.body.id}/leave`)).status, 204);
    assert.equal((await friend.call('GET', `/pacts/${created.body.id}`)).status, 404);
  });
});

describe('Food', () => {
  it('serving changes and deletion recompute the day totals without duplicates', async () => {
    const date = addDays(localDateOf(new Date(), 'Asia/Kolkata'), -3);
    const foods = await a.call<Food[]>('GET', '/foods/search?q=roti');
    const roti = foods.body.find((f) => f.name.startsWith('Roti'));
    assert.ok(roti, 'seeded roti exists');
    const measure = roti.measures.find((m) => m.label === '1 roti')!;

    const idem = key();
    const create = {
      idempotencyKey: idem,
      localDate: date,
      meal: 'dinner',
      foodId: roti.id,
      quantity: 2,
      measureId: measure.id,
      unit: '1 roti',
      grams: measure.grams * 2,
      // Client values are ignored for database foods; the server derives them.
      nutrients: { kcal: 9999, proteinG: null, carbsG: null, fatG: null },
      source: 'search',
      isEstimate: false,
    };
    const created = await a.call<FoodEntry>('POST', '/food-entries', create);
    assert.equal(created.status, 201);
    assert.equal(created.body.kcal, Math.round((297 * 80) / 100));
    assert.equal((await a.call('POST', '/food-entries', create)).status, 200);

    let day = await a.call<DaySummary>('GET', `/days/${date}`);
    assert.equal(day.body.food.entries.length, 1);
    assert.equal(day.body.food.totals.kcal, 238);

    await a.call('PATCH', `/food-entries/${created.body.id}`, { quantity: 1, grams: measure.grams });
    day = await a.call<DaySummary>('GET', `/days/${date}`);
    assert.equal(day.body.food.totals.kcal, 119);

    // Only the time it was eaten can change; an empty change is a clear 400.
    const eatenAt = `${date}T13:20:00+05:30`;
    const timed = await a.call<FoodEntry>('PATCH', `/food-entries/${created.body.id}`, { eatenAt });
    assert.equal(timed.status, 200);
    assert.equal(new Date(timed.body.eatenAt!).getTime(), new Date(eatenAt).getTime());
    assert.equal((await a.call('PATCH', `/food-entries/${created.body.id}`, {})).status, 400);

    await a.call('DELETE', `/food-entries/${created.body.id}`);
    day = await a.call<DaySummary>('GET', `/days/${date}`);
    assert.equal(day.body.food.totals.kcal, 0);
    assert.equal(day.body.food.isEmpty, true);
  });
});

describe('Feed', () => {
  it('create, edit, delete, comment and report work within the audience', async () => {
    await b.call('POST', `/users/${a.id}/follow`);
    const post = await a.call<Post>('POST', '/posts', { body: 'Finished my first session!', visibility: 'followers' });
    assert.equal(post.status, 201);

    const feed = await b.call<{ items: Post[] }>('GET', '/feed');
    assert.ok(feed.body.items.some((p) => p.id === post.body.id), 'follower sees the post');

    const c = await b.call('POST', `/posts/${post.body.id}/comments`, { body: 'Great work!' });
    assert.equal(c.status, 201);
    assert.equal((await b.call('PATCH', `/posts/${post.body.id}`, { body: 'edited by B' })).status, 404);
    assert.equal((await a.call<Post>('PATCH', `/posts/${post.body.id}`, { body: 'Edited' })).body.body, 'Edited');

    const k1 = await b.call<{ kudosCount: number }>('POST', `/posts/${post.body.id}/kudos`);
    const k2 = await b.call<{ kudosCount: number }>('POST', `/posts/${post.body.id}/kudos`);
    assert.equal(k1.body.kudosCount, 1);
    assert.equal(k2.body.kudosCount, 1, 'double kudos is a no-op');

    assert.equal((await b.call('POST', '/reports', { targetType: 'post', targetId: post.body.id, reason: 'spam' })).status, 201);

    // A stranger who does not follow A cannot see a followers-only post.
    const stranger = await member(app);
    assert.equal((await stranger.call('GET', `/posts/${post.body.id}`)).status, 404);

    assert.equal((await a.call('DELETE', `/posts/${post.body.id}`)).status, 204);
    assert.equal((await b.call('GET', `/posts/${post.body.id}`)).status, 404);
  });

  it('a linked private activity is not revealed through a public post', async () => {
    const act = await a.call<Activity>('POST', '/activities', {
      idempotencyKey: key(),
      sport: 'walk',
      source: 'recorded',
      startedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
      timeZone: 'Asia/Kolkata',
      visibility: 'only_me',
      points: walkPoints(10),
    });
    const post = await a.call<Post>('POST', '/posts', {
      type: 'activity',
      body: 'Walk done',
      visibility: 'everyone',
      linkedType: 'activity',
      linkedId: act.body.id,
    });
    const seen = await b.call<Post>('GET', `/posts/${post.body.id}`);
    assert.equal(seen.status, 200);
    assert.equal(seen.body.linked, null);
  });
});

describe('Clubs', () => {
  it('two join dates give correct personal days, check-ins are once only', async () => {
    const tz = 'Asia/Kolkata';
    const ja = await a.call<EnrolmentToday>('POST', '/clubs/40-day-consistency/join', { timeZone: tz });
    const jb = await b.call<EnrolmentToday>('POST', '/clubs/40-day-consistency/join', { timeZone: tz });
    assert.equal(ja.status, 201);
    assert.equal((await a.call('POST', '/clubs/40-day-consistency/join', { timeZone: tz })).status, 409);

    // Member B joined 9 days earlier.
    const today = localDateOf(new Date(), tz);
    await db.update(enrolments).set({ startLocalDate: addDays(today, -9) }).where(eq(enrolments.id, jb.body.enrolmentId));

    const ta = await a.call<EnrolmentToday>('GET', `/enrolments/${ja.body.enrolmentId}/today`);
    const tb = await b.call<EnrolmentToday>('GET', `/enrolments/${jb.body.enrolmentId}/today`);
    assert.equal(ta.body.dayIndex, 1);
    assert.equal(tb.body.dayIndex, 10);
    assert.equal(tb.body.nextMilestone, 10);

    const habit = ta.body.tasks.find((t) => t.taskType !== 'movement')!;
    const idem = key();
    await a.call('POST', `/enrolments/${ja.body.enrolmentId}/checkins`, { idempotencyKey: idem, taskId: habit.id });
    const again = await a.call<EnrolmentToday>('POST', `/enrolments/${ja.body.enrolmentId}/checkins`, {
      idempotencyKey: key(),
      taskId: habit.id,
    });
    assert.equal(again.body.completedTaskCount, 1, 'second check-in for the same task is a no-op');

    // B cannot read A's enrolment.
    assert.equal((await b.call('GET', `/enrolments/${ja.body.enrolmentId}/today`)).status, 404);

    const ms = await b.call<{ milestones: { day: number; reached: boolean }[] }>(
      'GET',
      `/enrolments/${jb.body.enrolmentId}/milestones`,
    );
    assert.deepEqual(
      ms.body.milestones.map((m) => m.reached),
      [true, false, false, false],
    );
  });

  it('a qualifying activity completes today’s movement task once', async () => {
    const tz = 'Asia/Kolkata';
    const c = await member(app);
    await onboard(c, uniq('carol'));
    const join = await c.call<EnrolmentToday>('POST', '/clubs/40-day-consistency/join', { timeZone: tz });
    const body = {
      idempotencyKey: key(),
      sport: 'walk',
      source: 'manual',
      startedAt: new Date(Date.now() - 15 * 60_000).toISOString(),
      timeZone: tz,
      elapsedSeconds: 12 * 60,
    };
    await c.call('POST', '/activities', body);
    await c.call('POST', '/activities', body); // retry
    const today = await c.call<EnrolmentToday>('GET', `/enrolments/${join.body.enrolmentId}/today`);
    const movement = today.body.tasks.find((t) => t.taskType === 'movement')!;
    assert.equal(movement.done, true);
    assert.equal(today.body.completedTaskCount, 1);
  });
});

describe('Challenge', () => {
  it('only eligible activities count, once per day', async () => {
    const d = await member(app);
    await onboard(d, uniq('dev'));
    await d.call('POST', '/challenges/move-20/join');
    const base = { sport: 'walk', source: 'manual', timeZone: 'Asia/Kolkata' };
    const now = Date.now();
    // Two qualifying activities on the same day + one too short.
    await d.call('POST', '/activities', { ...base, idempotencyKey: key(), startedAt: new Date(now - 60_000 * 40).toISOString(), elapsedSeconds: 25 * 60 });
    await d.call('POST', '/activities', { ...base, idempotencyKey: key(), startedAt: new Date(now - 60_000 * 10).toISOString(), elapsedSeconds: 21 * 60 });
    await d.call('POST', '/activities', { ...base, idempotencyKey: key(), startedAt: new Date(now - 60_000 * 5).toISOString(), elapsedSeconds: 5 * 60 });
    const ch = await d.call<{ progress: { qualifyingDays: number; qualifyingActivityIds: string[] } }>('GET', '/challenges/move-20');
    assert.equal(ch.body.progress.qualifyingDays, 1);
    assert.equal(ch.body.progress.qualifyingActivityIds.length, 1);
  });
});

describe('AI', () => {
  it('reports unavailable honestly and never fabricates a result', async () => {
    const status = await a.call<{ enabled: boolean }>('GET', '/ai/status');
    assert.equal(status.body.enabled, false);
    const est = await a.call<{ error: { code: string } }>('POST', '/ai/food/estimate', { text: '2 idli and sambar' });
    assert.equal(est.status, 503);
    assert.equal(est.body.error.code, 'ai_unavailable');
  });
});

describe('Administration', () => {
  it('blocks non-admins and allows admins', async () => {
    assert.equal((await a.call('GET', '/admin/stats')).status, 403);
    const admin = await member(app);
    await admin.call('GET', '/me');
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    const stats = await admin.call<{ members: number }>('GET', '/admin/stats');
    assert.equal(stats.status, 200);
    assert.equal(typeof stats.body.members, 'number');
  });

  it('manages members: search, roles and suspension, with an audit trail', async () => {
    const admin = await member(app);
    await admin.call('GET', '/me');
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    const target = await member(app);
    const handle = uniq('target');
    await onboard(target, handle);

    const found = await admin.call<{ id: string; handle: string; activeClubs: number }[]>('GET', `/admin/members?q=${handle}`);
    assert.equal(found.status, 200);
    assert.equal(found.body.length, 1);
    assert.equal(found.body[0]!.id, target.id);

    // Admins cannot change their own role or suspend themselves.
    assert.equal((await admin.call('PATCH', `/admin/members/${admin.id}/role`, { role: 'member' })).status, 400);
    assert.equal((await admin.call('PATCH', `/admin/members/${admin.id}/suspension`, { suspended: true, note: 'self test' })).status, 400);

    assert.equal((await admin.call('PATCH', `/admin/members/${target.id}/role`, { role: 'moderator' })).status, 204);
    const moderators = await admin.call<{ id: string }[]>('GET', `/admin/members?role=moderator&q=${handle}`);
    assert.equal(moderators.body.length, 1);

    // A suspension takes effect on the member's next request, and can be reversed.
    assert.equal((await admin.call('PATCH', `/admin/members/${target.id}/suspension`, { suspended: true, note: 'Spam reports' })).status, 204);
    assert.equal((await target.call('GET', '/me')).status, 403);
    const suspended = await admin.call<{ id: string }[]>('GET', `/admin/members?status=suspended&q=${handle}`);
    assert.equal(suspended.body.length, 1);
    assert.equal((await admin.call('PATCH', `/admin/members/${target.id}/suspension`, { suspended: false, note: 'Appeal accepted' })).status, 204);
    assert.equal((await target.call('GET', '/me')).status, 200);

    // Non-admin staff cannot change roles or read the audit log.
    assert.equal((await target.call('PATCH', `/admin/members/${admin.id}/role`, { role: 'member' })).status, 403);
    assert.equal((await target.call('GET', '/admin/audit')).status, 403);

    const audit = await admin.call<{ action: string; targetId: string }[]>('GET', '/admin/audit?limit=20');
    assert.equal(audit.status, 200);
    const mine = audit.body.filter((x) => x.targetId === target.id).map((x) => x.action);
    assert.deepEqual(mine.sort(), ['member.reinstate', 'member.role', 'member.suspend']);
  });

  it('lists clubs and challenges with participation counts', async () => {
    const admin = await member(app);
    await admin.call('GET', '/me');
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    const clubs = await admin.call<{ id: string; state: string; activeMembers: number }[]>('GET', '/admin/clubs');
    assert.equal(clubs.status, 200);
    assert.ok(clubs.body.length >= 1);
    assert.equal(typeof clubs.body[0]!.activeMembers, 'number');
    const challenges = await admin.call<{ id: string; entrants: number }[]>('GET', '/admin/challenges');
    assert.equal(challenges.status, 200);
    assert.ok(challenges.body.every((c) => typeof c.entrants === 'number'));
    // A published club cannot jump back to draft.
    const published = clubs.body.find((c) => c.state === 'published');
    if (published) {
      assert.equal((await admin.call('PATCH', `/admin/clubs/${published.id}`, { state: 'draft' })).status, 400);
    }
  });

  it('enquiries are public, validated and saved', async () => {
    const bad = await app.inject({ method: 'POST', url: '/v1/enquiries', payload: { name: 'x' } });
    assert.equal(bad.statusCode, 400);
    const ok = await app.inject({
      method: 'POST',
      url: '/v1/enquiries',
      payload: { name: 'Test', email: 'test@example.com', interest: 'partner', message: 'Hello' },
    });
    assert.equal(ok.statusCode, 201);
  });
});

// ------------------------------------------------------------------ social graph & photos

type Person = Member & { handle: string };

/** An onboarded member who remembers their handle. */
async function person(prefix: string): Promise<Person> {
  const m = await member(app);
  const handle = uniq(prefix);
  await onboard(m, handle);
  return Object.assign(m, { handle });
}

const errorCode = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;

describe('Photos', () => {
  it('accepts avatar and cover keys only inside my own folder', async () => {
    const m = await person('pic');
    const other = await person('pic_other');
    const avatarKey = `users/${m.id}/avatar/${randomUUID()}.jpg`;
    const coverKey = `users/${m.id}/cover/${randomUUID()}.webp`;

    const ok = await m.call<Me>('PATCH', '/me', { avatarKey, coverKey });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.avatarUrl?.endsWith(`/${avatarKey}`), `avatarUrl ${ok.body.avatarUrl}`);
    assert.ok(ok.body.coverUrl?.endsWith(`/${coverKey}`), `coverUrl ${ok.body.coverUrl}`);
    const profile = await other.call<PublicProfile>('GET', `/users/${m.handle}`);
    assert.equal(profile.body.coverUrl, ok.body.coverUrl);

    for (const bad of [
      `users/${other.id}/avatar/x.jpg`,
      `users/${m.id}`,
      `users/${m.id}/../${other.id}/avatar/x.jpg`,
      `avatars/${m.id}/x.jpg`,
      `users/${m.id}/avatar/${'x'.repeat(300)}.jpg`,
    ]) {
      const res = await m.call('PATCH', '/me', { avatarKey: bad });
      assert.equal(res.status, 400, bad);
      assert.equal(errorCode(res), 'invalid_media_key');
    }
    assert.equal((await m.call('PATCH', '/me', { coverKey: `users/${other.id}/cover/x.jpg` })).status, 400);

    // Rejected updates change nothing; null removes a photo.
    const cleared = await m.call<Me>('PATCH', '/me', { coverKey: null });
    assert.equal(cleared.body.coverUrl, null);
    assert.equal(cleared.body.avatarUrl, ok.body.avatarUrl);
  });

  it('post photos must come from my own post folder', async () => {
    const m = await person('poster');
    const own = `users/${m.id}/post/${randomUUID()}.jpg`;
    const created = await m.call<Post>('POST', '/posts', { body: 'Morning walk', mediaKeys: [own], visibility: 'everyone' });
    assert.equal(created.status, 201);
    assert.equal(created.body.mediaUrls.length, 1);
    assert.ok(created.body.mediaUrls[0]!.endsWith(own));

    for (const bad of [`users/${m.id}/avatar/x.jpg`, `users/${randomUUID()}/post/x.jpg`]) {
      const res = await m.call('POST', '/posts', { body: 'x', mediaKeys: [bad] });
      assert.equal(res.status, 400);
      assert.equal(errorCode(res), 'invalid_media_key');
    }
    const tooMany = Array.from({ length: 11 }, () => `users/${m.id}/post/${randomUUID()}.jpg`);
    assert.equal((await m.call('POST', '/posts', { body: 'x', mediaKeys: tooMany })).status, 400);
  });

  it('storage lets a member write only to their own folder', async (t) => {
    const url = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
    const anon = process.env.E2E_SUPABASE_ANON_KEY;
    const service = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !anon || !service) return t.skip('Supabase keys not configured');
    const admin = { apikey: service, authorization: `Bearer ${service}` };
    const probe = await fetch(`${url}/storage/v1/bucket/media`, { headers: admin, signal: AbortSignal.timeout(3000) }).catch(
      () => null,
    );
    if (!probe?.ok) return t.skip('Supabase Storage (or the media bucket) is not reachable');

    const email = `${uniq('storage')}@test.fitcraft.app`;
    const password = `pw-${randomUUID()}`;
    const created = await fetch(`${url}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { ...admin, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    assert.equal(created.status, 200, await created.clone().text());
    const userId = ((await created.json()) as { id: string }).id;
    const ownKey = `users/${userId}/avatar/x.jpg`;
    try {
      const signIn = await fetch(`${url}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: anon, 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      assert.equal(signIn.status, 200);
      const token = ((await signIn.json()) as { access_token: string }).access_token;
      const asMember = { apikey: anon, authorization: `Bearer ${token}` };
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);
      const upload = (objectKey: string, headers: Record<string, string>, type = 'image/jpeg') =>
        fetch(`${url}/storage/v1/object/media/${objectKey}`, {
          method: 'POST',
          headers: { ...headers, 'content-type': type },
          body: jpeg,
        });

      const own = await upload(ownKey, asMember);
      assert.equal(own.status, 200, await own.clone().text());
      // Replacing (upsert) needs the select and update policies too.
      const replaced = await upload(ownKey, { ...asMember, 'x-upsert': 'true' });
      assert.equal(replaced.status, 200, await replaced.clone().text());
      assert.equal((await fetch(`${url}/storage/v1/object/public/media/${ownKey}`)).status, 200, 'public read');

      const foreign = await upload(`users/${randomUUID()}/avatar/x.jpg`, asMember);
      assert.ok(!foreign.ok, `upload into another member's folder must fail (got ${foreign.status})`);
      const outside = await upload(`public/${userId}/x.jpg`, asMember);
      assert.ok(!outside.ok, 'upload outside users/ must fail');
      const anonymous = await upload(`users/${userId}/avatar/y.jpg`, { apikey: anon, authorization: `Bearer ${anon}` });
      assert.ok(!anonymous.ok, 'anonymous upload must fail');
      const notImage = await upload(`users/${userId}/avatar/z.txt`, asMember, 'text/plain');
      assert.ok(!notImage.ok, 'non-image upload must fail');

      const removed = await fetch(`${url}/storage/v1/object/media/${ownKey}`, { method: 'DELETE', headers: asMember });
      assert.equal(removed.status, 200, await removed.clone().text());
      assert.notEqual((await fetch(`${url}/storage/v1/object/public/media/${ownKey}`)).status, 200, 'deleted');
    } finally {
      await fetch(`${url}/storage/v1/object/media`, {
        method: 'DELETE',
        headers: { ...admin, 'content-type': 'application/json' },
        body: JSON.stringify({ prefixes: [ownKey] }),
      }).catch(() => undefined);
      await fetch(`${url}/auth/v1/admin/users/${userId}`, { method: 'DELETE', headers: admin }).catch(() => undefined);
    }
  });
});

describe('Profiles', () => {
  it('counts only visible posts and shows follows-you and mutuals', async () => {
    const owner = await person('owner');
    const fan = await person('fan');
    const stranger = await person('stranger');
    const friend = await person('friend');
    await fan.call('POST', `/users/${owner.id}/follow`);
    await owner.call('POST', `/users/${fan.id}/follow`);
    // The stranger follows friend, who follows owner: friend is a mutual for the stranger.
    await stranger.call('POST', `/users/${friend.id}/follow`);
    await friend.call('POST', `/users/${owner.id}/follow`);
    for (const visibility of ['everyone', 'followers', 'only_me']) {
      await owner.call('POST', '/posts', { body: `A ${visibility} post`, visibility });
    }

    const byStranger = await stranger.call<PublicProfile>('GET', `/users/${owner.handle}`);
    assert.equal(byStranger.body.postCount, 1);
    assert.equal(byStranger.body.followsYou, false);
    assert.deepEqual(
      byStranger.body.mutuals.map((u) => u.id),
      [friend.id],
    );
    const byFan = await fan.call<PublicProfile>('GET', `/users/${owner.handle}`);
    assert.equal(byFan.body.postCount, 2);
    assert.equal(byFan.body.followsYou, true);
    assert.deepEqual(byFan.body.mutuals, []);
    const self = await owner.call<PublicProfile>('GET', `/users/${owner.handle}`);
    assert.equal(self.body.postCount, 3);
    assert.equal(self.body.followStatus, null);

    const strangerPosts = await stranger.call<Page<Post>>('GET', `/users/${owner.id}/posts`);
    assert.deepEqual(
      strangerPosts.body.items.map((p) => p.visibility),
      ['everyone'],
    );
    const fanPosts = await fan.call<Page<Post>>('GET', `/users/${owner.id}/posts?limit=1`);
    assert.equal(fanPosts.body.items.length, 1);
    assert.ok(fanPosts.body.nextCursor);
    const fanPage2 = await fan.call<Page<Post>>('GET', `/users/${owner.id}/posts?limit=1&cursor=${fanPosts.body.nextCursor}`);
    assert.equal(fanPage2.body.items.length, 1);
    assert.notEqual(fanPage2.body.items[0]!.id, fanPosts.body.items[0]!.id);
    assert.equal((await owner.call<Page<Post>>('GET', `/users/${owner.id}/posts`)).body.items.length, 3);

    // A private account shows nothing to non-followers; blocked or unknown members are 404.
    await owner.call('PATCH', '/me', { isPrivate: true });
    assert.equal((await stranger.call<Page<Post>>('GET', `/users/${owner.id}/posts`)).body.items.length, 0);
    assert.equal((await stranger.call<PublicProfile>('GET', `/users/${owner.handle}`)).body.postCount, 0);
    await owner.call('POST', `/users/${stranger.id}/block`);
    assert.equal((await stranger.call('GET', `/users/${owner.id}/posts`)).status, 404);
    assert.equal((await stranger.call('GET', `/users/${randomUUID()}/posts`)).status, 404);
  });
});

describe('Followers', () => {
  it('lists accepted followers and following, newest first, hiding blocked and suspended members', async () => {
    const star = await person('star');
    const f1 = await person('f1');
    const f2 = await person('f2');
    const f3 = await person('f3');
    const viewer = await person('viewer');
    await f1.call('POST', `/users/${star.id}/follow`);
    await f2.call('POST', `/users/${star.id}/follow`);
    await f3.call('POST', `/users/${star.id}/follow`);
    await viewer.call('POST', `/users/${star.id}/follow`);
    await star.call('POST', `/users/${f1.id}/follow`);
    await viewer.call('POST', `/users/${f1.id}/follow`);
    await f1.call('POST', `/users/${viewer.id}/follow`);

    const list = await viewer.call<Page<FollowEntry>>('GET', `/users/${star.id}/followers`);
    assert.equal(list.status, 200);
    assert.deepEqual(
      list.body.items.map((u) => u.id),
      [viewer.id, f3.id, f2.id, f1.id],
    );
    const [me, third, , first] = list.body.items;
    assert.equal(me!.followStatus, null);
    assert.equal(third!.followStatus, 'none');
    assert.equal(third!.followsYou, false);
    assert.equal(first!.followStatus, 'following');
    assert.equal(first!.followsYou, true);
    assert.ok('bio' in first!);

    const p1 = await viewer.call<Page<FollowEntry>>('GET', `/users/${star.id}/followers?limit=2`);
    assert.equal(p1.body.items.length, 2);
    const p2 = await viewer.call<Page<FollowEntry>>('GET', `/users/${star.id}/followers?limit=2&cursor=${p1.body.nextCursor}`);
    assert.deepEqual(
      p2.body.items.map((u) => u.id),
      [f2.id, f1.id],
    );
    assert.equal(p2.body.nextCursor, null);

    const following = await viewer.call<Page<FollowEntry>>('GET', `/users/${star.id}/following`);
    assert.deepEqual(
      following.body.items.map((u) => u.id),
      [f1.id],
    );
    assert.equal((await viewer.call('GET', `/users/${star.id}/followers?limit=51`)).status, 400);

    // Blocked (either way) and suspended members drop out of the list.
    await f2.call('POST', `/users/${viewer.id}/block`);
    await db.update(users).set({ suspendedAt: new Date() }).where(eq(users.id, f3.id));
    const filtered = await viewer.call<Page<FollowEntry>>('GET', `/users/${star.id}/followers`);
    assert.deepEqual(
      filtered.body.items.map((u) => u.id),
      [viewer.id, f1.id],
    );
    assert.equal((await f2.call('GET', `/users/${viewer.id}/followers`)).status, 404);
  });

  it('a private account’s lists are for accepted followers only', async () => {
    const priv = await person('priv');
    const fan = await person('privfan');
    const outsider = await person('outsider');
    await priv.call('PATCH', '/me', { isPrivate: true });
    await fan.call('POST', `/users/${priv.id}/follow`);

    for (const path of ['followers', 'following']) {
      const res = await outsider.call('GET', `/users/${priv.id}/${path}`);
      assert.equal(res.status, 403);
      assert.equal(errorCode(res), 'private_profile');
    }
    // Pending requests never appear in the list, even to the owner.
    assert.deepEqual((await priv.call<Page<FollowEntry>>('GET', `/users/${priv.id}/followers`)).body.items, []);
    assert.equal((await fan.call('GET', `/users/${priv.id}/followers`)).status, 403);

    await priv.call('POST', `/me/follow-requests/${fan.id}/accept`);
    const seen = await fan.call<Page<FollowEntry>>('GET', `/users/${priv.id}/followers`);
    assert.equal(seen.status, 200);
    assert.deepEqual(
      seen.body.items.map((u) => u.id),
      [fan.id],
    );
  });
});

describe('Follow requests', () => {
  it('accept, decline and remove follower, without duplicate request notices', async () => {
    const priv = await person('locked');
    const r1 = await person('req1');
    const r2 = await person('req2');
    await priv.call('PATCH', '/me', { isPrivate: true });

    // Asking twice, withdrawing and asking again leaves a single request notice.
    assert.equal((await r1.call<{ status: string }>('POST', `/users/${priv.id}/follow`)).body.status, 'pending');
    await r1.call('POST', `/users/${priv.id}/follow`);
    assert.equal((await r1.call('DELETE', `/users/${priv.id}/follow`)).status, 204);
    await r1.call('POST', `/users/${priv.id}/follow`);
    await r2.call('POST', `/users/${priv.id}/follow`);
    const notes = await priv.call<Page<Notification>>('GET', '/notifications?limit=50');
    const fromR1 = notes.body.items.filter((n) => n.kind === 'follow_request' && n.actor?.id === r1.id);
    assert.equal(fromR1.length, 1);

    const requests = await priv.call<Page<FollowRequest>>('GET', '/me/follow-requests');
    assert.deepEqual(
      requests.body.items.map((r) => r.id),
      [r2.id, r1.id],
    );
    assert.ok(!Number.isNaN(Date.parse(requests.body.items[0]!.requestedAt)));
    assert.equal((await r1.call<Page<FollowRequest>>('GET', '/me/follow-requests')).body.items.length, 0);

    // Accept: following, and the requester is told.
    assert.equal((await priv.call('POST', `/me/follow-requests/${r1.id}/accept`)).status, 204);
    assert.equal((await priv.call('POST', `/me/follow-requests/${r1.id}/accept`)).status, 404);
    assert.equal((await r1.call<PublicProfile>('GET', `/users/${priv.handle}`)).body.followStatus, 'following');
    const told = await r1.call<Page<Notification>>('GET', '/notifications');
    const accepted = told.body.items.find((n) => n.kind === 'follow_accepted');
    assert.ok(accepted, 'requester gets follow_accepted');
    assert.equal(accepted.actor?.id, priv.id);
    assert.equal(accepted.actor?.handle, priv.handle);
    assert.equal(accepted.read, false);
    assert.ok(!Number.isNaN(Date.parse(accepted.createdAt)));
    const handled = (await priv.call<Page<Notification>>('GET', '/notifications?limit=50')).body.items.find(
      (n) => n.kind === 'follow_request' && n.actor?.id === r1.id,
    );
    assert.equal(handled?.read, true);

    // Decline: no relationship and no lingering request.
    assert.equal((await priv.call('DELETE', `/me/follow-requests/${r2.id}`)).status, 204);
    assert.equal((await r2.call<PublicProfile>('GET', `/users/${priv.handle}`)).body.followStatus, 'none');
    assert.equal((await priv.call<Page<FollowRequest>>('GET', '/me/follow-requests')).body.items.length, 0);

    // Remove follower: they lose access.
    assert.equal((await priv.call<PublicProfile>('GET', `/users/${priv.handle}`)).body.followerCount, 1);
    assert.equal((await priv.call('DELETE', `/me/followers/${r1.id}`)).status, 204);
    const removed = await r1.call<PublicProfile>('GET', `/users/${priv.handle}`);
    assert.equal(removed.body.followStatus, 'none');
    assert.equal(removed.body.canViewActivity, false);
    assert.equal((await priv.call<PublicProfile>('GET', `/users/${priv.handle}`)).body.followerCount, 0);
  });
});

describe('Blocks', () => {
  it('lists blocked members and unblocks', async () => {
    const m = await person('blocker');
    const pest = await person('pest');
    await m.call('POST', `/users/${pest.id}/block`);
    const blocked = await m.call<UserSummary[]>('GET', '/me/blocks');
    assert.deepEqual(
      blocked.body.map((u) => u.id),
      [pest.id],
    );
    assert.equal((await pest.call('GET', `/users/${m.handle}`)).status, 404);

    assert.equal((await m.call('DELETE', `/users/${pest.id}/block`)).status, 204);
    assert.deepEqual((await m.call<UserSummary[]>('GET', '/me/blocks')).body, []);
    assert.equal((await pest.call('GET', `/users/${m.handle}`)).status, 200);
    assert.equal((await m.call('DELETE', `/users/${pest.id}/block`)).status, 204, 'unblock is idempotent');
  });
});

describe('Suggested people', () => {
  it('suggests friends of friends and leaves out everyone who should not appear', async () => {
    const viewer = await person('sugg');
    const hub = await person('hub');
    const good = await person('good');
    const followed = await person('followed');
    const pending = await person('pending');
    const blocked = await person('blocked');
    const blocker = await person('blocker');
    const suspended = await person('suspended');
    const deleted = await person('deleted');
    const fresh = await member(app);
    await fresh.call('GET', '/me'); // exists, never onboarded

    await viewer.call('POST', `/users/${hub.id}/follow`);
    for (const m of [good, followed, pending, blocked, blocker, suspended, deleted, fresh, viewer]) {
      await hub.call('POST', `/users/${m.id}/follow`);
    }
    await viewer.call('POST', `/users/${followed.id}/follow`);
    await pending.call('PATCH', '/me', { isPrivate: true });
    await viewer.call('POST', `/users/${pending.id}/follow`);
    await viewer.call('POST', `/users/${blocked.id}/block`);
    await blocker.call('POST', `/users/${viewer.id}/block`);
    await db.update(users).set({ suspendedAt: new Date() }).where(eq(users.id, suspended.id));
    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, deleted.id));

    const res = await viewer.call<SuggestedPerson[]>('GET', '/people/suggested?limit=20');
    assert.equal(res.status, 200);
    const ids = res.body.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length, 'no duplicates');
    const top = res.body[0]!;
    assert.equal(top.id, good.id);
    assert.equal(top.reason, 'followed_by');
    assert.equal(top.reasonText, `Followed by ${hub.handle}`);
    assert.equal(top.followStatus, 'none');
    const excluded = { viewer, hub, followed, pending, blocked, blocker, suspended, deleted, fresh };
    for (const [label, m] of Object.entries(excluded)) {
      assert.ok(!ids.includes(m.id), `${label} must not be suggested`);
    }
    assert.ok(res.body.every((p) => ['club', 'followed_by', 'expert', 'active'].includes(p.reason) && p.reasonText));
    assert.ok((await viewer.call<SuggestedPerson[]>('GET', '/people/suggested')).body.length <= 10);
    assert.equal((await viewer.call('GET', '/people/suggested?limit=21')).status, 400);
  });

  it('suggests club-mates first, naming the club', async () => {
    const club = await testClub();
    try {
      const viewer = await person('clubsugg');
      const mate = await person('mate');
      for (const m of [mate, viewer]) await m.call('POST', `/clubs/${club.slug}/join`, { timeZone: 'Asia/Kolkata' });
      const res = await viewer.call<SuggestedPerson[]>('GET', '/people/suggested');
      assert.equal(res.body[0]?.id, mate.id);
      assert.equal(res.body[0]?.reason, 'club');
      assert.equal(res.body[0]?.reasonText, 'In E2E Consistency Club');
    } finally {
      await club.drop();
    }
  });
});

/** A throwaway published club with a 10-day programme; `drop` removes it. */
async function testClub() {
  const [program] = await db
    .insert(programs)
    .values({ title: 'Test programme', description: 'e2e', durationDays: 10, rulesVersion: 'e2e', state: 'published' })
    .returning();
  const tasks = await db
    .insert(programTasks)
    .values(
      Array.from({ length: 10 }, (_, i) => ({
        programId: program!.id,
        programVersion: 1,
        dayIndex: i + 1,
        title: `Day ${i + 1}`,
        body: 'Check in',
        taskType: 'habit',
      })),
    )
    .returning();
  const slug = uniq('e2e-club').replace(/_/g, '-');
  const [club] = await db
    .insert(clubs)
    .values({ slug, name: 'E2E Consistency Club', description: 'e2e', programId: program!.id, state: 'published' })
    .returning();
  return {
    slug,
    tasks: tasks.sort((x, y) => x.dayIndex - y.dayIndex),
    drop: async () => {
      await db.delete(clubs).where(eq(clubs.id, club!.id));
      await db.delete(programs).where(eq(programs.id, program!.id));
    },
  };
}

describe('Club members and board', () => {
  it('lists active members and ranks them by days checked in, respecting blocks', async () => {
    const club = await testClub();
    try {
      const tz = 'Asia/Kolkata';
      const m1 = await person('club1');
      const m2 = await person('club2');
      const m3 = await person('club3');
      const m4 = await person('club4');
      const quitter = await person('quitter');
      const viewer = await person('clubviewer');
      const joined: Record<string, string> = {};
      for (const m of [m1, m2, m3, m4, quitter, viewer]) {
        const res = await m.call<EnrolmentToday>('POST', `/clubs/${club.slug}/join`, { timeZone: tz });
        assert.equal(res.status, 201);
        joined[m.id] = res.body.enrolmentId;
      }
      await quitter.call('POST', `/enrolments/${joined[quitter.id]}/leave`);
      const today = localDateOf(new Date(), tz);
      await db.update(enrolments).set({ startLocalDate: addDays(today, -9) }).where(eq(enrolments.id, joined[m1.id]!));

      // Check-ins on distinct local days; two on the same day count once.
      const noonIst = (daysAgo: number) => new Date(`${addDays(today, -daysAgo)}T06:30:00Z`);
      const give = (m: Member, daysAgo: number[]) =>
        db.insert(checkins).values(
          daysAgo.map((d, i) => ({
            enrolmentId: joined[m.id]!,
            taskId: club.tasks[i]!.id,
            dayIndex: i + 1,
            idempotencyKey: key(),
            completedAt: noonIst(d),
          })),
        );
      await give(m1, [5, 3, 3, 1]);
      await give(m2, [0]);
      await give(m3, [0, 1, 2, 3, 4]);
      await give(m4, [2]);
      await m3.call('POST', `/users/${viewer.id}/block`);

      const members = await viewer.call<Page<ClubMember>>('GET', `/clubs/${club.slug}/members`);
      assert.equal(members.status, 200);
      assert.deepEqual(
        members.body.items.map((x) => x.user.id),
        [viewer.id, m4.id, m2.id, m1.id],
      );
      const row1 = members.body.items.find((x) => x.user.id === m1.id)!;
      assert.equal(row1.dayIndex, 10);
      assert.equal(row1.checkinDays, 3);
      assert.equal(row1.followStatus, 'none');
      assert.ok(!Number.isNaN(Date.parse(row1.joinedAt)));
      assert.equal(members.body.items[0]!.followStatus, null);
      assert.equal(members.body.items[0]!.dayIndex, 1);
      const paged = await viewer.call<Page<ClubMember>>('GET', `/clubs/${club.slug}/members?limit=3`);
      const rest = await viewer.call<Page<ClubMember>>('GET', `/clubs/${club.slug}/members?limit=3&cursor=${paged.body.nextCursor}`);
      assert.deepEqual(
        rest.body.items.map((x) => x.user.id),
        [m1.id],
      );

      const board = await viewer.call<Board>('GET', `/clubs/${club.slug}/board`);
      assert.equal(board.status, 200);
      assert.deepEqual(
        board.body.entries.map((e) => [e.user.id, e.rank, e.days, e.isMe]),
        [
          [m1.id, 1, 3, false],
          [m2.id, 2, 1, false], // tied with m4; m2 joined first
          [m4.id, 3, 1, false],
          [viewer.id, 4, 0, true],
        ],
      );
      assert.deepEqual(board.body.me, board.body.entries[3]);
      assert.ok(board.body.note.length > 10);

      // A member the blocker has not blocked sees them on top.
      const other = await m2.call<Board>('GET', `/clubs/${club.slug}/board`);
      assert.deepEqual(
        other.body.entries.slice(0, 2).map((e) => [e.user.id, e.days]),
        [
          [m3.id, 5],
          [m1.id, 3],
        ],
      );
      assert.equal(other.body.me?.rank, 3);

      // Not a member: no own row.
      const outsider = await person('clubout');
      assert.equal((await outsider.call<Board>('GET', `/clubs/${club.slug}/board`)).body.me, null);
      assert.equal((await outsider.call('GET', '/clubs/no-such-club/board')).status, 404);
    } finally {
      await club.drop();
    }
  });
});

describe('Challenge board', () => {
  it('ranks entrants by qualifying days, matching their own progress', async () => {
    const now = Date.now();
    const slug = uniq('e2e-challenge').replace(/_/g, '-');
    const [challenge] = await db
      .insert(challenges)
      .values({
        slug,
        title: 'E2E walk challenge',
        description: 'e2e',
        kind: 'consistency',
        organiser: 'FitCraft',
        startsAt: new Date(now - 30 * 86_400_000),
        endsAt: new Date(now + 30 * 86_400_000),
        timeZone: 'Asia/Kolkata',
        rules: { qualifyingSports: ['walk'], qualifyingSources: ['manual', 'recorded'], minMinutes: 10, dailyCap: 1, targetDays: 20 },
        rulesVersion: 'e2e',
        state: 'published',
      })
      .returning();
    try {
      const c1 = await person('ch1');
      const c2 = await person('ch2');
      const c3 = await person('ch3');
      for (const m of [c1, c2, c3]) assert.equal((await m.call('POST', `/challenges/${slug}/join`)).status, 200);
      await db
        .update(challengeEntries)
        .set({ joinedAt: new Date(now - 10 * 86_400_000) })
        .where(eq(challengeEntries.challengeId, challenge!.id));

      const log = (m: Member, daysAgo: number, minutes: number, sport = 'walk') =>
        m.call('POST', '/activities', {
          idempotencyKey: key(),
          sport,
          source: 'manual',
          startedAt: new Date(now - daysAgo * 86_400_000 - 3_600_000).toISOString(),
          timeZone: 'Asia/Kolkata',
          elapsedSeconds: minutes * 60,
        });
      // c1: three qualifying days (two walks on one day count once), a too-short walk and the wrong sport.
      await log(c1, 1, 20);
      await log(c1, 1, 30);
      await log(c1, 2, 15);
      await log(c1, 4, 12);
      await log(c1, 5, 5);
      await log(c1, 6, 30, 'badminton');
      // c2: one qualifying day, and one from before joining.
      await log(c2, 3, 25);
      await log(c2, 20, 25);

      const progress = await c1.call<ChallengeSummary>('GET', `/challenges/${slug}`);
      assert.equal(progress.body.progress?.qualifyingDays, 3);

      const board = await c3.call<Board>('GET', `/challenges/${slug}/board`);
      assert.equal(board.status, 200);
      assert.deepEqual(
        board.body.entries.map((e) => [e.user.id, e.rank, e.days]),
        [
          [c1.id, 1, 3],
          [c2.id, 2, 1],
          [c3.id, 3, 0],
        ],
      );
      assert.equal(board.body.me?.rank, 3);
      assert.equal(board.body.me?.isMe, true);
      assert.ok(board.body.note.length > 10);

      await c2.call('POST', `/users/${c3.id}/block`);
      const filtered = await c3.call<Board>('GET', `/challenges/${slug}/board`);
      assert.deepEqual(
        filtered.body.entries.map((e) => [e.user.id, e.rank]),
        [
          [c1.id, 1],
          [c3.id, 2],
        ],
      );
      assert.equal((await c3.call('GET', '/challenges/no-such-challenge/board')).status, 404);
    } finally {
      await db.delete(challenges).where(eq(challenges.id, challenge!.id));
    }
  });
});

describe('Post reactions', () => {
  it('cheers toggle like kudos, and a post carrying a challenge can be taken from', async () => {
    const now = Date.now();
    const slug = uniq('e2e-post-challenge').replace(/_/g, '-');
    const [challenge] = await db
      .insert(challenges)
      .values({
        slug,
        title: 'E2E post challenge',
        description: 'e2e',
        kind: 'consistency',
        organiser: 'FitCraft',
        startsAt: new Date(now - 86_400_000),
        endsAt: new Date(now + 30 * 86_400_000),
        timeZone: 'Asia/Kolkata',
        rules: { qualifyingSports: ['walk'], qualifyingSources: ['manual'], minMinutes: 10, dailyCap: 1, targetDays: 10 },
        rulesVersion: 'e2e',
        state: 'published',
      })
      .returning();
    try {
      const author = await person('pr_author');
      const fan = await person('pr_fan');
      const post = await author.call<Post>('POST', '/posts', { body: 'Who is in?', visibility: 'everyone', linkedType: 'challenge', linkedId: challenge!.id });
      assert.equal(post.status, 201);
      assert.equal(post.body.challenge?.id, challenge!.id);
      assert.equal(post.body.challenge?.open, true);
      assert.equal(post.body.challenge?.hasTaken, false);
      assert.equal(post.body.cheerCount, 0);

      type Cheer = { cheerCount: number; hasCheered: boolean };
      const c1 = await fan.call<Cheer>('POST', `/posts/${post.body.id}/cheer`);
      const c2 = await fan.call<Cheer>('POST', `/posts/${post.body.id}/cheer`);
      assert.deepEqual(c1.body, { cheerCount: 1, hasCheered: true });
      assert.equal(c2.body.cheerCount, 1, 'double cheer is a no-op');
      const notes = await author.call<Page<Notification>>('GET', '/notifications');
      assert.ok(notes.body.items.some((n) => n.kind === 'cheer' && n.targetId === post.body.id));
      assert.deepEqual((await fan.call<Cheer>('DELETE', `/posts/${post.body.id}/cheer`)).body, { cheerCount: 0, hasCheered: false });

      type Taken = { takenCount: number; hasTaken: boolean };
      const t1 = await fan.call<Taken>('POST', `/posts/${post.body.id}/challenge`);
      assert.equal(t1.status, 200);
      assert.deepEqual(t1.body, { takenCount: 1, hasTaken: true });
      assert.deepEqual((await fan.call<Taken>('POST', `/posts/${post.body.id}/challenge`)).body, { takenCount: 1, hasTaken: true }, 'taking twice is a no-op');
      assert.equal((await fan.call<ChallengeSummary>('GET', `/challenges/${slug}`)).body.joined, true);

      // Someone who joined the challenge elsewhere is not counted for the post.
      await author.call('POST', `/challenges/${slug}/join`);
      assert.deepEqual((await author.call<Taken>('POST', `/posts/${post.body.id}/challenge`)).body, { takenCount: 1, hasTaken: true });

      const plain = await author.call<Post>('POST', '/posts', { body: 'No challenge here', visibility: 'everyone' });
      const none = await fan.call('POST', `/posts/${plain.body.id}/challenge`);
      assert.equal(none.status, 400);
      assert.equal(errorCode(none), 'no_challenge');

      await db.update(challenges).set({ endsAt: new Date(now - 1000) }).where(eq(challenges.id, challenge!.id));
      const late = await person('pr_late');
      const ended = await late.call('POST', `/posts/${post.body.id}/challenge`);
      assert.equal(ended.status, 400);
      assert.equal(errorCode(ended), 'challenge_ended');
      const seen = await late.call<Post>('GET', `/posts/${post.body.id}`);
      assert.equal(seen.body.challenge?.open, false);
      assert.equal(seen.body.challenge?.takenCount, 1);
      assert.equal(seen.body.challenge?.hasTaken, false);

      // A draft challenge cannot be linked.
      await db.update(challenges).set({ state: 'draft' }).where(eq(challenges.id, challenge!.id));
      const draft = await author.call('POST', '/posts', { body: 'x', linkedType: 'challenge', linkedId: challenge!.id });
      assert.equal(draft.status, 400);
      assert.equal(errorCode(draft), 'invalid_link');
    } finally {
      await db.delete(challenges).where(eq(challenges.id, challenge!.id));
    }
  });
});
