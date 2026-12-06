import { addDays, type CircleDetail, type ClubDetail, type ClubsDiscover, type ExpertHome, type ExpertMemberDetail, type ExpertMemberRow, type ProgramDetail } from '@fitcraft/shared';
import { and, eq, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { circleMembers, circles, clubCheckpoints, clubCohorts, clubs, clubSessions, conversations, enrolments, experts, users } from '../../db/schema';
import { seedDemoCommunity } from '../../db/seed/demo';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { addFortyDayProgram, member, todayIn } from '../../test-utils/clubs';

/**
 * The demo seed's sample clubs, run twice against the in-memory database (as
 * re-running the seed would), then read through the API like the app does.
 */

const TZ = 'Asia/Kolkata';
let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
  // The base seed's published 40-day program.
  await addFortyDayProgram(t.db);
  // Never upload photos from a test.
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await seedDemoCommunity(t.db);
  await seedDemoCommunity(t.db);
  log.mockRestore();
}, 120_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}

describe('demo seed: sample clubs', () => {
  it('creates sample experts, clubs, cohorts, sessions and Circles, and replaces them cleanly when run again', async () => {
    const sample = await t.db.select().from(clubs).where(eq(clubs.isDemo, true));
    expect(sample.map((c) => c.slug).sort()).toEqual(['40-day-transformation', 'bengaluru-morning-walkers', 'morning-yoga-flow', 'mumbai-sea-face-runners', 'strength-foundations']);
    expect(sample.find((c) => c.slug === 'bengaluru-morning-walkers')).toMatchObject({ kind: 'community', city: 'Bengaluru', organiserId: null, memberCount: 8 });
    expect(sample.find((c) => c.slug === '40-day-transformation')).toMatchObject({ kind: 'transformation', accessTier: 'paid' });

    const sampleExperts = await t.db
      .select({ handle: users.handle, name: users.displayName, isDemo: users.isDemo, listed: experts.isListed })
      .from(experts)
      .innerJoin(users, eq(users.id, experts.userId));
    // The three club experts, plus the two YogaCraft and GymCraft sample teachers (demo-crafts.ts).
    expect(sampleExperts.map((x) => x.handle).sort()).toEqual(['coach.aditi', 'coach.arjun', 'coach.sara', 'yoga.ananya', 'yoga.nikhil']);
    expect(sampleExperts.every((x) => x.isDemo && !x.listed && !x.name.startsWith('Dr'))).toBe(true);

    const forty = sample.find((c) => c.slug === '40-day-transformation')!;
    const cohorts = await t.db.select().from(clubCohorts).where(eq(clubCohorts.clubId, forty.id));
    expect(cohorts.map((c) => c.startsOn).sort()).toEqual([addDays(todayIn(TZ), -12), addDays(todayIn(TZ), 12)]);

    const sessions = await t.db.select().from(clubSessions);
    expect(sessions).toHaveLength(9);
    expect(sessions.every((s) => s.isDemo && s.meetingUrl.startsWith('https://meet.jit.si/FitCraftDemo-') && s.startsAt.getTime() > Date.now())).toBe(true);
    expect([...new Set(sessions.map((s) => s.access))].sort()).toEqual(['everyone', 'members', 'premium']);

    const sampleCircles = await t.db.select().from(circles);
    expect(sampleCircles).toHaveLength(2);
    expect((await t.db.select().from(conversations).where(eq(conversations.kind, 'circle'))).length).toBe(2);
    for (const c of sampleCircles) {
      const approved = await t.db
        .select()
        .from(circleMembers)
        .where(and(eq(circleMembers.circleId, c.id), eq(circleMembers.status, 'approved')));
      expect(approved.length - 1).toBeGreaterThanOrEqual(5);
      expect(approved.length - 1).toBeLessThanOrEqual(7);
    }

    // Sample expert notes never mention weight.
    const notes = await t.db.select({ body: clubCheckpoints.noteBody, sample: clubCheckpoints.noteSample }).from(clubCheckpoints).where(isNotNull(clubCheckpoints.noteBody));
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((n) => n.sample && !/weight|kg/i.test(n.body!))).toBe(true);
    expect((await t.db.select().from(enrolments).where(eq(enrolments.clubId, forty.id))).length).toBe(6);
  });

  it('reads through the API: Discover, the 40-day program, Circles and Expert view (sample members only)', async () => {
    const m = await member(t);
    const d = ok(await m.call<ClubsDiscover>('GET', '/clubs/discover'));
    expect(d.featured).toMatchObject({ slug: '40-day-transformation', sample: true, access: 'free_premium', organiser: { kind: 'expert', title: 'Fitness coach' }, nextCohort: { startsInDays: 12 } });
    expect(d.sessions.length).toBeGreaterThan(0);
    // The current cohort started 12 days ago and no longer takes enrolments; the next one does.
    expect(ok(await m.call<ProgramDetail>('GET', '/clubs/40-day-transformation/program')).cohorts.map((c) => c.startsInDays)).toEqual([12]);

    const walkers = ok(await m.call<ClubDetail>('GET', '/clubs/bengaluru-morning-walkers'));
    expect(walkers).toMatchObject({ sample: true, organiser: { kind: 'fitcraft' }, memberCount: 8 });
    expect(walkers.circles).toEqual([expect.objectContaining({ name: 'Cubbon Park 6 am', memberCount: 6, sample: true, myStatus: 'none' })]);
    const strength = ok(await m.call<ClubDetail>('GET', '/clubs/strength-foundations'));
    expect(strength.sessions.map((s) => s.access)).toEqual(['everyone', 'members', 'premium']);

    // Joining a sample Circle: approved 30 seconds after asking, then the chat opens.
    ok(await m.call('POST', '/clubs/bengaluru-morning-walkers/membership', { timeZone: TZ }), 201);
    const circleId = walkers.circles[0]!.id;
    ok(await m.call('POST', `/circles/${circleId}/requests`, { note: 'Morning walker here.' }), 201);
    await t.db
      .update(circleMembers)
      .set({ requestedAt: new Date(Date.now() - 31_000) })
      .where(and(eq(circleMembers.circleId, circleId), eq(circleMembers.userId, m.id)));
    const inside = ok(await m.call<CircleDetail>('GET', `/circles/${circleId}`));
    expect(inside.myStatus).toBe('member');
    expect(inside.checkins!.length).toBeGreaterThan(0);
    expect((await m.call('GET', `/conversations/${inside.conversationId}`)).status).toBe(200);

    // Expert view (demo): the sample expert-led and 40-day clubs, sample members only.
    ok(await m.call('PUT', '/me/demo', { expertView: true }));
    const home = ok(await m.call<ExpertHome>('GET', '/expert/home'));
    expect(home.demo).toBe(true);
    expect(home.clubs.map((c) => c.club.slug).sort()).toEqual(['40-day-transformation', 'morning-yoga-flow', 'strength-foundations']);
    const fortyRow = home.clubs.find((c) => c.club.slug === '40-day-transformation')!;
    expect(fortyRow).toMatchObject({ enrolled: 6, nextSession: { access: 'everyone', sample: true } });
    expect(fortyRow.notesDue).toBeGreaterThan(0);
    const rows = ok(await m.call<ExpertMemberRow[]>('GET', '/expert/clubs/40-day-transformation/members'));
    expect(rows).toHaveLength(6);
    expect(rows.every((r) => r.sample && r.dayIndex === 13)).toBe(true);
    const detail = ok(await m.call<ExpertMemberDetail>('GET', `/expert/enrolments/${rows[0]!.enrolmentId}`));
    expect(detail.checkpoints.map((c) => c.state).slice(0, 2)).toEqual(['done', expect.stringMatching(/^(done|open)$/)]);
    expect(detail.checkinDays).toBeGreaterThan(0);
  });
});
