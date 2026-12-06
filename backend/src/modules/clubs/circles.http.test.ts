import type { CheckpointDetail, CircleCheckin, CircleDetail, ClubDetail, ClubsHome, ConversationDetail, EnrolmentToday, Win } from '@fitcraft/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { blocks, circleMembers, circles, conversationMembers, conversations } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { addFortyDayProgram, addMembership, insertClub, member, sampleMember, type Member } from '../../test-utils/clubs';
import { addUser } from '../../test-utils/pglite';

/**
 * Circles over HTTP: requests, approvals and declines, what only those inside
 * see (members, private check-ins, the chat in Share), capacity and limits,
 * blocks, and the demo behaviours of sample clubs (sample requests, approval
 * after 30 seconds, jumping ahead and sample expert notes).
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
const notificationsOf = async (m: Member) =>
  (await m.call<{ items: { kind: string; actor: { id: string } | null; targetType: string | null; targetId: string | null }[] }>('GET', '/notifications')).body.items;
const circleBody = (over: Record<string, unknown> = {}) => ({ name: 'Dawn Patrol', purpose: 'Early walkers keeping each other going.', capacity: 10, ...over });

type Tuple<N extends number, T, R extends T[] = []> = R['length'] extends N ? R : Tuple<N, T, [...R, T]>;

/** A community club with `n` members who joined through the API. */
async function clubWithMembers<N extends number>(n: N, o: { sample?: boolean } = {}) {
  const club = await insertClub(t.db, { kind: 'community', sample: o.sample });
  const people: Member[] = [];
  for (let i = 0; i < n; i++) {
    const m = await member(t);
    ok(await m.call('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201);
    people.push(m);
  }
  return { club, people: people as Tuple<N, Member> };
}

/** Moves a request back in time (the demo approves sample Circles' requests after 30 seconds). */
async function backdate(circleId: string, userId: string, ms = 31_000) {
  await t.db
    .update(circleMembers)
    .set({ requestedAt: new Date(Date.now() - ms) })
    .where(and(eq(circleMembers.circleId, circleId), eq(circleMembers.userId, userId)));
}

describe('Circles', () => {
  it('request, approve and decline; only those inside see the members, check-ins and the chat', async () => {
    const {
      club,
      people: [o, a, b, c],
    } = await clubWithMembers(4);
    const outsider = await member(t);
    const circle = ok(await o.call<CircleDetail>('POST', `/clubs/${club.slug}/circles`, circleBody()), 201);
    expect(circle).toMatchObject({ myStatus: 'organiser', memberCount: 1, capacity: 10, isFull: false, pendingRequests: 0, sample: false, requests: [], checkins: [], club: { slug: club.slug }, organiser: { id: o.id } });
    expect(circle.members!.map((m) => m.id)).toEqual([o.id]);
    expect(ok(await o.call<ConversationDetail>('GET', `/conversations/${circle.conversationId}`))).toMatchObject({ kind: 'circle', title: 'Dawn Patrol', myRole: 'owner' });

    expect(code(await outsider.call('POST', `/circles/${circle.id}/requests`, {}))).toBe('club_members_only');
    const asked = ok(await a.call<CircleDetail>('POST', `/circles/${circle.id}/requests`, { note: 'I walk at 6 most days.' }), 201);
    expect(asked).toMatchObject({ myStatus: 'pending', members: null, checkins: null, conversationId: null, requests: null, pendingRequests: 0 });
    expect(asked.requestedAt).toEqual(expect.any(String));
    // Asking again changes nothing.
    expect(ok(await a.call<CircleDetail>('POST', `/circles/${circle.id}/requests`, {}), 201).myStatus).toBe('pending');
    expect((await notificationsOf(o)).filter((n) => n.kind === 'circle_request')).toEqual([
      expect.objectContaining({ actor: expect.objectContaining({ id: a.id }), targetType: 'circle', targetId: circle.id }),
    ]);
    const seen = ok(await o.call<CircleDetail>('GET', `/circles/${circle.id}`));
    expect(seen.pendingRequests).toBe(1);
    expect(seen.requests).toEqual([expect.objectContaining({ user: expect.objectContaining({ id: a.id }), note: 'I walk at 6 most days.', sample: false })]);
    expect(ok(await a.call<ClubsHome>('GET', '/clubs/home')).circles).toEqual([expect.objectContaining({ status: 'Pending approval' })]);
    expect(ok(await o.call<ClubsHome>('GET', '/clubs/home'))).toMatchObject({ requestsToReview: 1, circles: [expect.objectContaining({ status: '1 request to review' })] });

    expect(code(await b.call('POST', `/circles/${circle.id}/requests/${a.id}/approve`))).toBe('organiser_only');
    expect(ok(await o.call<CircleDetail>('POST', `/circles/${circle.id}/requests/${a.id}/approve`))).toMatchObject({ memberCount: 2, pendingRequests: 0, requests: [] });
    expect((await notificationsOf(a)).filter((n) => n.kind === 'circle_approved')).toEqual([expect.objectContaining({ targetId: circle.id, actor: expect.objectContaining({ id: o.id }) })]);
    const inside = ok(await a.call<CircleDetail>('GET', `/circles/${circle.id}`));
    expect(inside).toMatchObject({ myStatus: 'member', conversationId: circle.conversationId, requests: null, requestedAt: null });
    expect(inside.members!.map((m) => m.id)).toEqual([o.id, a.id]);

    // The Circle's private chat is in Share, and who is in it follows the Circle.
    expect(ok(await a.call<{ items: { id: string; kind: string }[] }>('GET', '/conversations')).items).toContainEqual(expect.objectContaining({ id: circle.conversationId, kind: 'circle' }));
    ok(await a.call('POST', `/conversations/${circle.conversationId}/messages`, { kind: 'text', body: 'Hello, Circle', clientId: randomUUID() }), 201);
    expect(code(await o.call('POST', `/conversations/${circle.conversationId}/members`, { userIds: [b.id] }))).toBe('managed_chat');
    expect(code(await a.call('DELETE', `/conversations/${circle.conversationId}/members/me`))).toBe('managed_chat');
    expect(code(await o.call('PATCH', `/conversations/${circle.conversationId}`, { title: 'Renamed' }))).toBe('managed_chat');

    // Declined: nobody is notified, and the Circle stays private to them.
    ok(await b.call('POST', `/circles/${circle.id}/requests`, {}), 201);
    ok(await o.call('POST', `/circles/${circle.id}/requests/${b.id}/decline`));
    expect(ok(await b.call<CircleDetail>('GET', `/circles/${circle.id}`))).toMatchObject({ myStatus: 'declined', members: null });
    expect(code(await b.call('POST', `/circles/${circle.id}/requests`, {}))).toBe('circle_private');
    expect((await notificationsOf(b)).some((n) => n.kind.startsWith('circle'))).toBe(false);

    // A request can be withdrawn and asked again.
    ok(await c.call('POST', `/circles/${circle.id}/requests`, {}), 201);
    expect((await c.call('DELETE', `/circles/${circle.id}/requests/mine`)).status).toBe(204);
    expect(ok(await c.call<CircleDetail>('GET', `/circles/${circle.id}`)).myStatus).toBe('none');
    expect(ok(await c.call<CircleDetail>('POST', `/circles/${circle.id}/requests`, {}), 201).myStatus).toBe('pending');

    // The club page lists its Circles.
    expect(ok(await outsider.call<ClubDetail>('GET', `/clubs/${club.slug}`)).circles).toEqual([expect.objectContaining({ id: circle.id, memberCount: 2, myStatus: 'none' })]);
  });

  it('private check-ins with cheers; a removed member leaves the chat; the organiser closes the Circle', async () => {
    const {
      club,
      people: [o, a, c],
    } = await clubWithMembers(3);
    const circle = ok(await o.call<CircleDetail>('POST', `/clubs/${club.slug}/circles`, circleBody({ name: 'Lunch Walkers' })), 201);
    ok(await a.call('POST', `/circles/${circle.id}/requests`, {}), 201);
    ok(await o.call('POST', `/circles/${circle.id}/requests/${a.id}/approve`));

    const chk = ok(await a.call<CircleCheckin>('POST', `/circles/${circle.id}/checkins`, { body: 'Thirty minutes round the lake', minutes: 30 }), 201);
    expect(chk).toMatchObject({ mine: true, cheers: 0, cheeredByMe: false, minutes: 30, user: { id: a.id } });
    expect(code(await c.call('POST', `/circles/${circle.id}/checkins`, { body: 'Let me in' }))).toBe('not_in_circle');
    expect(ok(await c.call<CircleDetail>('GET', `/circles/${circle.id}`)).checkins).toBeNull();
    expect(ok(await o.call<CircleCheckin>('PUT', `/circles/${circle.id}/checkins/${chk.id}/cheer`, { on: true }))).toMatchObject({ cheers: 1, cheeredByMe: true, mine: false });
    expect(code(await a.call('PUT', `/circles/${circle.id}/checkins/${chk.id}/cheer`, { on: true }))).toBe('own_checkin');
    expect(ok(await o.call<CircleDetail>('GET', `/circles/${circle.id}`)).checkins).toEqual([expect.objectContaining({ id: chk.id, cheers: 1, cheeredByMe: true })]);
    // Never on the public feed.
    expect(ok(await o.call<{ items: { body: string }[] }>('GET', '/feed?tab=for_you')).items.some((p) => p.body.includes('round the lake'))).toBe(false);
    expect((await o.call('DELETE', `/circles/${circle.id}/checkins/${chk.id}`)).status).toBe(403);

    expect(code(await o.call('POST', `/circles/${circle.id}/leave`))).toBe('organiser_cannot_leave');
    expect(code(await o.call('DELETE', `/clubs/${club.slug}/membership`))).toBe('organiser_of_circle');

    expect((await o.call('DELETE', `/circles/${circle.id}/members/${a.id}`)).status).toBe(204);
    expect((await a.call('GET', `/conversations/${circle.conversationId}`)).status).toBe(404);
    expect(ok(await a.call<CircleDetail>('GET', `/circles/${circle.id}`))).toMatchObject({ myStatus: 'declined', conversationId: null });
    expect(code(await a.call('POST', `/circles/${circle.id}/requests`, {}))).toBe('circle_private');
    expect((await a.call('DELETE', `/circles/${circle.id}/checkins/${chk.id}`)).status).toBe(204);

    // Leaving the club leaves its Circles (and their chats) too.
    ok(await c.call('POST', `/circles/${circle.id}/requests`, {}), 201);
    ok(await o.call('POST', `/circles/${circle.id}/requests/${c.id}/approve`));
    expect((await c.call('GET', `/conversations/${circle.conversationId}`)).status).toBe(200);
    expect((await c.call('DELETE', `/clubs/${club.slug}/membership`)).status).toBe(204);
    expect(ok(await c.call<CircleDetail>('GET', `/circles/${circle.id}`)).myStatus).toBe('none');
    expect((await c.call('GET', `/conversations/${circle.conversationId}`)).status).toBe(404);

    expect((await o.call('DELETE', `/circles/${circle.id}`)).status).toBe(204);
    expect((await o.call('GET', `/circles/${circle.id}`)).status).toBe(404);
    expect((await o.call('GET', `/conversations/${circle.conversationId}`)).status).toBe(404);
    expect((await o.call('DELETE', `/clubs/${club.slug}/membership`)).status).toBe(204);
  });

  it('a full Circle takes no requests or approvals; a member organises three active Circles at most', async () => {
    const {
      club,
      people: [o, a, b],
    } = await clubWithMembers(3);
    const circle = ok(await o.call<CircleDetail>('POST', `/clubs/${club.slug}/circles`, circleBody({ name: 'Ten Strong' })), 201);
    ok(await a.call('POST', `/circles/${circle.id}/requests`, {}), 201);
    for (let i = 0; i < 9; i++) {
      const id = await addUser(t.db);
      await t.db.insert(circleMembers).values({ circleId: circle.id, userId: id, status: 'approved', decidedAt: new Date() });
    }
    expect(ok(await b.call<CircleDetail>('GET', `/circles/${circle.id}`))).toMatchObject({ memberCount: 10, isFull: true });
    expect(code(await b.call('POST', `/circles/${circle.id}/requests`, {}))).toBe('circle_full');
    expect(code(await o.call('POST', `/circles/${circle.id}/requests/${a.id}/approve`))).toBe('circle_full');

    ok(await o.call('POST', `/clubs/${club.slug}/circles`, circleBody({ name: 'Second One' })), 201);
    ok(await o.call('POST', `/clubs/${club.slug}/circles`, circleBody({ name: 'Third One' })), 201);
    expect(code(await o.call('POST', `/clubs/${club.slug}/circles`, circleBody({ name: 'Fourth One' })))).toBe('circle_limit');
    expect(code(await (await member(t)).call('POST', `/clubs/${club.slug}/circles`, circleBody()))).toBe('club_members_only');
    // Capacity is 10–20, the organiser included.
    expect((await a.call('POST', `/clubs/${club.slug}/circles`, circleBody({ capacity: 9 }))).status).toBe(400);
    expect((await a.call('POST', `/clubs/${club.slug}/circles`, circleBody({ capacity: 21 }))).status).toBe(400);
  });

  it("blocks: the organiser's Circle is hidden from someone they blocked, and blocked people are left out of lists", async () => {
    const {
      club,
      people: [o, a, b],
    } = await clubWithMembers(3);
    const circle = ok(await o.call<CircleDetail>('POST', `/clubs/${club.slug}/circles`, circleBody({ name: 'Quiet Ones' })), 201);
    ok(await a.call('POST', `/circles/${circle.id}/requests`, {}), 201);
    ok(await o.call('POST', `/circles/${circle.id}/requests/${a.id}/approve`));
    await t.db.insert(blocks).values({ blockerId: o.id, blockedId: b.id });
    expect((await b.call('GET', `/circles/${circle.id}`)).status).toBe(404);
    expect((await b.call('POST', `/circles/${circle.id}/requests`, {})).status).toBe(404);
    expect(ok(await b.call<ClubDetail>('GET', `/clubs/${club.slug}`)).circles).toEqual([]);
    // Inside, a member who blocked another no longer sees them in the list.
    await t.db.insert(blocks).values({ blockerId: a.id, blockedId: o.id });
    expect(ok(await o.call<CircleDetail>('GET', `/circles/${circle.id}`)).members!.map((m) => m.id)).toEqual([o.id]);
  });
});

describe('demo behaviours (sample clubs only)', () => {
  it('a Circle created in a sample club gets three sample requests; a real club gets none', async () => {
    const club = await insertClub(t.db, { kind: 'community', sample: true });
    const samples = await Promise.all(['Asha', 'Bilal', 'Chitra', 'Dev'].map((n) => sampleMember(t.db, `${n} Sample`)));
    for (const id of samples) await addMembership(t.db, club.id, id);
    const r = await member(t);
    ok(await r.call('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201);
    const mine = ok(await r.call<CircleDetail>('POST', `/clubs/${club.slug}/circles`, circleBody({ name: 'Sample Crew' })), 201);
    expect(mine).toMatchObject({ sample: true, pendingRequests: 3 });
    expect(mine.requests).toHaveLength(3);
    expect(mine.requests!.every((q) => q.sample && !!q.note && samples.includes(q.user.id))).toBe(true);
    // Approving one works like any other request; sample members are never notified.
    const first = mine.requests![0]!.user.id;
    expect(ok(await r.call<CircleDetail>('POST', `/circles/${mine.id}/requests/${first}/approve`))).toMatchObject({ memberCount: 2, pendingRequests: 2 });

    const real = await insertClub(t.db, { kind: 'community' });
    await addMembership(t.db, real.id, samples[0]!);
    ok(await r.call('POST', `/clubs/${real.slug}/membership`, { timeZone: TZ }), 201);
    expect(ok(await r.call<CircleDetail>('POST', `/clubs/${real.slug}/circles`, circleBody({ name: 'Real Crew' })), 201)).toMatchObject({ sample: false, requests: [], pendingRequests: 0 });
  });

  it("a sample member's Circle in a sample club approves a request 30 seconds after it was sent; never in a real club", async () => {
    const club = await insertClub(t.db, { kind: 'community', sample: true });
    const organiser = await sampleMember(t.db, 'Ananya Sample');
    await addMembership(t.db, club.id, organiser);
    const sampleCircle = async (clubId: string) => {
      const [conv] = await t.db.insert(conversations).values({ kind: 'circle', title: 'Cubbon Park 6 am', createdBy: organiser }).returning();
      await t.db.insert(conversationMembers).values({ conversationId: conv!.id, userId: organiser, role: 'owner' });
      const [c] = await t.db
        .insert(circles)
        .values({ clubId, name: 'Cubbon Park 6 am', purpose: 'Early walkers.', capacity: 12, organiserId: organiser, conversationId: conv!.id, isDemo: true })
        .returning();
      await t.db.insert(circleMembers).values({ circleId: c!.id, userId: organiser, role: 'organiser', status: 'approved', decidedAt: new Date() });
      return c!;
    };
    const sc = await sampleCircle(club.id);

    const q = await member(t);
    ok(await q.call('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201);
    expect(ok(await q.call<CircleDetail>('POST', `/circles/${sc.id}/requests`, {}), 201).myStatus).toBe('pending');
    expect(ok(await q.call<CircleDetail>('GET', `/circles/${sc.id}`)).myStatus).toBe('pending');
    await backdate(sc.id, q.id);
    const approved = ok(await q.call<CircleDetail>('GET', `/circles/${sc.id}`));
    expect(approved).toMatchObject({ myStatus: 'member', conversationId: sc.conversationId });
    expect((await q.call('GET', `/conversations/${sc.conversationId}`)).status).toBe(200);
    expect((await notificationsOf(q)).some((n) => n.kind === 'circle_approved' && n.targetId === sc.id)).toBe(true);

    // Clubs home also settles it.
    const q2 = await member(t);
    ok(await q2.call('POST', `/clubs/${club.slug}/membership`, { timeZone: TZ }), 201);
    ok(await q2.call('POST', `/circles/${sc.id}/requests`, {}), 201);
    await backdate(sc.id, q2.id);
    expect(ok(await q2.call<ClubsHome>('GET', '/clubs/home')).circles).toEqual([expect.objectContaining({ status: 'Open Circle', circle: expect.objectContaining({ myStatus: 'member' }) })]);

    // A real club never approves by itself, even when a sample member organises the Circle.
    const real = await insertClub(t.db, { kind: 'community' });
    await addMembership(t.db, real.id, organiser);
    const rc = await sampleCircle(real.id);
    ok(await q.call('POST', `/clubs/${real.slug}/membership`, { timeZone: TZ }), 201);
    ok(await q.call('POST', `/circles/${rc.id}/requests`, {}), 201);
    await backdate(rc.id, q.id, 120_000);
    expect(ok(await q.call<CircleDetail>('GET', `/circles/${rc.id}`)).myStatus).toBe('pending');
  });

  it('jumping ahead works only in sample clubs, where the sample expert answers premium checkpoints', async () => {
    const realExpert = await member(t, { expert: 'verified' });
    const realClub = ok(
      await realExpert.call<ClubDetail>('POST', '/clubs', {
        kind: 'expert',
        name: 'Real Strength',
        goal: 'Lift safely, three times a week',
        description: 'An expert-led strength club for the tests.',
        forWho: 'Beginners who want to lift.',
        includes: ['Program reviews'],
      }),
      201,
    );
    const r = await member(t, { premium: true, name: 'Riya Kapoor' });
    const re = ok(await r.call<EnrolmentToday>('POST', `/clubs/${realClub.slug}/enrol`, { timeZone: TZ, consent: true }), 201);
    expect(re.canJumpAhead).toBe(false);
    expect(code(await r.call('POST', `/enrolments/${re.enrolmentId}/jump`))).toBe('not_sample');
    // A real club has no sample notes.
    expect(ok(await r.call<CheckpointDetail>('PUT', `/enrolments/${re.enrolmentId}/checkpoints/0`, { day: 0, activeMinutes: 20, steps: 5000, energy: 3 })).expertNote).toBeNull();

    const coach = await sampleMember(t.db, 'Sara Thomas', { expert: 'fitness_coach' });
    const club = await insertClub(t.db, { kind: 'transformation', programId, organiserId: coach, sample: true, cohorts: [{ startsIn: 5 }] });
    const e = ok(await r.call<EnrolmentToday>('POST', `/clubs/${club.slug}/enrol`, { timeZone: TZ, consent: true }), 201);
    expect(e).toMatchObject({ sample: true, dayIndex: 0, startsInDays: 5, canJumpAhead: true });
    const d0 = ok(await r.call<CheckpointDetail>('PUT', `/enrolments/${e.enrolmentId}/checkpoints/0`, { day: 0, activeMinutes: 25, steps: 6200, energy: 3, weightKg: 81 }));
    expect(d0).toMatchObject({ reviewer: { id: coach }, expertNote: { sample: true, author: { id: coach } } });
    expect(d0.expertNote!.body).toContain('Thanks for setting your baseline, Riya.');
    expect(d0.expertNote!.body).not.toContain('81');
    expect((await notificationsOf(r)).some((n) => n.kind === 'club_note')).toBe(false);

    const days: number[] = [];
    let today = e;
    while (today.canJumpAhead) {
      today = ok(await r.call<EnrolmentToday>('POST', `/enrolments/${e.enrolmentId}/jump`));
      days.push(today.dayIndex);
    }
    expect(days).toEqual([1, 10, 20, 40]);
    expect(today.nextMilestone).toBe(40);
    expect(code(await r.call('POST', `/enrolments/${e.enrolmentId}/jump`))).toBe('jump_unavailable');

    const d40 = ok(await r.call<CheckpointDetail>('PUT', `/enrolments/${e.enrolmentId}/checkpoints/40`, { day: 40, activeMinutes: 35, steps: 7000, energy: 4 }));
    expect(d40.comparison?.find((x) => x.key === 'activeMinutes')).toMatchObject({ day0: 25, day40: 35 });
    expect(d40.expertNote?.body).toContain('Active minutes went from 25 to 35 a day.');
    expect(ok(await r.call<Win[]>('GET', '/me/wins'))).toContainEqual(expect.objectContaining({ kind: 'club', title: '40-Day Transformation Finisher', refId: e.enrolmentId, result: 'Checked in 0 of 40 days' }));
  });
});
