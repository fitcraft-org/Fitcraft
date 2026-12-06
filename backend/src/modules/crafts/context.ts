import { HttpStatus, Injectable } from '@nestjs/common';
import type { CraftTeacher, UserSummary } from '@fitcraft/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { AppError, notFound } from '../../common/errors';
import { FITCRAFT_ACCOUNT_ID } from '../../common/fitcraft';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { experts, follows, users } from '../../db/schema';
import { safeLocalDate, teacherLanguages, teacherTitle } from './rules';

/** The signed-in member as the Activity page needs them. */
export interface CraftViewer {
  id: string;
  timeZone: string;
  /** The member's own local date. */
  today: string;
  /** Premium (demo switch) is on. */
  premium: boolean;
}

/** 403 `premium_required`: a premium course, lesson or class while Premium (demo) is off. */
export const premiumRequired = () => new AppError(HttpStatus.FORBIDDEN, 'premium_required', 'Turn on Premium (demo) to open this. No payment is taken.');

const FITCRAFT: UserSummary = { id: FITCRAFT_ACCOUNT_ID, handle: 'fitcraft', displayName: 'FitCraft', avatarUrl: null, isVerifiedExpert: false };

/** Reads shared by the Activity page routes: who is asking, and teachers as they see them. */
@Injectable()
export class CraftContext {
  constructor(@InjectDb() private readonly db: Database) {}

  async viewer(userId: string): Promise<CraftViewer> {
    const [u] = await this.db.select({ id: users.id, timeZone: users.timeZone, premiumSince: users.premiumSince }).from(users).where(eq(users.id, userId));
    if (!u) throw notFound('Account');
    return { id: u.id, timeZone: u.timeZone, today: safeLocalDate(new Date(), u.timeZone), premium: u.premiumSince != null };
  }

  /**
   * Teachers keyed by user id, with `following` from the viewer's accepted
   * follows. A course without a teacher (`null`) is FitCraft's.
   */
  async teachers(viewerId: string, ids: readonly (string | null)[]): Promise<Map<string | null, CraftTeacher>> {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    const [people, followed] = wanted.length
      ? await Promise.all([
          this.db
            .select({ user: userSummaryColumns, discipline: experts.discipline, languages: experts.languages })
            .from(users)
            .leftJoin(experts, eq(experts.userId, users.id))
            .where(inArray(users.id, wanted)),
          this.db
            .select({ id: follows.followeeId })
            .from(follows)
            .where(and(eq(follows.followerId, viewerId), inArray(follows.followeeId, wanted), eq(follows.status, 'accepted'))),
        ])
      : [[], []];
    const following = new Set(followed.map((f) => f.id));
    const out = new Map<string | null, CraftTeacher>();
    for (const p of people) {
      out.set(p.user.id, { user: toUserSummary(p.user), title: teacherTitle(p.discipline), languages: teacherLanguages(p.languages), following: following.has(p.user.id) });
    }
    if (ids.some((x) => !x || !out.has(x))) {
      const [f] = await this.db.select(userSummaryColumns).from(users).leftJoin(experts, eq(experts.userId, users.id)).where(eq(users.id, FITCRAFT_ACCOUNT_ID));
      const fitcraft: CraftTeacher = { user: f ? toUserSummary(f) : FITCRAFT, title: 'FitCraft', languages: [], following: false };
      out.set(null, fitcraft);
    }
    return out;
  }
}

/** The teacher for an id from `CraftContext.teachers` (FitCraft when missing). */
export const teacherFrom = (map: ReadonlyMap<string | null, CraftTeacher>, id: string | null): CraftTeacher =>
  map.get(id) ?? map.get(null) ?? { user: FITCRAFT, title: 'FitCraft', languages: [], following: false };
