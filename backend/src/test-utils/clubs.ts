/**
 * Helpers for the club HTTP tests: members with roles, experts, premium and
 * time zones; the published 40-day program; sample (demo) clubs and members
 * written straight to the in-memory database.
 */
import { addDays, localDateOf, type ClubKind } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Database } from '../db/client';
import { clubCohorts, clubMembers, clubs, experts, programTasks, programs, users } from '../db/schema';
import { caller, type Caller, type TestApp } from './app';
import { addUser } from './pglite';

export const todayIn = (tz: string) => localDateOf(new Date(), tz);

export interface Member extends Caller {
  handle: string;
}

/** A signed-in member, optionally an admin, an expert (verified or not), premium, or in another time zone. */
export async function member(
  t: TestApp,
  o: { timeZone?: string; admin?: boolean; expert?: 'verified' | 'unverified'; discipline?: string; premium?: boolean; name?: string } = {},
): Promise<Member> {
  const m = await caller(t.app);
  const me = await m.call('GET', '/me');
  const set: Partial<typeof users.$inferInsert> = {};
  if (o.timeZone) set.timeZone = o.timeZone;
  if (o.admin) set.role = 'admin';
  if (o.premium) set.premiumSince = new Date();
  if (o.name) set.displayName = o.name;
  if (Object.keys(set).length) await t.db.update(users).set(set).where(eq(users.id, m.id));
  if (o.expert) {
    await t.db.insert(experts).values({
      userId: m.id,
      discipline: o.discipline ?? 'strength_coach',
      headline: 'Coach',
      biography: 'Coaches people.',
      services: [],
      credentials: [],
      verifiedAt: o.expert === 'verified' ? new Date() : null,
    });
  }
  return Object.assign(m, { handle: me.body.handle as string });
}

/** A sample (demo) member who never signs in. */
export async function sampleMember(db: Database, name = 'Sample Member', o: { expert?: string } = {}): Promise<string> {
  const id = await addUser(db, { isDemo: true, displayName: name });
  if (o.expert) {
    await db.insert(experts).values({ userId: id, discipline: o.expert, headline: 'Sample coach', biography: 'Sample.', services: [], credentials: [], verifiedAt: new Date() });
  }
  return id;
}

/** The published 40-day program (two tasks a day; movement minutes 10/15/20/25 by stage, like the real one). */
export async function addFortyDayProgram(db: Database): Promise<string> {
  const [p] = await db
    .insert(programs)
    .values({ title: '40-Day Test Programme', description: 'Forty days of movement and habits.', durationDays: 40, rulesVersion: 'test', state: 'published', createdAt: new Date(Date.now() - 86_400_000) })
    .returning();
  await db.insert(programTasks).values(
    Array.from({ length: 40 }, (_, i) => [
      { programId: p!.id, programVersion: 1, dayIndex: i + 1, title: `Move day ${i + 1}`, body: 'Move', taskType: 'movement', targetMinutes: [10, 15, 20, 25][Math.floor(i / 10)]! },
      { programId: p!.id, programVersion: 1, dayIndex: i + 1, title: `Habit day ${i + 1}`, body: 'A small habit', taskType: 'habit' },
    ]).flat(),
  );
  return p!.id;
}

/** A club written straight to the database (sample clubs cannot be made through the API). */
export async function insertClub(
  db: Database,
  o: { kind: ClubKind; programId?: string | null; organiserId?: string | null; sample?: boolean; cohorts?: { startsIn: number; capacity?: number; tz?: string }[]; name?: string },
) {
  const slug = `club-${randomUUID().slice(0, 8)}`;
  const [club] = await db
    .insert(clubs)
    .values({
      slug,
      name: o.name ?? `Club ${slug.slice(5)}`,
      description: 'A club for the tests.',
      goal: 'Move together',
      kind: o.kind,
      accessTier: o.kind === 'community' ? 'free' : 'paid',
      programId: o.programId ?? null,
      organiserId: o.organiserId ?? null,
      state: 'published',
      isDemo: o.sample ?? false,
      tracks: o.kind === 'transformation' ? ['Daily steps'] : [],
    })
    .returning();
  const cohortIds: string[] = [];
  for (const c of o.cohorts ?? []) {
    const [row] = await db
      .insert(clubCohorts)
      .values({ clubId: club!.id, label: `Cohort ${cohortIds.length + 1}`, startsOn: addDays(todayIn(c.tz ?? 'Asia/Kolkata'), c.startsIn), capacity: c.capacity ?? null })
      .returning();
    cohortIds.push(row!.id);
  }
  return { ...club!, cohortIds };
}

/** Makes someone an active member straight in the database. */
export async function addMembership(db: Database, clubId: string, userId: string) {
  await db.insert(clubMembers).values({ clubId, userId, timeZone: 'Asia/Kolkata' }).onConflictDoNothing();
}
