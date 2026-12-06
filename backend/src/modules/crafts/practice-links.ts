import type { Craft, CraftAccess, Experience, PracticeShareType } from '@fitcraft/shared';
import { and, eq, inArray, or } from 'drizzle-orm';
import { mediaUrl } from '../../common/views';
import type { Database } from '../../db/db.module';
import { courseLessons, courses, liveClasses, sessions, users } from '../../db/schema';
import { isUuid } from './rules';

/**
 * What a practice share (a course, lesson, live class or routine) shows to
 * other people: the title, craft, level, Free or Premium, a picture and the
 * in-app route. Never a member's own numbers: no weights, sets or logs.
 */
export interface PracticeItem {
  type: PracticeShareType;
  /** The id the share or post referred to (a course may be referred to by slug). */
  ref: string;
  /** Course: its slug (the route uses it); otherwise the lesson, class or session id. */
  cardId: string;
  title: string;
  craft: Craft;
  level: Experience;
  access: CraftAccess;
  imageUrl: string | null;
  /** `/courses/<slug>`, `/lessons/<id>`, `/classes/<id>` or `/routines/<sessionId>` (which opens the session page). */
  url: string;
}

export const practiceKey = (type: PracticeShareType, ref: string) => `${type}:${ref}`;

const asCraft = (kind: string): Craft => (kind === 'yoga' ? 'yoga' : 'gym');

/**
 * Loads practice items by reference, keyed by `practiceKey`. Only published
 * courses (and their lessons), existing classes and published sessions are
 * found; anything else is simply missing from the map.
 */
export async function loadPracticeItems(db: Database, refs: readonly { type: PracticeShareType; id: string }[]): Promise<Map<string, PracticeItem>> {
  const out = new Map<string, PracticeItem>();
  const idsOf = (type: PracticeShareType) => [...new Set(refs.filter((r) => r.type === type).map((r) => r.id))];

  const courseRefs = idsOf('course');
  if (courseRefs.length) {
    const uuids = courseRefs.filter(isUuid);
    const slugs = courseRefs.filter((r) => !isUuid(r));
    const rows = await db
      .select()
      .from(courses)
      .where(and(eq(courses.state, 'published'), or(uuids.length ? inArray(courses.id, uuids) : undefined, slugs.length ? inArray(courses.slug, slugs) : undefined)));
    for (const ref of courseRefs) {
      const c = rows.find((r) => r.id === ref || r.slug === ref);
      if (!c) continue;
      out.set(practiceKey('course', ref), {
        type: 'course',
        ref,
        cardId: c.slug,
        title: c.title,
        craft: c.craft,
        level: c.level,
        access: c.access,
        imageUrl: mediaUrl(c.coverUrl),
        url: `/courses/${c.slug}`,
      });
    }
  }

  const lessonRefs = idsOf('lesson').filter(isUuid);
  if (lessonRefs.length) {
    const rows = await db
      .select({ l: courseLessons, c: courses })
      .from(courseLessons)
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .where(and(inArray(courseLessons.id, lessonRefs), eq(courses.state, 'published')));
    for (const { l, c } of rows) {
      out.set(practiceKey('lesson', l.id), {
        type: 'lesson',
        ref: l.id,
        cardId: l.id,
        title: l.title,
        craft: c.craft,
        level: c.level,
        access: c.access,
        imageUrl: mediaUrl(l.posterUrl) ?? mediaUrl(c.coverUrl),
        url: `/lessons/${l.id}`,
      });
    }
  }

  const classRefs = idsOf('live_class').filter(isUuid);
  if (classRefs.length) {
    const rows = await db
      .select({ c: liveClasses, avatarKey: users.avatarKey })
      .from(liveClasses)
      .innerJoin(users, eq(users.id, liveClasses.teacherId))
      .where(inArray(liveClasses.id, classRefs));
    for (const { c, avatarKey } of rows) {
      out.set(practiceKey('live_class', c.id), {
        type: 'live_class',
        ref: c.id,
        cardId: c.id,
        title: c.title,
        craft: c.craft,
        level: c.level,
        access: c.access,
        imageUrl: mediaUrl(avatarKey),
        url: `/classes/${c.id}`,
      });
    }
  }

  const routineRefs = idsOf('routine').filter(isUuid);
  if (routineRefs.length) {
    const [rows, premiumRows] = await Promise.all([
      db
        .select()
        .from(sessions)
        .where(and(inArray(sessions.id, routineRefs), eq(sessions.state, 'published'))),
      // A routine is Premium when it is a lesson of a published premium course.
      db
        .selectDistinct({ sessionId: courseLessons.sessionId })
        .from(courseLessons)
        .innerJoin(courses, eq(courses.id, courseLessons.courseId))
        .where(and(inArray(courseLessons.sessionId, routineRefs), eq(courses.access, 'premium'), eq(courses.state, 'published'))),
    ]);
    const premium = new Set(premiumRows.map((r) => r.sessionId));
    for (const s of rows) {
      out.set(practiceKey('routine', s.id), {
        type: 'routine',
        ref: s.id,
        cardId: s.id,
        title: s.title,
        craft: asCraft(s.kind),
        level: s.level,
        access: premium.has(s.id) ? 'premium' : 'free',
        imageUrl: mediaUrl(s.coverKey),
        // The app's routine route opens the session page (`/session/<id>`).
        url: `/routines/${s.id}`,
      });
    }
  }
  return out;
}
