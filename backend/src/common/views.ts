import type { UserSummary } from '@fitcraft/shared';
import { env } from '../config/env';
import { experts, users } from '../db/schema';

export function mediaUrl(key: string | null | undefined): string | null {
  if (!key) return null;
  if (/^https?:\/\//.test(key)) return key;
  const base = env().MEDIA_BASE_URL.replace(/\/$/, '');
  return base ? `${base}/${key}` : null;
}

/** Columns needed to render a `UserSummary`; select alongside a left join on `experts`. */
export const userSummaryColumns = {
  id: users.id,
  handle: users.handle,
  displayName: users.displayName,
  avatarKey: users.avatarKey,
  verifiedAt: experts.verifiedAt,
};

export interface UserSummaryRow {
  id: string;
  handle: string;
  displayName: string;
  avatarKey: string | null;
  verifiedAt: Date | null;
}

export function toUserSummary(row: UserSummaryRow): UserSummary {
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.displayName,
    avatarUrl: mediaUrl(row.avatarKey),
    isVerifiedExpert: row.verifiedAt != null,
  };
}

/** For left joins, where every column may be null. */
export function toUserSummaryOrNull(row: { [K in keyof UserSummaryRow]: UserSummaryRow[K] | null } | null): UserSummary | null {
  if (!row?.id || !row.handle || !row.displayName) return null;
  return toUserSummary({ ...row, id: row.id, handle: row.handle, displayName: row.displayName });
}

export const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
