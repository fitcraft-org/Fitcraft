import { createHash, timingSafeEqual } from 'node:crypto';

/** Constant-time comparison of the presented `x-job-secret` with the configured one. */
export function jobSecretMatches(presented: unknown, expected: string): boolean {
  if (typeof presented !== 'string' || !presented) return false;
  const a = createHash('sha256').update(presented).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}
