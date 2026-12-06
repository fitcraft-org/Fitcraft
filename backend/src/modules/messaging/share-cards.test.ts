import type { MonthlyRecap, PersonalGoal } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import {
  activityCard,
  challengeCard,
  clubCard,
  distanceMetric,
  durationText,
  everyoneCanSee,
  goalCard,
  parseRecordRef,
  postCard,
  practiceCard,
  profileCard,
  recapCard,
  recordCard,
  UNSHAREABLE_POST_TYPES,
  visibleToMember,
  type MemberRel,
} from './share-cards';

const rel = (over: Partial<MemberRel> = {}): MemberRel => ({ self: false, blocked: false, following: false, ownerPrivate: false, ...over });
const ACT = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';

describe('share visibility', () => {
  it('activities and posts follow their own visibility', () => {
    const everyone = { kind: 'content', visibility: 'everyone' } as const;
    const followers = { kind: 'content', visibility: 'followers' } as const;
    const onlyMe = { kind: 'content', visibility: 'only_me' } as const;
    expect(visibleToMember(everyone, rel())).toBe(true);
    expect(visibleToMember(followers, rel())).toBe(false);
    expect(visibleToMember(followers, rel({ following: true }))).toBe(true);
    expect(visibleToMember(onlyMe, rel({ following: true }))).toBe(false);
    expect(visibleToMember(onlyMe, rel({ self: true }))).toBe(true);
  });

  it('private accounts and blocks win over "everyone"', () => {
    const everyone = { kind: 'content', visibility: 'everyone' } as const;
    expect(visibleToMember(everyone, rel({ ownerPrivate: true }))).toBe(false);
    expect(visibleToMember(everyone, rel({ ownerPrivate: true, following: true }))).toBe(true);
    expect(visibleToMember(everyone, rel({ blocked: true, following: true }))).toBe(false);
  });

  it('records also need the Records section to be visible', () => {
    expect(visibleToMember({ kind: 'record', visibility: 'everyone', records: 'everyone' }, rel())).toBe(true);
    expect(visibleToMember({ kind: 'record', visibility: 'everyone', records: 'followers' }, rel())).toBe(false);
    expect(visibleToMember({ kind: 'record', visibility: 'everyone', records: 'followers' }, rel({ following: true }))).toBe(true);
    expect(visibleToMember({ kind: 'record', visibility: 'followers', records: 'everyone' }, rel())).toBe(false);
    expect(visibleToMember({ kind: 'record', visibility: 'everyone', records: 'only_me' }, rel({ following: true }))).toBe(false);
  });

  it('own goals and recaps, and profiles: anyone without a block', () => {
    expect(visibleToMember({ kind: 'own' }, rel())).toBe(true);
    expect(visibleToMember({ kind: 'own' }, rel({ blocked: true }))).toBe(false);
    expect(visibleToMember({ kind: 'person' }, rel({ ownerPrivate: true }))).toBe(true);
    expect(visibleToMember({ kind: 'person' }, rel({ blocked: true }))).toBe(false);
    expect(visibleToMember({ kind: 'public' }, rel({ blocked: true }))).toBe(true);
  });

  it('needs every member of the chat', () => {
    const followers = { kind: 'content', visibility: 'followers' } as const;
    expect(everyoneCanSee(followers, [rel({ following: true }), rel({ following: true })])).toBe(true);
    expect(everyoneCanSee(followers, [rel({ following: true }), rel()])).toBe(false);
    expect(everyoneCanSee(followers, [])).toBe(true);
  });

  it('never shares food posts', () => {
    expect(UNSHAREABLE_POST_TYPES).toContain('food');
  });

  it('reads record ids as activityId:recordKey', () => {
    expect(parseRecordRef(`${ACT}:run_5k`)).toEqual({ activityId: ACT, key: 'run_5k' });
    expect(parseRecordRef(`${ACT}:weight`)).toBeNull();
    expect(parseRecordRef('nope:run_5k')).toBeNull();
    expect(parseRecordRef(`${ACT}:run_5k:x`)).toBeNull();
  });
});

describe('cards', () => {
  it('formats distance and time in the sender units', () => {
    expect(distanceMetric(10_234, 'metric')).toEqual({ value: '10.2', unit: 'km' });
    expect(distanceMetric(10_234, 'imperial')).toEqual({ value: '6.4', unit: 'mi' });
    expect(distanceMetric(800, 'metric')).toEqual({ value: '0.80', unit: 'km' });
    expect(durationText(3480)).toBe('58 min');
    expect(durationText(4320)).toBe('1 h 12 min');
    expect(durationText(3600)).toBe('1 h');
    expect(durationText(40)).toBe('40 s');
  });

  it('builds an activity card with the trimmed route, unless the map is hidden', () => {
    const a = { id: ACT, title: 'Morning run', sport: 'run' as const, movingSeconds: 3480, distanceM: 10_234, polyline: 'abc', hideMap: false };
    expect(activityCard(a, 'metric')).toEqual({
      type: 'activity',
      id: ACT,
      title: 'Morning run',
      subtitle: 'Run · 58 min',
      metric: { value: '10.2', unit: 'km' },
      tone: 'distance',
      imageUrl: null,
      polyline: 'abc',
      url: `/activity/${ACT}`,
    });
    expect(activityCard({ ...a, hideMap: true }, 'metric').polyline).toBeNull();
    const yoga = activityCard({ ...a, title: 'Evening yoga', sport: 'yoga', distanceM: 0, movingSeconds: 1800, polyline: null }, 'metric');
    expect(yoga).toMatchObject({ subtitle: 'Yoga · 30 min', metric: { value: '30', unit: 'min' }, tone: 'move' });
  });

  it('builds a record card', () => {
    const card = recordCard({ key: 'run_5k', value: 1650, previous: 1700, activityId: ACT, localDate: '2026-11-09' }, 'Parkrun', 'metric');
    expect(card).toEqual({
      type: 'record',
      id: `${ACT}:run_5k`,
      title: 'New best · 5 km',
      subtitle: 'Parkrun · 9 Nov',
      metric: { value: '27:30', unit: 'min' },
      tone: 'record',
      imageUrl: null,
      polyline: null,
      url: `/activity/${ACT}`,
    });
    expect(recordCard({ key: 'longest_run', value: 21_097, previous: null, activityId: ACT, localDate: '2026-11-09' }, 'Long run', 'imperial').metric).toEqual({ value: '13.1', unit: 'mi' });
    expect(recordCard({ key: 'biggest_climb', value: 412, previous: null, activityId: ACT, localDate: '2026-11-09' }, 'Hills', 'metric').metric).toEqual({ value: '412', unit: 'm' });
  });

  it('builds a goal card that opens Progress', () => {
    const goal: PersonalGoal = {
      id: 'g1',
      metric: 'distance_km',
      period: 'week',
      target: 30,
      sport: null,
      startsOn: '2026-11-16',
      endsOn: '2026-11-22',
      current: 18.2,
      share: 0.6067,
      done: false,
      projectedOn: '2026-11-21',
      onTrack: true,
      createdAt: '2026-11-02T04:00:00.000Z',
    };
    expect(goalCard(goal, 'metric')).toMatchObject({ title: '30 km this week', subtitle: '18.2 of 30 km · On track', metric: { value: '61', unit: '%' }, tone: 'distance', url: '/progress' });
    const time = goalCard({ ...goal, metric: 'run_5k_time', period: 'by_date', target: 1620, endsOn: '2026-12-31', current: 1690, onTrack: false }, 'metric');
    expect(time).toMatchObject({ title: '5 km in 27:00 by 31 Dec', subtitle: 'Best so far 28:10', tone: 'pace' });
  });

  it('builds a recap card', () => {
    const recap: MonthlyRecap = {
      month: '2026-11',
      sessions: 12,
      minutes: 540,
      distanceKm: 64.3,
      activeDays: 9,
      topSport: 'run',
      bestDay: null,
      records: [],
      change: { minutesPct: null, activeDaysDiff: null },
      coverUrl: 'https://private/cover.jpg',
    };
    expect(recapCard(recap, null, 'metric')).toEqual({
      type: 'recap',
      id: '2026-11',
      title: 'November 2026',
      subtitle: '12 sessions · 9 active days',
      metric: { value: '64.3', unit: 'km' },
      tone: 'distance',
      imageUrl: null,
      polyline: null,
      url: '/recap/2026-11',
    });
  });

  it('builds profile, post, challenge and club cards', () => {
    expect(profileCard({ id: 'u1', handle: 'riya', displayName: 'Riya Kapoor', avatarUrl: null, followerCount: 1318 })).toMatchObject({
      title: 'Riya Kapoor',
      subtitle: '@riya · 1,318 followers',
      url: '/users/riya',
    });
    expect(postCard({ id: 'p1', body: '', authorName: 'Riya', authorHandle: 'riya', imageUrl: 'https://m/x.jpg' })).toMatchObject({
      title: 'Photo by Riya',
      subtitle: 'Riya · @riya',
      imageUrl: 'https://m/x.jpg',
      url: '/post/p1',
    });
    expect(challengeCard({ slug: 'tgif', title: 'TGIF Mission', organiser: 'FitCraft', targetDays: 4, endsOn: '2026-11-30', ended: false })).toMatchObject({
      id: 'tgif',
      subtitle: 'FitCraft · Ends 30 Nov',
      metric: { value: '4', unit: 'days' },
      url: '/challenges/tgif',
    });
    expect(clubCard({ slug: 'forty-day', name: '40-Day Club', coverUrl: null, memberCount: 1, durationDays: 40 })).toMatchObject({
      id: 'forty-day',
      subtitle: '1 member · 40-day programme',
      url: '/clubs/forty-day',
    });
  });

  it('a practice card (course, lesson, live class, routine) has no number on it', () => {
    expect(
      practiceCard({ type: 'routine', id: ACT, title: 'Gym Foundations · Squat, push and pull', subtitle: 'GymCraft · Beginner · Free', imageUrl: null, url: `/routines/${ACT}` }),
    ).toEqual({
      type: 'routine',
      id: ACT,
      title: 'Gym Foundations · Squat, push and pull',
      subtitle: 'GymCraft · Beginner · Free',
      metric: null,
      tone: null,
      imageUrl: null,
      polyline: null,
      url: `/routines/${ACT}`,
    });
  });
});
