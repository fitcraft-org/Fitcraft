import { HttpStatus, Injectable } from '@nestjs/common';
import {
  addDays,
  CHECKPOINT_DAYS,
  CHECKPOINT_TITLES,
  daysBetween,
  PREMIUM_INCLUDES,
  type ClubCard,
  type ClubDetail,
  type ClubEnrolInput,
  type ClubsDiscover,
  type ClubsHome,
  type CohortSummary,
  type CreateClubInput,
  type EnrolmentToday,
  type MyClubRow,
  type ProgramDetail,
  type ProgramFocus,
  type UserSummary,
} from '@fitcraft/shared';
import { and, asc, count, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { notBlocked } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { clubCohorts, clubMembers, clubs, enrolments, experts, programs, users } from '../../db/schema';
import { isRealDate } from '../goals/goals';
import { ClubContext, endMembership, ensureMembership, premiumStateOf, todayIn, type Viewer } from './access';
import { CirclesService } from './circles.service';
import { ClubSessionsService } from './club-sessions.service';
import { ClubsService } from './clubs.service';
import { ExpertReviewService } from './expert.service';
import {
  accessTierOf,
  CHECKPOINT_BODY,
  cohortLabel,
  DEFAULT_TRACKS,
  defaultPhases,
  howToJoin,
  myClubStatus,
  slugBase,
  takesEnrolments,
} from './rules';

/** Kept on GET /clubs/:slug for older app builds, which read the earlier club shape. */
export interface LegacyClubFields {
  accessTier: 'free' | 'paid';
  durationDays: number | null;
  myEnrolmentId: string | null;
}

/** A first cohort starts today or within this many days. */
const COHORT_START_MAX_DAYS = 180;

const clubPreview = () => new AppError(HttpStatus.FORBIDDEN, 'club_preview', 'This club is a preview and not open yet');
const cohortFull = () => conflict('cohort_full', 'This cohort is full');
const cohortClosed = () => conflict('cohort_closed', 'This cohort no longer takes enrolments');

/**
 * Clubs (FitCraft 2.0): the landing (My Clubs or Discover), the club page,
 * the 40-day program page, creating clubs (FitCraft and verified experts),
 * free membership (the discussion) and premium enrolment (expert-led programs
 * and 40-day cohorts, behind the Premium demo switch).
 */
@Injectable()
export class CatalogService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly ctx: ClubContext,
    private readonly clubsSvc: ClubsService,
    private readonly sessions: ClubSessionsService,
    private readonly circles: CirclesService,
    private readonly expert: ExpertReviewService,
  ) {}

  // ---------------------------------------------------------------- landing

  async home(userId: string): Promise<ClubsHome> {
    const v = await this.ctx.viewer(userId);
    // Demo: requests to sample members' Circles in sample clubs are approved 30 seconds after they were sent.
    await this.circles.settleSampleRequests({ userId: v.id });

    const [memberRows, enrolRows] = await Promise.all([
      this.db
        .select({ clubId: clubMembers.clubId, joinedAt: clubMembers.joinedAt })
        .from(clubMembers)
        .where(and(eq(clubMembers.userId, v.id), eq(clubMembers.status, 'active')))
        .orderBy(desc(clubMembers.joinedAt)),
      this.db
        .select()
        .from(enrolments)
        .where(and(eq(enrolments.userId, v.id), eq(enrolments.state, 'active')))
        .orderBy(desc(enrolments.createdAt)),
    ]);
    const clubIds = [...new Set([...enrolRows.map((e) => e.clubId), ...memberRows.map((m) => m.clubId)])];
    const clubRows = clubIds.length
      ? await this.db
          .select()
          .from(clubs)
          .where(and(inArray(clubs.id, clubIds), eq(clubs.state, 'published')))
      : [];
    const cards = new Map((await this.ctx.cards(v, clubRows)).map((c) => [c.id, c]));
    // An enrolment whose club or program is gone is left out rather than failing the page.
    const todays = (await Promise.all(enrolRows.filter((e) => cards.has(e.clubId)).map((e) => this.clubsSvc.todayFor(e).catch(() => null)))).filter(
      (t): t is EnrolmentToday => t != null,
    );
    const todayBy = new Map(todays.map((t) => [t.club.id, t]));
    const memberSince = new Map(memberRows.map((m) => [m.clubId, todayIn(v.timeZone, m.joinedAt)]));

    // Clubs with a program first (newest enrolment first), then memberships (newest first).
    const rows: MyClubRow[] = [];
    for (const id of new Set([...todays.map((t) => t.club.id), ...memberRows.map((m) => m.clubId)])) {
      const card = cards.get(id);
      if (!card) continue;
      const t = todayBy.get(id);
      rows.push({ club: card, enrolmentId: t?.enrolmentId ?? null, status: myClubStatus({ enrolment: t ? statusFacts(t) : null, memberSince: memberSince.get(id) ?? null }) });
    }

    const [circleRows, sessions, expert] = await Promise.all([
      this.circles.mine(v),
      this.sessions.nextFor(
        v,
        rows.map((r) => r.club.id),
        2,
      ),
      this.expert.summaryFor(v),
    ]);
    return {
      landing: rows.length || circleRows.length ? 'mine' : 'discover',
      focus: pickFocus(todays),
      clubs: rows,
      circles: circleRows,
      sessions,
      requestsToReview: circleRows.reduce((n, r) => n + (r.circle.myStatus === 'organiser' ? r.circle.pendingRequests : 0), 0),
      premium: premiumStateOf(v.premiumSince),
      canCreateClub: v.role === 'admin' || v.verifiedExpert,
      expert,
    };
  }

  async discover(userId: string): Promise<ClubsDiscover> {
    const v = await this.ctx.viewer(userId);
    const rows = await this.db
      .select()
      .from(clubs)
      .where(eq(clubs.state, 'published'))
      .orderBy(asc(clubs.name), asc(clubs.id));
    const cards = await this.ctx.cards(v, rows);
    const startsOn = (c: ClubCard) => c.nextCohort?.startsOn ?? '9999-12-31';
    const featured =
      cards
        .filter((c) => c.kind === 'transformation' && !c.isPreview && c.nextCohort)
        .sort((a, b) => (startsOn(a) < startsOn(b) ? -1 : startsOn(a) > startsOn(b) ? 1 : 0))[0] ?? null;
    // Clubs you are not in first, then yours, previews last.
    const group = (c: ClubCard) => (c.isPreview ? 2 : c.joined ? 1 : 0);
    const list = cards
      .filter((c) => c.id !== featured?.id)
      .sort((a, b) => group(a) - group(b) || b.memberCount - a.memberCount || a.name.localeCompare(b.name));
    return { featured, clubs: list, sessions: await this.sessions.upcoming(v, 14, 5) };
  }

  // ---------------------------------------------------------------- the club page

  async detail(userId: string, slug: string): Promise<ClubDetail & LegacyClubFields> {
    const v = await this.ctx.viewer(userId);
    const club = await this.ctx.publishedClub(slug);
    const [[card], [membership], [enrolment], [program]] = await Promise.all([
      this.ctx.cards(v, [club]),
      this.db
        .select({ clubId: clubMembers.clubId })
        .from(clubMembers)
        .where(and(eq(clubMembers.clubId, club.id), eq(clubMembers.userId, v.id), eq(clubMembers.status, 'active'))),
      this.db
        .select()
        .from(enrolments)
        .where(and(eq(enrolments.clubId, club.id), eq(enrolments.userId, v.id), eq(enrolments.state, 'active'))),
      club.programId
        ? this.db
            .select()
            .from(programs)
            .where(and(eq(programs.id, club.programId), eq(programs.state, 'published')))
        : Promise.resolve([]),
    ]);
    const [today, sessions, circleList, faces] = await Promise.all([
      enrolment ? this.clubsSvc.todayFor(enrolment) : Promise.resolve(null),
      this.sessions.forClub(v, club.id, 3),
      this.circles.forClub(v, club.id),
      this.faces(v, club.id),
    ]);
    const premiumProgram = club.kind !== 'community';
    const detail: ClubDetail = {
      ...card!,
      description: club.description,
      forWho: club.forWho,
      includes: club.includes,
      howToJoin: howToJoin(
        {
          kind: club.kind,
          isPreview: club.isPreview,
          durationDays: program?.durationDays ?? null,
          expertName: card!.organiser.kind === 'expert' ? card!.organiser.user.displayName : null,
        },
        { member: !!membership, enrolled: !!enrolment, premium: v.premium },
      ),
      member: !!membership,
      enrolment: today
        ? { id: today.enrolmentId, dayIndex: today.dayIndex, durationDays: today.durationDays, startsInDays: today.startsInDays, state: today.state, premium: today.premium }
        : null,
      program: program
        ? {
            title: program.title,
            description: program.description,
            durationDays: program.durationDays,
            // Expert-led programs without fixed cohorts start on the day you enrol.
            selfPaced: !premiumProgram || (club.kind === 'expert' && !card!.nextCohort),
            premium: premiumProgram,
          }
        : null,
      sessions,
      circles: circleList,
      faces,
      canManage: v.role === 'admin' || (club.organiserId != null && club.organiserId === v.id),
    };
    return { ...detail, accessTier: club.accessTier === 'paid' ? 'paid' : 'free', durationDays: program?.durationDays ?? null, myEnrolmentId: enrolment?.id ?? null };
  }

  /** "View 40-day program": schedule, cohorts, checkpoints and what Premium includes. */
  async program(userId: string, slug: string): Promise<ProgramDetail> {
    const v = await this.ctx.viewer(userId);
    const club = await this.ctx.publishedClub(slug);
    const [program] = club.programId
      ? await this.db
          .select()
          .from(programs)
          .where(and(eq(programs.id, club.programId), eq(programs.state, 'published')))
      : [];
    if (!program) throw notFound('Program');
    const [organisers, cohorts, [mine]] = await Promise.all([
      this.ctx.organisers([club]),
      this.ctx.cohortsOf([club.id], v.today),
      this.db
        .select({ id: enrolments.id })
        .from(enrolments)
        .where(and(eq(enrolments.clubId, club.id), eq(enrolments.userId, v.id), eq(enrolments.state, 'active'))),
    ]);
    const organiser = organisers.get(club.id)!;
    const premium = club.kind !== 'community';
    return {
      club: { slug: club.slug, name: club.name, kind: club.kind, sample: club.isDemo },
      program: { title: program.title, description: program.description, durationDays: program.durationDays },
      expert: organiser.kind === 'expert' ? organiser : null,
      cohorts: premium ? (cohorts.get(club.id) ?? []).filter((c) => c.state !== 'closed') : [],
      phases: program.phases?.length ? program.phases : defaultPhases(program.durationDays),
      checkpoints: CHECKPOINT_DAYS.map((day) => ({ day, title: CHECKPOINT_TITLES[day], body: CHECKPOINT_BODY[day] })),
      tracks: club.tracks,
      premium: premium
        ? { included: [...PREMIUM_INCLUDES], note: 'Premium is a demo switch in this build: no payment is taken.' }
        : { included: [], note: 'This program is free for every member.' },
      myEnrolmentId: mine?.id ?? null,
    };
  }

  // ---------------------------------------------------------------- creating clubs

  /**
   * FitCraft (admins, shown as the FitCraft account) and verified experts
   * only (403 `forbidden`). Expert-led and 40-day clubs run the published
   * 40-day program (400 `no_program` without one); 40-day clubs need their
   * first cohort date (400 `cohort_required`, `invalid_cohort_date`).
   */
  async create(userId: string, input: CreateClubInput): Promise<ClubDetail & LegacyClubFields> {
    const v = await this.ctx.viewer(userId);
    if (v.role !== 'admin' && !v.verifiedExpert) throw forbidden('Only FitCraft and verified experts can create clubs');
    const organiserId = v.role === 'admin' ? null : v.id;

    let programId: string | null = null;
    if (input.kind !== 'community') {
      const [p] = await this.db
        .select({ id: programs.id })
        .from(programs)
        .where(and(eq(programs.state, 'published'), eq(programs.durationDays, 40)))
        .orderBy(asc(programs.createdAt), asc(programs.id))
        .limit(1);
      if (!p) throw badRequest('no_program', 'There is no published 40-day program to run this club with yet');
      programId = p.id;
    }
    const startsOn = input.kind === 'community' ? undefined : input.cohortStartsOn;
    if (input.kind === 'transformation' && !startsOn) throw badRequest('cohort_required', 'Choose the date the first cohort starts');
    if (startsOn && (!isRealDate(startsOn) || startsOn < v.today || startsOn > addDays(v.today, COHORT_START_MAX_DAYS))) {
      throw badRequest('invalid_cohort_date', `The first cohort starts today or within ${COHORT_START_MAX_DAYS} days`);
    }

    const base = slugBase(input.name);
    const slug = await this.db.transaction(async (tx) => {
      let created: { id: string; slug: string } | undefined;
      for (let i = 1; !created && i <= 50; i++) {
        [created] = await tx
          .insert(clubs)
          .values({
            slug: i === 1 ? base : `${base}-${i}`,
            name: input.name,
            description: input.description,
            goal: input.goal,
            forWho: input.forWho,
            includes: input.includes,
            tracks: input.kind === 'transformation' ? (input.tracks?.length ? input.tracks : DEFAULT_TRACKS) : [],
            city: input.city || null,
            kind: input.kind,
            accessTier: accessTierOf(input.kind),
            programId,
            organiserId,
            state: 'published',
          })
          .onConflictDoNothing({ target: clubs.slug })
          .returning({ id: clubs.id, slug: clubs.slug });
      }
      if (!created) throw conflict('slug_taken', 'Choose another name for the club');
      if (startsOn) await tx.insert(clubCohorts).values({ clubId: created.id, label: cohortLabel(startsOn), startsOn });
      // The expert who leads it is a member of their own club.
      if (organiserId) await ensureMembership(tx, created.id, organiserId, v.timeZone);
      return created.slug;
    });
    return this.detail(userId, slug);
  }

  // ---------------------------------------------------------------- membership and enrolment

  /**
   * "Join discussion": free membership (403 `club_preview`). A community club
   * with a free self-paced program starts it too, like the old join.
   */
  async joinClub(userId: string, slug: string, timeZone: string): Promise<ClubDetail & LegacyClubFields> {
    const club = await this.ctx.publishedClub(slug);
    if (club.isPreview) throw clubPreview();
    const program = club.kind === 'community' ? await this.clubsSvc.freeProgram(club) : null;
    await this.db.transaction(async (tx) => {
      await ensureMembership(tx, club.id, userId, timeZone);
      if (program) await this.clubsSvc.startSelfPaced(tx, userId, club, program, timeZone);
    });
    return this.detail(userId, slug);
  }

  /**
   * Leave the club: the membership, the free program and your Circles there
   * (a premium enrolment stays). 409 `organiser_of_circle` while you organise
   * an active Circle in it.
   */
  async leaveClub(userId: string, slug: string): Promise<void> {
    const club = await this.ctx.publishedClub(slug);
    if (await this.circles.organisesIn(userId, club.id)) {
      throw conflict('organiser_of_circle', 'Close the Circles you organise in this club before leaving it');
    }
    await this.circles.leaveClubCircles(userId, club.id);
    await this.db.transaction(async (tx) => {
      await endMembership(tx, club.id, userId);
      await tx
        .update(enrolments)
        .set({ state: 'left', leftAt: new Date() })
        .where(and(eq(enrolments.clubId, club.id), eq(enrolments.userId, userId), eq(enrolments.state, 'active'), eq(enrolments.premium, false)));
    });
  }

  /**
   * Premium enrolment in an expert-led program or a 40-day cohort (also makes
   * you a member). 403 `premium_required`, `club_preview`; 409
   * `already_enrolled`, `cohort_full`, `cohort_closed`. A community club's
   * free program can be started here too.
   */
  async enrol(userId: string, slug: string, input: ClubEnrolInput): Promise<EnrolmentToday> {
    const v = await this.ctx.viewer(userId);
    const club = await this.ctx.publishedClub(slug);
    if (club.isPreview) throw clubPreview();
    const [program] = club.programId ? await this.db.select().from(programs).where(eq(programs.id, club.programId)) : [];
    if (!program || program.state !== 'published') throw badRequest('no_program', 'This club has no program yet');
    const premium = club.kind !== 'community';
    if (premium && !v.premium) throw new AppError(HttpStatus.FORBIDDEN, 'premium_required', 'Turn on Premium (demo) to enrol in this program');
    const [existing] = await this.db
      .select({ id: enrolments.id })
      .from(enrolments)
      .where(and(eq(enrolments.clubId, club.id), eq(enrolments.userId, v.id), eq(enrolments.state, 'active')));
    if (existing) throw conflict('already_enrolled', 'You are already enrolled in this program');

    // Cohort dates are read in the member's own time zone.
    const today = todayIn(input.timeZone);
    const cohorts = premium ? ((await this.ctx.cohortsOf([club.id], today)).get(club.id) ?? []) : [];
    let cohort: CohortSummary | null = null;
    if (input.cohortId) {
      cohort = cohorts.find((c) => c.id === input.cohortId) ?? null;
      if (!cohort) throw notFound('Cohort');
    } else if (premium) {
      cohort = cohorts.find(takesEnrolments) ?? null;
      if (!cohort) {
        // A cohort still taking members but out of seats is full; otherwise 40-day programs (cohorts
        // only) are closed, and expert-led programs without a cohort to join start today, self-paced.
        if (cohorts.some((c) => c.state !== 'closed')) throw cohortFull();
        if (club.kind === 'transformation') throw cohortClosed();
      }
    }
    if (cohort?.state === 'closed') throw cohortClosed();
    if (cohort && cohort.seatsLeft === 0) throw cohortFull();

    const id = await this.db.transaction(async (tx) => {
      if (cohort) {
        // Lock the cohort so two enrolments at once cannot pass its capacity together.
        const [c] = await tx.select().from(clubCohorts).where(eq(clubCohorts.id, cohort.id)).for('update');
        if (c?.capacity != null) {
          const [n] = await tx
            .select({ n: count() })
            .from(enrolments)
            .where(and(eq(enrolments.cohortId, cohort.id), ne(enrolments.state, 'left')));
          if ((n?.n ?? 0) >= c.capacity) throw cohortFull();
        }
      }
      const [row] = await tx
        .insert(enrolments)
        .values({
          userId: v.id,
          clubId: club.id,
          programId: program.id,
          programVersion: program.version,
          // Day 1 is the cohort's start date, in the member's own time zone.
          startLocalDate: cohort?.startsOn ?? today,
          timeZone: input.timeZone,
          cohortId: cohort?.id ?? null,
          premium,
        })
        .onConflictDoNothing()
        .returning({ id: enrolments.id });
      if (!row) throw conflict('already_enrolled', 'You are already enrolled in this program');
      await ensureMembership(tx, club.id, v.id, input.timeZone);
      return row.id;
    });
    return this.clubsSvc.today(v.id, id);
  }

  // ---------------------------------------------------------------- internals

  /** Up to 5 recent members to show as faces (never the viewer, never anyone blocked either way). */
  private async faces(v: Viewer, clubId: string): Promise<UserSummary[]> {
    const rows = await this.db
      .select({ user: userSummaryColumns })
      .from(clubMembers)
      .innerJoin(users, eq(users.id, clubMembers.userId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          eq(clubMembers.clubId, clubId),
          eq(clubMembers.status, 'active'),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          ne(users.id, v.id),
          notBlocked(v.id, users.id),
        ),
      )
      .orderBy(desc(clubMembers.joinedAt), asc(users.id))
      .limit(5);
    return rows.map((r) => toUserSummary(r.user));
  }
}

/** What the "My Clubs" status line reads from an enrolment. */
function statusFacts(t: EnrolmentToday) {
  return {
    dayIndex: t.dayIndex,
    durationDays: t.durationDays,
    startsInDays: t.startsInDays,
    finished: t.state === 'completed',
    tasksToday: t.tasks.length,
    tasksLeftToday: t.tasks.filter((x) => !x.done).length,
    openCheckpoint: t.checkpoints.find((c) => c.state === 'open')?.day ?? null,
  };
}

/**
 * The program that needs the member next: an open checkpoint first, then
 * tasks left today, then a program in progress, then the cohort that starts
 * soonest. Finished programs with nothing left to do are skipped.
 */
export function pickFocus(todays: readonly EnrolmentToday[]): ProgramFocus | null {
  const ranked = todays.flatMap((t) => {
    if (t.state !== 'active' && t.state !== 'completed') return [];
    const open = t.checkpoints.find((c) => c.state === 'open') ?? null;
    if (t.state === 'completed' && !open) return [];
    const left = t.tasks.filter((x) => !x.done);
    const next = open ?? t.checkpoints.find((c) => c.state === 'upcoming') ?? null;
    const focus: ProgramFocus = {
      enrolmentId: t.enrolmentId,
      club: { slug: t.club.slug, name: t.club.name, kind: t.kind },
      dayIndex: t.dayIndex,
      durationDays: t.durationDays,
      startsInDays: t.startsInDays,
      nextTask: left[0] ? { id: left[0].id, title: left[0].title, targetMinutes: left[0].targetMinutes } : null,
      tasksLeftToday: left.length,
      checkpoint: next
        ? { day: next.day, title: next.title, state: next === open ? 'open' : 'upcoming', inDays: next === open ? 0 : Math.max(0, daysBetween(t.todayLocalDate, next.opensOn)) }
        : null,
      continueTo: open ? { kind: 'checkpoint', day: open.day } : { kind: 'today' },
    };
    const rank = open ? 0 : left.length ? 1 : t.dayIndex > 0 ? 2 : 3 + Math.min(t.startsInDays ?? 0, 999) / 1000;
    return [{ focus, rank, premium: t.premium, id: t.enrolmentId }];
  });
  ranked.sort((a, b) => a.rank - b.rank || Number(b.premium) - Number(a.premium) || (a.id < b.id ? -1 : 1));
  return ranked[0]?.focus ?? null;
}
