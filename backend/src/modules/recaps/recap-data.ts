import { and, asc, eq, isNull, lte } from 'drizzle-orm';
import type { Database } from '../../db/db.module';
import { activities } from '../../db/schema';
import type { RecapSession } from './summary';

/**
 * The member's own sessions (every visibility, deleted ones excepted) up to a
 * local date, oldest first, with the columns summaries and recaps read. All
 * history is loaded because a record is only a record against everything before it.
 */
export function loadRecapSessions(db: Database, userId: string, upTo: string): Promise<RecapSession[]> {
  return db
    .select({
      id: activities.id,
      sport: activities.sport,
      startedAt: activities.startedAt,
      localDate: activities.localDate,
      movingSeconds: activities.movingSeconds,
      distanceM: activities.distanceM,
      elevationGainM: activities.elevationGainM,
      bestEfforts: activities.bestEfforts,
    })
    .from(activities)
    .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), lte(activities.localDate, upTo)))
    .orderBy(asc(activities.startedAt), asc(activities.id));
}
