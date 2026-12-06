import { Injectable } from '@nestjs/common';
import { localDateOf, type MarathonFormat, type MarathonTier, type WinnerKind, type WinnerRow, type WinnersFeed } from '@fitcraft/shared';
import { and, asc, desc, eq, gt, gte, isNotNull, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { mediaUrl } from '../../common/views';
import { notBlocked, visibleTo } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { follows, posts, users, web3Earnings, web3MarathonEntries, web3Marathons, wins } from '../../db/schema';
import { PRIVATE_RESULT } from '../challenges/rules';
import * as E from '../vault/economy';
import { challengeEvent, earnerResult, marathonEvent, marathonResult, shortDay, weekLabel, weekStart } from './rules';

/** Rows per list; the earners board shows the top 20. */
const FEED_SIZE = 30;
const EARNERS_SIZE = 20;

const userColumns = { id: users.id, handle: users.handle, displayName: users.displayName, avatarKey: users.avatarKey };
type UserCols = { id: string; handle: string; displayName: string; avatarKey: string | null };
const toUser = (u: UserCols): WinnerRow['user'] => ({ id: u.id, handle: u.handle, displayName: u.displayName, avatarUrl: mediaUrl(u.avatarKey) });

/**
 * Who may appear to the viewer in Winners & Earners (on the joined `users`
 * row): always the viewer themselves; anyone else only when their account is
 * public (a private account is never listed, followed or not), not deleted or
 * suspended, with no block either way, and with their profile's Records
 * section shown to the viewer: `everyone`, or `followers` when the viewer
 * follows them (accepted). Unknown values read as `everyone`, as
 * `normalizePrivacy` does.
 */
export function shownInWinners(viewerId: string): SQL {
  const records = sql`coalesce(${users.profilePrivacy}->>'records', 'everyone')`;
  const following = sql`exists (select 1 from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${users.id} and f.status = 'accepted')`;
  return or(
    eq(users.id, viewerId),
    and(
      isNull(users.deletedAt),
      isNull(users.suspendedAt),
      eq(users.isPrivate, false),
      notBlocked(viewerId, users.id),
      sql`(${records} not in ('followers', 'only_me') or (${records} = 'followers' and ${following}))`,
    ),
  )!;
}

/**
 * Winners & Earners: finished and placed marathon entries, challenge wins
 * (My Wins, without marathon badges) and this week's top $ProFit earners.
 * `mine` is the viewer's own rows; `rows` everyone's they may see.
 */
@Injectable()
export class WinnersService {
  constructor(@InjectDb() private readonly db: Database) {}

  async feed(viewerId: string, kind: WinnerKind): Promise<WinnersFeed> {
    if (kind === 'earners') return { kind, ...(await this.earners(viewerId)) };
    const read = kind === 'marathons' ? this.marathons.bind(this) : this.challenges.bind(this);
    const [mine, rows] = await Promise.all([read(viewerId, eq(users.id, viewerId)), read(viewerId, shownInWinners(viewerId))]);
    return { kind, mine, rows };
  }

  /** Settled entries that completed (or placed), latest edition first; the result is the place ("2nd of 48") or the target met. */
  private async marathons(viewerId: string, scope: SQL): Promise<WinnerRow[]> {
    const entrants = sql<number>`(select count(*)::int from ${web3MarathonEntries} e2 where e2.marathon_id = ${web3Marathons.id})`;
    const rows = await this.db
      .select({ en: web3MarathonEntries, m: web3Marathons, u: userColumns, entrants })
      .from(web3MarathonEntries)
      .innerJoin(web3Marathons, eq(web3Marathons.id, web3MarathonEntries.marathonId))
      .innerJoin(users, eq(users.id, web3MarathonEntries.userId))
      .where(and(isNotNull(web3Marathons.settledAt), or(eq(web3MarathonEntries.completed, true), isNotNull(web3MarathonEntries.payout)), scope))
      .orderBy(desc(web3Marathons.endsAt), sql`${web3MarathonEntries.rank} asc nulls last`, asc(web3MarathonEntries.joinedAt), asc(users.id))
      .limit(FEED_SIZE);
    return rows.map(({ en, m, u, entrants: n }) => {
      const format = m.format as MarathonFormat;
      const tier = m.tier as MarathonTier;
      const edition = E.editionFromSlug(format, m.slug) ?? E.editionOf(format, m.startsAt.toISOString().slice(0, 10));
      const ambition = tier === 'ambition';
      return {
        id: `marathon:${m.id}:${u.id}`,
        user: toUser(u),
        kind: 'marathon',
        event: marathonEvent(format, tier),
        edition: E.editionLabel(edition),
        result: marathonResult({ format, tier, rank: en.rank, entrants: Number(n) }),
        reward: en.payout != null ? { asset: ambition ? 'FTC' : 'PROFIT', amount: en.payout } : null,
        rank: ambition ? en.rank : null,
        at: (m.settledAt ?? m.endsAt).toISOString(),
        isMe: u.id === viewerId,
      };
    });
  }

  /**
   * My Wins badges other than marathons (personal challenges, club
   * finishers), newest first. Body-data wins follow the profile rule: someone
   * else's only once shared to a post the viewer may see, and never its numbers.
   */
  private async challenges(viewerId: string, scope: SQL): Promise<WinnerRow[]> {
    const sharedAuthor = alias(users, 'shared_author');
    const postVisible = sql<boolean>`coalesce(${posts.id} is not null and ${posts.deletedAt} is null and ${posts.moderation} = 'visible' and ${sharedAuthor.deletedAt} is null and ${visibleTo(viewerId, posts.authorId, posts.visibility, sharedAuthor.isPrivate)}, false)`;
    const rows = await this.db
      .select({ w: wins, u: userColumns })
      .from(wins)
      .innerJoin(users, eq(users.id, wins.userId))
      .leftJoin(posts, eq(posts.id, wins.sharedPostId))
      .leftJoin(sharedAuthor, eq(sharedAuthor.id, posts.authorId))
      .where(and(ne(wins.kind, 'marathon'), scope, or(eq(wins.userId, viewerId), eq(wins.bodyData, false), postVisible)))
      .orderBy(desc(wins.completedOn), desc(wins.createdAt), desc(wins.id))
      .limit(FEED_SIZE);
    return rows.map(({ w, u }) => ({
      id: `win:${w.id}`,
      user: toUser(u),
      kind: 'challenge',
      event: challengeEvent(w.title),
      edition: shortDay(w.completedOn),
      result: w.userId === viewerId || !w.bodyData ? w.result : PRIVATE_RESULT,
      reward: null,
      rank: null,
      at: w.createdAt.toISOString(),
      isMe: u.id === viewerId,
    }));
  }

  /**
   * This week's movement $ProFit (the earnings table), Monday to Sunday in the
   * viewer's own time zone: the top 20 among the people they may see, ranked
   * by total (ties: whoever reached it first); `mine` is the viewer's own row,
   * ranked the same way, wherever it falls.
   */
  private async earners(viewerId: string, now = new Date()): Promise<{ mine: WinnerRow[]; rows: WinnerRow[] }> {
    const [v] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, viewerId));
    let tz = v?.tz ?? 'UTC';
    let today: string;
    try {
      today = localDateOf(now, tz);
    } catch {
      tz = 'UTC';
      today = localDateOf(now, tz);
    }
    const monday = weekStart(today);
    const since = E.zonedMidnight(monday, tz);
    const ranked = this.db
      .select({
        userId: web3Earnings.userId,
        total: sql<number>`sum(${web3Earnings.profit})::float8`.as('total'),
        lastMs: sql<number>`(extract(epoch from max(${web3Earnings.createdAt})) * 1000)::float8`.as('last_ms'),
        rank: sql<number>`row_number() over (order by sum(${web3Earnings.profit}) desc, max(${web3Earnings.createdAt}) asc, ${web3Earnings.userId} asc)::int`.as('rank'),
      })
      .from(web3Earnings)
      .innerJoin(users, eq(users.id, web3Earnings.userId))
      .where(and(gte(web3Earnings.createdAt, since), gt(web3Earnings.profit, 0), shownInWinners(viewerId)))
      .groupBy(web3Earnings.userId)
      .as('ranked');
    const rows = await this.db
      .select({ rank: ranked.rank, total: ranked.total, lastMs: ranked.lastMs, u: userColumns })
      .from(ranked)
      .innerJoin(users, eq(users.id, ranked.userId))
      .where(or(lte(ranked.rank, EARNERS_SIZE), eq(ranked.userId, viewerId)))
      .orderBy(asc(ranked.rank));
    const out: WinnerRow[] = rows.map((r) => ({
      id: `earner:${monday}:${r.u.id}`,
      user: toUser(r.u),
      kind: 'earner',
      event: weekLabel(monday),
      edition: null,
      result: earnerResult(Number(r.total)),
      reward: null,
      rank: Number(r.rank),
      at: new Date(Number(r.lastMs)).toISOString(),
      isMe: r.u.id === viewerId,
    }));
    return { mine: out.filter((r) => r.isMe), rows: out.filter((r) => (r.rank ?? 0) <= EARNERS_SIZE) };
  }
}
