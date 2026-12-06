import type { Moment } from '@fitcraft/shared';

/**
 * My Moments: up to five photo posts on a profile, the first shown large.
 * Pure; the service loads only posts the viewer may see.
 */
export const MOMENTS_MAX = 5;

export interface MomentPost {
  id: string;
  mediaKeys: string[];
  createdAt: Date;
}

/** Ids in their first order, without repeats. */
export const uniqueIds = (ids: readonly string[]) => [...new Set(ids)];

export function toMoment(p: MomentPost, urlOf: (key: string) => string | null): Moment | null {
  const key = p.mediaKeys[0];
  const url = key ? urlOf(key) : null;
  return url ? { postId: p.id, mediaUrl: url, createdAt: p.createdAt.toISOString() } : null;
}

/**
 * The moments a viewer sees. When the owner has chosen posts and at least one
 * still exists with a photo (`ownerValid`), those are shown in the chosen
 * order, leaving out any this viewer may not see. Otherwise the owner's
 * newest photo posts the viewer may see are shown.
 */
export function resolveMoments(input: {
  chosen: readonly string[];
  /** Chosen ids that still exist, are not deleted and have a photo. */
  ownerValid: ReadonlySet<string>;
  /** Chosen posts this viewer may see. */
  visibleChosen: readonly MomentPost[];
  /** The owner's newest photo posts this viewer may see. */
  newest: readonly MomentPost[];
  urlOf: (key: string) => string | null;
}): Moment[] {
  const chosen = uniqueIds(input.chosen).filter((id) => input.ownerValid.has(id));
  const source = chosen.length
    ? chosen.map((id) => input.visibleChosen.find((p) => p.id === id)).filter((p): p is MomentPost => !!p)
    : input.newest;
  return source
    .map((p) => toMoment(p, input.urlOf))
    .filter((m): m is Moment => !!m)
    .slice(0, MOMENTS_MAX);
}
