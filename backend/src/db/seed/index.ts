/**
 * Idempotent seed: reference content only (foods, sessions, the 40-day
 * programme, one free challenge, the official FitCraft account).
 * No members, experts or testimonials are invented.
 *
 *   pnpm db:seed                    # seed content
 *   pnpm db:seed --admin you@x.com  # also grant admin to an existing account
 *   pnpm db:seed --demo             # also (re)create the demo community (see demo.ts)
 */
import { and, eq, sql } from 'drizzle-orm';
import { FITCRAFT_ACCOUNT_ID } from '../../common/fitcraft';
import { createDb } from '../client';
import { challenges, clubs, foodMeasures, foods, posts, programs, programTasks, sessions, users } from '../schema';
import { CURATED_STILL_SEEDED, seedFoods } from './foods-catalog';
import { PROGRAM_DAYS } from './program';
import { seedDemoCommunity } from './demo';
import { SEED_SESSIONS } from './sessions';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const { db, close } = createDb(url);

  try {
    // ------------------------------------------------------------ foods
    // USDA FoodData Central, the Indian Nutrient Databank and FitCraft standard recipes
    // (see docs/credits-maps-food.md); curated starter foods they replace are upgraded in place.
    const catalog = await seedFoods(db);
    console.log(`Food database: ${catalog.inserted} added, ${catalog.updated} refreshed, ${catalog.upgraded} starter foods upgraded`);
    let foodCount = 0;
    for (const f of CURATED_STILL_SEEDED) {
      const [existing] = await db.select({ id: foods.id }).from(foods).where(eq(foods.name, f.name));
      if (existing) continue;
      const [row] = await db
        .insert(foods)
        .values({
          name: f.name,
          localNames: f.localNames ?? [],
          cuisine: f.cuisine,
          dataSource: 'curated',
          sourceRef: 'Representative values; pending dietician review',
          isVegetarian: f.veg,
          kcalPer100g: f.kcal,
          proteinPer100g: f.protein,
          carbsPer100g: f.carbs,
          fatPer100g: f.fat,
          fiberPer100g: f.fiber ?? null,
        })
        .returning({ id: foods.id });
      await db.insert(foodMeasures).values([
        ...f.measures.map(([label, grams], i) => ({ foodId: row!.id, label, grams, isDefault: i === 0 })),
        { foodId: row!.id, label: 'grams', grams: 1, isDefault: false },
      ]);
      foodCount++;
    }

    // ------------------------------------------------------------ official account
    await db
      .insert(users)
      .values({
        id: FITCRAFT_ACCOUNT_ID,
        handle: 'fitcraft',
        displayName: 'FitCraft',
        bio: 'Official FitCraft account.',
        onboardedAt: new Date(),
      })
      .onConflictDoNothing();

    // ------------------------------------------------------------ sessions
    const sessionIds = new Map<string, string>();
    for (const s of SEED_SESSIONS) {
      const [existing] = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.title, s.title));
      if (existing) {
        sessionIds.set(s.key, existing.id);
        continue;
      }
      const [row] = await db
        .insert(sessions)
        .values({
          kind: s.kind,
          title: s.title,
          summary: s.summary,
          goal: s.goal,
          level: s.level,
          durationMinutes: s.durationMinutes,
          equipment: s.equipment,
          focus: s.focus,
          prerequisites: s.prerequisites,
          steps: s.steps,
          state: 'published',
          // Shown as "Sample" until a qualified instructor reviews it.
          isDemo: true,
        })
        .returning({ id: sessions.id });
      sessionIds.set(s.key, row!.id);
    }

    // ------------------------------------------------------------ programme + club
    const programTitle = '40-Day Consistency Programme';
    let [program] = await db.select().from(programs).where(eq(programs.title, programTitle));
    if (!program) {
      [program] = await db
        .insert(programs)
        .values({
          title: programTitle,
          description:
            'Build a steady movement habit over 40 days, in four stages: Foundation, Consistency, Progress and Continuation. Each day has one movement task and one small habit.',
          durationDays: 40,
          version: 1,
          rulesVersion: '2026-10-v1',
          contentOwner: 'Pending qualified reviewer',
          state: 'published',
        })
        .returning();
      await db.insert(programTasks).values(
        PROGRAM_DAYS.flatMap((tasks, i) =>
          tasks.map((t) => ({
            programId: program!.id,
            programVersion: 1,
            dayIndex: i + 1,
            title: t.title,
            body: t.body,
            taskType: t.taskType,
            targetMinutes: t.targetMinutes ?? null,
          })),
        ),
      );
    }

    // A FitCraft community club (organiser: FitCraft) with a free, self-paced programme.
    const consistency = {
      kind: 'community' as const,
      goal: 'Move a little every day for 40 days',
      forWho: 'Anyone building a steady routine, from complete beginners to people coming back after a break.',
      includes: ['A free 40-day self-paced programme', 'Daily check-ins with other members', 'Checkpoints on Day 0, 10, 20 and 40', 'Circles for smaller groups'],
    };
    await db
      .insert(clubs)
      .values({
        slug: '40-day-consistency',
        name: '40-Day Consistency Club',
        description:
          'A free club for building a steady routine. Follow your own programme day, check in daily, and support members at every stage.',
        accessTier: 'free',
        programId: program!.id,
        state: 'published',
        ...consistency,
      })
      .onConflictDoUpdate({ target: clubs.slug, set: consistency });

    // Category previews from the brief — expert-led clubs, visible, clearly not joinable yet.
    for (const preview of [
      {
        slug: 'yoga-foundations-preview',
        name: 'YogaCraft Foundations',
        description: 'A guided 40-day yoga programme with an instructor. Coming soon.',
        goal: 'A guided 40-day yoga programme',
        forWho: 'Beginners who want an instructor to guide a daily yoga practice.',
        includes: ['A guided 40-day programme', 'Reviews with an instructor'],
      },
      {
        slug: 'strength-starter-preview',
        name: 'GymCraft Strength Starter',
        description: 'A guided 40-day strength programme with expert review. Coming soon.',
        goal: 'A guided 40-day strength programme',
        forWho: 'Beginners who want expert review while they learn to lift.',
        includes: ['A guided 40-day programme', 'Reviews with an expert'],
      },
    ]) {
      const fields = { kind: 'expert' as const, goal: preview.goal, forWho: preview.forWho, includes: preview.includes };
      await db
        .insert(clubs)
        .values({ ...preview, kind: 'expert', accessTier: 'paid', isPreview: true, state: 'published' })
        .onConflictDoUpdate({ target: clubs.slug, set: fields });
    }

    // ------------------------------------------------------------ challenge
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    await db
      .insert(challenges)
      .values({
        slug: 'move-20',
        title: 'Move 20',
        description:
          'Be active on 20 days within 30 days. Any activity of 20 minutes or more counts once per day. Rest days never cost you anything, and the board ranks days active, never intensity.',
        kind: 'consistency',
        organiser: 'FitCraft',
        startsAt: start,
        endsAt: new Date(start.getTime() + 30 * 86_400_000),
        timeZone: 'Asia/Kolkata',
        rules: {
          qualifyingSports: ['run', 'walk', 'hike', 'ride', 'swim', 'gym', 'yoga', 'badminton', 'cricket', 'football', 'other'],
          qualifyingSources: ['recorded', 'session', 'manual', 'healthkit', 'health_connect', 'garmin'],
          minMinutes: 20,
          dailyCap: 1,
          targetDays: 20,
        },
        rulesVersion: '2026-10-v1',
        state: 'published',
      })
      .onConflictDoNothing();

    // ------------------------------------------------------------ welcome post in the club
    const [club] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.slug, '40-day-consistency'));
    const [welcome] = await db
      .select({ id: posts.id })
      .from(posts)
      .where(and(eq(posts.authorId, FITCRAFT_ACCOUNT_ID), eq(posts.clubId, club!.id)));
    if (!welcome) {
      await db.insert(posts).values({
        authorId: FITCRAFT_ACCOUNT_ID,
        type: 'club',
        body:
          'Welcome to the 40-Day Consistency Club! Everyone follows their own programme day, so you can join any time. Check in each day, and if you miss one, just carry on — the next day is a fresh start. Members further along: share what helped you.',
        visibility: 'everyone',
        clubId: club!.id,
        linkedType: 'club',
        linkedId: club!.id,
      });
    }

    // ------------------------------------------------------------ optional admin grant
    const adminIdx = process.argv.indexOf('--admin');
    if (adminIdx > -1) {
      const email = process.argv[adminIdx + 1];
      if (!email) throw new Error('Usage: --admin <email>');
      const res = await db.execute<{ id: string }>(sql`select id from auth.users where email = ${email}`);
      const id = [...res][0]?.id;
      if (!id) throw new Error(`No account with email ${email}. Sign in once in the app or admin first.`);
      // The member row is created on the first signed-in API call, so it can lag behind auth.users.
      const updated = await db.update(users).set({ role: 'admin' }).where(eq(users.id, id)).returning({ id: users.id });
      if (updated.length === 0) throw new Error(`${email} has not signed in yet. Sign in once in the app or the admin console, then run this again.`);
      console.log(`Granted admin to ${email}`);
    }

    // ------------------------------------------------------------ optional demo community
    if (process.argv.includes('--demo')) await seedDemoCommunity(db);

    console.log(`Seed complete. Foods added: ${foodCount}. Sessions: ${sessionIds.size}. Programme days: ${PROGRAM_DAYS.length}.`);
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
