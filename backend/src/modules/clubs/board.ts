import type { Board } from '@fitcraft/shared';
import { toUserSummary, type UserSummaryRow } from '../../common/views';

/** How many leading rows a board shows; the viewer's own row is always added. */
export const BOARD_SIZE = 20;

/** Rows ranked in SQL (top `BOARD_SIZE` plus the viewer's) → `Board`. */
export function toBoard(rows: { rank: number; days: number; user: UserSummaryRow }[], viewerId: string, note: string): Board {
  const entries = rows.map((r) => ({
    rank: Number(r.rank),
    user: toUserSummary(r.user),
    days: Number(r.days),
    isMe: r.user.id === viewerId,
  }));
  return {
    entries: entries.filter((e) => e.rank <= BOARD_SIZE),
    me: entries.find((e) => e.isMe) ?? null,
    note,
  };
}
