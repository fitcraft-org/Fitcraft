import { sql, type AnyColumn, type SQL } from 'drizzle-orm';
import {
  challengeEntries,
  challengeRuns,
  clubMembers,
  courseProgress,
  enrolments,
  lessonRuns,
  liveClassReminders,
  pactMembers,
  savedRoutines,
  web3MarathonEntries,
} from '../db/schema';

/**
 * "Watching → doing": something FitCraft-made a member can start from a reel's
 * next step or a real story's "What helped" list. Shared by reels (insights:
 * viewers who tried the next step) and real stories (`inspiredCount`: readers
 * who started a helped item after reading).
 */
export type StartableType = 'club' | 'challenge' | 'personal_challenge' | 'course' | 'lesson' | 'live_class' | 'routine' | 'pact' | 'marathon';

export interface Startable {
  type: StartableType;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where a start of each kind is recorded: the table's member column, its time and the item column. */
const SOURCES: Record<StartableType, { user: AnyColumn; at: AnyColumn; item: AnyColumn }[]> = {
  club: [
    { user: enrolments.userId, at: enrolments.createdAt, item: enrolments.clubId },
    { user: clubMembers.userId, at: clubMembers.joinedAt, item: clubMembers.clubId },
  ],
  challenge: [{ user: challengeEntries.userId, at: challengeEntries.joinedAt, item: challengeEntries.challengeId }],
  personal_challenge: [{ user: challengeRuns.userId, at: challengeRuns.createdAt, item: challengeRuns.defId }],
  course: [{ user: courseProgress.userId, at: courseProgress.startedAt, item: courseProgress.courseId }],
  lesson: [{ user: lessonRuns.userId, at: lessonRuns.completedAt, item: lessonRuns.lessonId }],
  live_class: [{ user: liveClassReminders.userId, at: liveClassReminders.createdAt, item: liveClassReminders.classId }],
  routine: [{ user: savedRoutines.userId, at: savedRoutines.createdAt, item: savedRoutines.sessionId }],
  pact: [{ user: pactMembers.userId, at: pactMembers.joinedAt, item: pactMembers.pactId }],
  marathon: [{ user: web3MarathonEntries.userId, at: web3MarathonEntries.joinedAt, item: web3MarathonEntries.marathonId }],
};

/**
 * SQL predicate: `userCol` started one of `items` after `sinceCol`. False when
 * there is nothing startable (no items, or none with a usable id).
 */
export function startedAfter(items: readonly Startable[], userCol: AnyColumn | SQL, sinceCol: AnyColumn | SQL): SQL {
  const parts: SQL[] = [];
  for (const type of Object.keys(SOURCES) as StartableType[]) {
    const ids = [...new Set(items.filter((i) => i.type === type && UUID.test(i.id)).map((i) => i.id))];
    if (!ids.length) continue;
    const list = sql.join(
      ids.map((id) => sql`${id}::uuid`),
      sql`, `,
    );
    for (const src of SOURCES[type]) {
      parts.push(sql`exists (select 1 from ${src.item.table} where ${src.user} = ${userCol} and ${src.item} in (${list}) and ${src.at} > ${sinceCol})`);
    }
  }
  return parts.length ? sql`(${sql.join(parts, sql` or `)})` : sql`false`;
}
