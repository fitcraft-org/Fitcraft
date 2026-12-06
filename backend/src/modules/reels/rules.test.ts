import { describe, expect, it } from 'vitest';
import type { AppError } from '../../common/errors';
import {
  checkTrim,
  checkVideoHead,
  decodeRankCursor,
  encodeRankCursor,
  exploreStateOnCreate,
  nextStepLabel,
  ownFiles,
  playedPart,
  reelInsightsSummary,
  reelStats,
  viewerTopics,
  whyShown,
} from './rules';

const act = {
  id: 'a1',
  sport: 'run' as const,
  distanceM: 5234.6,
  movingSeconds: 1694,
  elevationGainM: 41.6,
  localDate: '2026-11-20',
  trustLevel: 'gps',
  proofFlags: [] as string[],
  verification: 'unverified',
  deviceName: 'Phone',
};

describe('reel stats line', () => {
  it('shows measured distance and climb, and checks only for clean GPS or device activities', () => {
    expect(reelStats(act)).toEqual({ activityId: 'a1', sport: 'run', distanceM: 5235, movingSeconds: 1694, climbM: 42, localDate: '2026-11-20', trust: 'gps', device: null, checksPassed: true });
    expect(reelStats({ ...act, trustLevel: 'device', deviceName: 'Garmin Forerunner' })).toMatchObject({ device: 'Garmin Forerunner', checksPassed: true });
    expect(reelStats({ ...act, proofFlags: ['speed_implausible'] }).checksPassed).toBe(false);
    expect(reelStats({ ...act, verification: 'rejected' }).checksPassed).toBe(false);
    expect(reelStats({ ...act, trustLevel: 'self_reported' })).toMatchObject({ distanceM: null, climbM: null, checksPassed: false });
    expect(reelStats({ ...act, trustLevel: 'in_app' })).toMatchObject({ distanceM: null, checksPassed: true });
  });
});

describe('why a reel is shown', () => {
  it('maps sports and onboarding choices to topics, and says the honest reason', () => {
    expect(viewerTopics(['run', 'yoga'], [], 20)).toEqual(['running', 'yoga']);
    expect(viewerTopics([], ['walking', 'gym'], 0)).toEqual(['walking', 'strength', 'beginners']);
    const mine = viewerTopics(['ride'], [], 20);
    expect(whyShown({ isMine: true, following: true, topics: ['cycling'], weekViews: 99 }, mine)).toBeNull();
    expect(whyShown({ isMine: false, following: true, topics: ['cycling'], weekViews: 0 }, mine)).toBe('From someone you follow');
    expect(whyShown({ isMine: false, following: false, topics: ['cycling'], weekViews: 0 }, mine)).toBe('Because you ride');
    expect(whyShown({ isMine: false, following: false, topics: ['yoga'], weekViews: 10 }, mine)).toBe('Popular this week');
    expect(whyShown({ isMine: false, following: false, topics: ['yoga'], weekViews: 2 }, mine)).toBeNull();
  });
});

describe('ranked cursor', () => {
  it('round-trips and rejects anything else', () => {
    const c = { asOf: new Date('2026-11-21T10:00:00.000Z'), score: 873, id: '0e6c1c1e-6d0c-4a59-9c5f-1b8a3f0f5a11' };
    expect(decodeRankCursor(encodeRankCursor(c))).toEqual(c);
    expect(decodeRankCursor(undefined)).toBeNull();
    expect(() => decodeRankCursor(Buffer.from('2026-11-21T10:00:00Z|abc').toString('base64url'))).toThrow();
    expect(() => decodeRankCursor(Buffer.from(`r|2026-11-21T10:00:00Z|1.5|${c.id}`).toString('base64url'))).toThrow();
  });
});

describe('next step and video checks', () => {
  it('labels', () => {
    expect(nextStepLabel('challenge', 'TGIF Marathon')).toBe('Join TGIF Marathon');
    expect(nextStepLabel('club', 'A very long club name that will not fit')).toBe('Join this club');
    expect(nextStepLabel('course', 'Yoga Basics')).toBe('Try this practice');
    expect(nextStepLabel('personal_challenge', 'x')).toBe('Take this challenge');
  });

  it('needs an existing MP4 or MOV within 50 MB', () => {
    expect(() => checkVideoHead({ status: 200, contentType: 'video/mp4', contentLength: 1000 })).not.toThrow();
    expect(() => checkVideoHead({ status: 200, contentType: 'video/quicktime; charset=binary', contentLength: null })).not.toThrow();
    const codeOf = (h: Parameters<typeof checkVideoHead>[0]) => {
      try {
        checkVideoHead(h);
        return null;
      } catch (e) {
        return (e as AppError).code;
      }
    };
    expect(codeOf({ status: 404, contentType: null, contentLength: null })).toBe('video_not_found');
    expect(codeOf({ status: 500, contentType: null, contentLength: null })).toBe('video_unchecked');
    expect(codeOf({ status: 200, contentType: 'image/jpeg', contentLength: 10 })).toBe('invalid_video');
    expect(codeOf({ status: 200, contentType: 'video/webm', contentLength: 10 })).toBe('invalid_video');
    expect(codeOf({ status: 200, contentType: 'video/mp4', contentLength: 60 * 1024 * 1024 })).toBe('video_too_large');
  });
});

describe('soft trim', () => {
  const codeOf = (input: Parameters<typeof checkTrim>[0]) => {
    try {
      checkTrim(input);
      return null;
    } catch (e) {
      return (e as AppError).code;
    }
  };

  it('keeps 1-60 s of a file of any length, with the end after the start', () => {
    expect(checkTrim({ durationSeconds: 24 })).toEqual({ fileSeconds: 24, trimStart: null, trimEnd: null });
    expect(checkTrim({ durationSeconds: 180, trimStart: 4, trimEnd: 38 })).toEqual({ fileSeconds: 180, trimStart: 4, trimEnd: 38 });
    expect(checkTrim({ durationSeconds: 90, trimEnd: 30 })).toEqual({ fileSeconds: 90, trimStart: 0, trimEnd: 30 });
    // Sent the kept length instead of the file's: the file is at least as long as the trim end.
    expect(checkTrim({ durationSeconds: 34, trimStart: 4, trimEnd: 38 }).fileSeconds).toBe(38);
    expect(checkTrim({ durationSeconds: 120, trimStart: 0, trimEnd: 60.3 }).trimEnd).toBe(60.3);
    expect(codeOf({ durationSeconds: 61.5 })).toBe('reel_too_long');
    expect(codeOf({ durationSeconds: 60.9 })).toBeNull();
    expect(codeOf({ durationSeconds: 120, trimStart: 10, trimEnd: 10 })).toBe('invalid_trim');
    expect(codeOf({ durationSeconds: 120, trimStart: 10, trimEnd: 10.9 })).toBe('invalid_trim');
    expect(codeOf({ durationSeconds: 120, trimStart: 0, trimEnd: 61 })).toBe('invalid_trim');
    expect(codeOf({ durationSeconds: 120, trimStart: 100 })).toBeNull();
    expect(codeOf({ durationSeconds: 120, trimStart: 130 })).toBe('invalid_trim');
  });

  it('plays the kept part', () => {
    expect(playedPart({ durationSeconds: 24, trimStart: null, trimEnd: null })).toEqual({ durationSeconds: 24, startSeconds: null, endSeconds: null });
    expect(playedPart({ durationSeconds: 180, trimStart: 4.25, trimEnd: 38.5 })).toEqual({ durationSeconds: 34.25, startSeconds: 4.25, endSeconds: 38.5 });
    expect(playedPart({ durationSeconds: 90, trimStart: 30, trimEnd: null })).toEqual({ durationSeconds: 60, startSeconds: 30, endSeconds: 90 });
  });
});

describe('Explore review and insights', () => {
  it('holds flagged reels, approves trusted creators and leaves the rest pending', () => {
    expect(exploreStateOnCreate({ approvedReels: 0, flagged: false })).toBe('pending');
    expect(exploreStateOnCreate({ approvedReels: 2, flagged: false })).toBe('pending');
    expect(exploreStateOnCreate({ approvedReels: 3, flagged: false })).toBe('approved');
    expect(exploreStateOnCreate({ approvedReels: 30, flagged: true })).toBe('held');
  });

  it('says one plain thing about a reel', () => {
    const base = { views: 10, finishedShare: 0.7, avgWatchSeconds: 18, triedNextStep: 0, durationSeconds: 20 };
    expect(reelInsightsSummary({ ...base, views: 0 })).toMatch(/^No views yet/);
    expect(reelInsightsSummary(base)).toBe('Most people watched to the end.');
    expect(reelInsightsSummary({ ...base, triedNextStep: 1 })).toBe('Most people watched to the end. 1 person tried your next step after watching.');
    expect(reelInsightsSummary({ ...base, finishedShare: 0.42 })).toBe('About 40% of people watched to the end.');
    expect(reelInsightsSummary({ ...base, finishedShare: 0.1, avgWatchSeconds: 6.4, triedNextStep: 1240 })).toBe(
      'Most people watched about 6 seconds of 20. 1,240 people tried your next step after watching.',
    );
  });

  it("lists only the member's own stored files, each once", () => {
    const me = '11111111-1111-4111-8111-111111111111';
    expect(
      ownFiles(me, [
        { bucket: 'reels', key: `users/${me}/reel/a.mp4` },
        { bucket: 'media', key: `users/${me}/reel/a.jpg` },
        { bucket: 'media', key: `users/${me}/reel/a.jpg` },
        { bucket: 'media', key: 'https://images.example.com/a.jpg' },
        { bucket: 'media', key: 'users/22222222-2222-4222-8222-222222222222/reel/b.jpg' },
        { bucket: 'media', key: `users/${me}/../other/x.jpg` },
        { bucket: 'media', key: null },
      ]),
    ).toEqual([
      { bucket: 'reels', key: `users/${me}/reel/a.mp4` },
      { bucket: 'media', key: `users/${me}/reel/a.jpg` },
    ]);
  });
});
