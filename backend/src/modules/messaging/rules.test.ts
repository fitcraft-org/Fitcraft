import { describe, expect, it } from 'vitest';
import {
  canDeleteMessage,
  canMoveReadPointer,
  canPin,
  canReachDirectly,
  clip,
  directKey,
  editCheck,
  isUnread,
  liveNow,
  messageAudience,
  messagePreview,
  nextOwner,
  normalizeMessaging,
  orbitVisible,
  planMessagePush,
  presenceFor,
  pushPreview,
  rankMovingNow,
  readAudience,
  readReceiptVisible,
  sendDecision,
  shareNoun,
  startStatuses,
  Throttle,
  typingAudience,
  unreadAudience,
  unreadCount,
  unreadTotals,
  type FanoutMember,
  type LiveRow,
  type MemberStatus,
  type PresenceSubject,
  type PushRecipient,
  type UnreadCandidate,
} from './rules';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const D = '44444444-4444-4444-8444-444444444444';
const NOW = new Date('2026-11-18T10:00:00Z');
const at = (min: number) => new Date(NOW.getTime() + min * 60_000);

describe('settings', () => {
  it('defaults to following, receipts on, previews on', () => {
    expect(normalizeMessaging({ dmAudience: undefined, readReceipts: null, messagePreviews: null })).toEqual({ audience: 'following', readReceipts: true, previews: true });
    expect(normalizeMessaging({ dmAudience: 'bogus', readReceipts: false, messagePreviews: false })).toEqual({ audience: 'following', readReceipts: false, previews: false });
    expect(normalizeMessaging({ dmAudience: 'everyone', readReceipts: true, messagePreviews: true }).audience).toBe('everyone');
  });

  it('keys a direct chat by the pair, in either order', () => {
    expect(directKey(B, A)).toBe(`${A}:${B}`);
    expect(directKey(A, B)).toBe(directKey(B, A));
  });
});

describe('who can start a direct chat', () => {
  const reach = (audience: 'following' | 'followers' | 'everyone', recipientFollowsStarter: boolean, starterFollowsRecipient: boolean) =>
    canReachDirectly({ audience, recipientFollowsStarter, starterFollowsRecipient });

  it('following: only people the recipient follows', () => {
    expect(reach('following', true, false)).toBe(true);
    expect(reach('following', false, true)).toBe(false);
    expect(reach('following', false, false)).toBe(false);
  });

  it("followers: only people who follow the recipient", () => {
    expect(reach('followers', false, true)).toBe(true);
    expect(reach('followers', true, false)).toBe(false);
  });

  it('everyone: anyone', () => {
    expect(reach('everyone', false, false)).toBe(true);
  });

  it('allowed chats start active on both sides; others are request / pending', () => {
    expect(startStatuses(true)).toEqual({ starter: 'active', recipient: 'active' });
    expect(startStatuses(false)).toEqual({ starter: 'pending', recipient: 'request' });
  });
});

describe('sending and requests', () => {
  const decide = (myStatus: MemberStatus, otherStatus: MemberStatus | null, sentSoFar = 0, nowAllowed = false) =>
    sendDecision({ myStatus, otherStatus, sentSoFar, nowAllowed });

  it('active members send freely', () => {
    expect(decide('active', 'active', 500)).toEqual({ ok: true, activate: false });
    expect(decide('active', null)).toEqual({ ok: true, activate: false });
  });

  it('the starter of a request may send 3 messages, then 403 request_pending', () => {
    expect(decide('pending', 'request', 0)).toEqual({ ok: true, activate: false });
    expect(decide('pending', 'request', 2)).toEqual({ ok: true, activate: false });
    expect(decide('pending', 'request', 3)).toEqual({ ok: false, code: 'request_pending' });
    expect(decide('pending', 'request', 9)).toEqual({ ok: false, code: 'request_pending' });
  });

  it('after a decline the starter stays pending and cannot send at all', () => {
    expect(decide('pending', 'declined', 0)).toEqual({ ok: false, code: 'request_pending' });
  });

  it("once the recipient's audience lets the starter in, the chat becomes active", () => {
    expect(decide('pending', 'request', 3, true)).toEqual({ ok: true, activate: true });
    // A decline is never overridden.
    expect(decide('pending', 'declined', 0, true)).toEqual({ ok: false, code: 'request_pending' });
  });

  it('replying to a request accepts it', () => {
    expect(decide('request', 'pending')).toEqual({ ok: true, activate: true });
    expect(decide('request', null)).toEqual({ ok: true, activate: true });
  });

  it('people who left or declined are not members', () => {
    expect(decide('left', null)).toEqual({ ok: false, code: 'not_member' });
    expect(decide('declined', 'pending')).toEqual({ ok: false, code: 'not_member' });
  });
});

describe('unread maths', () => {
  const msg = (id: string, minute: number, over: Partial<UnreadCandidate> = {}): UnreadCandidate => ({
    id,
    createdAt: at(minute),
    senderId: B,
    kind: 'text',
    deletedAt: null,
    ...over,
  });
  const state = { joinedAt: at(0), lastRead: null };

  it("counts other people's messages after the read pointer", () => {
    const msgs = [msg('a0000000-0000-4000-8000-000000000001', 1), msg('a0000000-0000-4000-8000-000000000002', 2), msg('a0000000-0000-4000-8000-000000000003', 3)];
    expect(unreadCount(msgs, A, state)).toBe(3);
    expect(unreadCount(msgs, A, { joinedAt: at(0), lastRead: { id: msgs[1]!.id, createdAt: msgs[1]!.createdAt } })).toBe(1);
    expect(unreadCount(msgs, A, { joinedAt: at(0), lastRead: { id: msgs[2]!.id, createdAt: msgs[2]!.createdAt } })).toBe(0);
  });

  it('never counts your own, system, deleted, pre-join or blocked messages', () => {
    expect(isUnread(msg('m1', 1, { senderId: A }), A, state, new Set())).toBe(false);
    expect(isUnread(msg('m2', 1, { kind: 'system', senderId: null }), A, state, new Set())).toBe(false);
    expect(isUnread(msg('m3', 1, { deletedAt: at(2) }), A, state, new Set())).toBe(false);
    expect(isUnread(msg('m4', -5), A, state, new Set())).toBe(false);
    expect(isUnread(msg('m5', 1), A, state, new Set([B]))).toBe(false);
    expect(isUnread(msg('m6', 1), A, state, new Set([C]))).toBe(true);
  });

  it('orders by time, then id, like the SQL row comparison', () => {
    const same = at(5);
    const pointer = { id: 'b0000000-0000-4000-8000-000000000005', createdAt: same };
    expect(isUnread(msg('b0000000-0000-4000-8000-000000000004', 5), A, { joinedAt: at(0), lastRead: pointer }, new Set())).toBe(false);
    expect(isUnread(msg('b0000000-0000-4000-8000-000000000006', 5), A, { joinedAt: at(0), lastRead: pointer }, new Set())).toBe(true);
  });

  it('the read pointer only moves forward', () => {
    const p = { id: 'b0000000-0000-4000-8000-000000000005', createdAt: at(5) };
    expect(canMoveReadPointer(null, p)).toBe(true);
    expect(canMoveReadPointer(p, { id: 'x', createdAt: at(4) })).toBe(false);
    expect(canMoveReadPointer(p, p)).toBe(false);
    expect(canMoveReadPointer(p, { id: 'b0000000-0000-4000-8000-000000000006', createdAt: at(5) })).toBe(true);
    expect(canMoveReadPointer(p, { id: 'a', createdAt: at(6) })).toBe(true);
  });

  it('the badge counts active, unmuted, unarchived chats; requests separately', () => {
    const chat = (over: Partial<Parameters<typeof unreadTotals>[0][number]>) => ({ status: 'active' as MemberStatus, muted: false, archived: false, hasMessages: true, unread: 0, ...over });
    expect(
      unreadTotals([
        chat({ unread: 3 }),
        chat({ unread: 2, status: 'pending' }),
        chat({ unread: 4, muted: true }),
        chat({ unread: 5, archived: true }),
        chat({ unread: 6, status: 'request' }),
        chat({ unread: 1, status: 'request' }),
        chat({ unread: 0, status: 'request', hasMessages: false }),
      ]),
    ).toEqual({ total: 5, requests: 2 });
    expect(unreadTotals([])).toEqual({ total: 0, requests: 0 });
  });
});

describe('read receipts', () => {
  const m = (userId: string, readReceipts: boolean, status: MemberStatus = 'active') => ({ userId, readReceipts, status });

  it('are seen only when both people have them on', () => {
    expect(readReceiptVisible(m(A, true), m(B, true))).toBe(true);
    expect(readReceiptVisible(m(A, false), m(B, true))).toBe(false);
    expect(readReceiptVisible(m(A, true), m(B, false))).toBe(false);
  });

  it('never inside an unanswered request, and never to yourself', () => {
    expect(readReceiptVisible(m(A, true, 'request'), m(B, true, 'pending'))).toBe(false);
    expect(readReceiptVisible(m(A, true), m(B, true, 'pending'))).toBe(false);
    expect(readReceiptVisible(m(A, true), m(A, true))).toBe(false);
  });
});

describe('realtime audiences', () => {
  const f = (userId: string, over: Partial<FanoutMember> = {}): FanoutMember => ({ userId, status: 'active', readReceipts: true, blocked: new Set(), ...over });

  it('messages go to every current member, the sender included; unread to the others', () => {
    const members = [f(A), f(B), f(C, { status: 'request' }), f(D, { status: 'left' })];
    expect(messageAudience(members)).toEqual([A, B, C]);
    expect(unreadAudience(members, A)).toEqual([B, C]);
    expect(unreadAudience(members, null)).toEqual([A, B, C]);
  });

  it('typing goes to the other active members, not to anyone who blocked the typist', () => {
    const members = [f(A), f(B), f(C, { blocked: new Set([A]) }), f(D, { status: 'request' })];
    expect(typingAudience(members, A)).toEqual([B]);
    expect(typingAudience([f(A, { status: 'pending' }), f(B, { status: 'request' })], A)).toEqual([]);
    expect(typingAudience(members, 'nobody')).toEqual([]);
  });

  it('read goes only when the reader shares receipts, to members who share theirs', () => {
    const members = [f(A), f(B), f(C, { readReceipts: false }), f(D, { status: 'request' })];
    expect(readAudience(members, A)).toEqual([B]);
    expect(readAudience([f(A, { readReceipts: false }), f(B)], A)).toEqual([]);
  });
});

describe('per-member settings and permissions', () => {
  it('pins up to 3 chats', () => {
    expect(canPin(0, false)).toBe(true);
    expect(canPin(2, false)).toBe(true);
    expect(canPin(3, false)).toBe(false);
    expect(canPin(3, true)).toBe(true);
  });

  it('edits own text messages within 15 minutes', () => {
    const m = { senderId: A, kind: 'text' as const, deletedAt: null, createdAt: at(0) };
    expect(editCheck(m, A, at(14))).toBe('ok');
    expect(editCheck(m, A, at(15.1))).toBe('edit_window_closed');
    expect(editCheck(m, B, at(1))).toBe('not_yours');
    expect(editCheck({ ...m, kind: 'photo' }, A, at(1))).toBe('not_editable');
    expect(editCheck({ ...m, deletedAt: at(1) }, A, at(2))).toBe('not_editable');
  });

  it("deletes own messages; group admins delete others'; system lines stay", () => {
    const theirs = { senderId: B, kind: 'text' as const };
    expect(canDeleteMessage({ senderId: A, kind: 'text' }, { userId: A, role: 'member' }, false)).toBe(true);
    expect(canDeleteMessage(theirs, { userId: A, role: 'member' }, true)).toBe(false);
    expect(canDeleteMessage(theirs, { userId: A, role: 'admin' }, true)).toBe(true);
    expect(canDeleteMessage(theirs, { userId: A, role: 'owner' }, true)).toBe(true);
    expect(canDeleteMessage(theirs, { userId: A, role: 'owner' }, false)).toBe(false);
    expect(canDeleteMessage({ senderId: null, kind: 'system' }, { userId: A, role: 'owner' }, true)).toBe(false);
  });

  it('a leaving owner hands over to the oldest admin, else the oldest active member', () => {
    const row = (userId: string, role: 'owner' | 'admin' | 'member', minute: number, status: MemberStatus = 'active') => ({ userId, role, status, joinedAt: at(minute) });
    expect(nextOwner([row(A, 'owner', 0), row(B, 'member', 1), row(C, 'admin', 5), row(D, 'admin', 3)], A)).toBe(D);
    expect(nextOwner([row(A, 'owner', 0), row(C, 'member', 5), row(B, 'member', 1)], A)).toBe(B);
    expect(nextOwner([row(A, 'owner', 0), row(B, 'member', 1, 'request'), row(C, 'admin', 2, 'left')], A)).toBeNull();
  });
});

describe('presence', () => {
  const subject = (over: Partial<PresenceSubject> = {}): PresenceSubject => ({ shareLive: true, isPrivate: false, orbit: 'everyone', following: false, blocked: false, ...over });
  const live = (updatedMinutesAgo: number): LiveRow => ({ sport: 'run', startedAt: at(-30), movingSeconds: 1500, distanceM: 4800, updatedAt: at(-updatedMinutesAgo) });

  it('follows the Orbit section and private accounts', () => {
    expect(orbitVisible(subject())).toBe(true);
    expect(orbitVisible(subject({ orbit: 'followers' }))).toBe(false);
    expect(orbitVisible(subject({ orbit: 'followers', following: true }))).toBe(true);
    expect(orbitVisible(subject({ orbit: 'only_me', following: true }))).toBe(false);
    expect(orbitVisible(subject({ isPrivate: true }))).toBe(false);
    expect(orbitVisible(subject({ isPrivate: true, following: true }))).toBe(true);
    expect(orbitVisible(subject({ blocked: true, following: true }))).toBe(false);
  });

  it('is null unless they share live sessions', () => {
    expect(presenceFor(subject({ shareLive: false }), live(1), true, NOW)).toBeNull();
    expect(presenceFor(subject({ orbit: 'only_me' }), live(1), true, NOW)).toBeNull();
    expect(presenceFor(subject(), null, true, NOW)).toEqual({ live: null, movedToday: true });
  });

  it('counts a live session only while it was updated in the last 10 minutes', () => {
    expect(liveNow(live(9), NOW)).toEqual({ sport: 'run', startedAt: at(-30).toISOString(), movingSeconds: 1500, distanceM: 4800 });
    expect(liveNow(live(11), NOW)).toBeNull();
    expect(presenceFor(subject(), live(11), false, NOW)).toEqual({ live: null, movedToday: false });
  });

  it('ranks moving now: live first (newest start), then moved today (latest), at most 20', () => {
    const c = (id: string, over: { shareLive?: boolean; live?: LiveRow | null; lastMovedAt?: Date | null }) => ({ user: id, shareLive: true, live: null, lastMovedAt: null, ...over });
    const early = { ...live(1), startedAt: at(-60) };
    const ranked = rankMovingNow(
      [
        c('moved-early', { lastMovedAt: at(-300) }),
        c('live-early', { live: early }),
        c('nothing', {}),
        c('stale-live', { live: live(30) }),
        c('live-hidden', { shareLive: false, live: live(1), lastMovedAt: at(-200) }),
        c('live-late', { live: live(1) }),
        c('moved-late', { lastMovedAt: at(-100) }),
      ],
      NOW,
    );
    expect(ranked.map((r) => r.user)).toEqual(['live-late', 'live-early', 'moved-late', 'live-hidden', 'moved-early']);
    expect(ranked[0]!.presence.live).not.toBeNull();
    expect(ranked[3]!.presence).toEqual({ live: null, movedToday: true });
    const many = Array.from({ length: 30 }, (_, i) => c(`p${i}`, { lastMovedAt: at(-i) }));
    expect(rankMovingNow(many, NOW)).toHaveLength(20);
  });
});

describe('previews', () => {
  const p = (over: Partial<Parameters<typeof messagePreview>[0]>) => ({ kind: 'text' as const, body: '', photoCount: 0, shareTitle: null, deleted: false, ...over });

  it('inbox and reply previews: text, "Photo", or the card title', () => {
    expect(messagePreview(p({ body: '  See you\nat 6?  ' }))).toBe('See you at 6?');
    expect(messagePreview(p({ kind: 'photo', photoCount: 1 }))).toBe('Photo');
    expect(messagePreview(p({ kind: 'photo', photoCount: 3 }))).toBe('3 photos');
    expect(messagePreview(p({ kind: 'photo', photoCount: 1, body: 'Summit!' }))).toBe('Summit!');
    expect(messagePreview(p({ kind: 'share', shareTitle: 'Morning run' }))).toBe('Morning run');
    expect(messagePreview(p({ body: 'gone', deleted: true }))).toBe('Message deleted');
  });

  it('clips to 120 characters with an ellipsis', () => {
    const long = 'a'.repeat(200);
    expect(clip(long)).toHaveLength(120);
    expect(clip(long).endsWith('…')).toBe(true);
    expect(clip('short')).toBe('short');
  });

  it('push previews: the text, "Sent a photo" or "Shared a run"', () => {
    expect(pushPreview({ kind: 'text', body: 'Run at 6?', photoCount: 0, shareNoun: null })).toBe('Run at 6?');
    expect(pushPreview({ kind: 'photo', body: 'caption', photoCount: 1, shareNoun: null })).toBe('Sent a photo');
    expect(pushPreview({ kind: 'photo', body: '', photoCount: 2, shareNoun: null })).toBe('Sent 2 photos');
    expect(pushPreview({ kind: 'share', body: '', photoCount: 0, shareNoun: shareNoun('activity', 'run') })).toBe('Shared a run');
    expect(pushPreview({ kind: 'share', body: '', photoCount: 0, shareNoun: shareNoun('activity', 'gym') })).toBe('Shared a workout');
    expect(pushPreview({ kind: 'share', body: '', photoCount: 0, shareNoun: shareNoun('activity', 'yoga') })).toBe('Shared a yoga session');
    expect(pushPreview({ kind: 'share', body: '', photoCount: 0, shareNoun: shareNoun('record') })).toBe('Shared a record');
    expect(pushPreview({ kind: 'share', body: '', photoCount: 0, shareNoun: shareNoun('live_class') })).toBe('Shared a live class');
    expect(pushPreview({ kind: 'share', body: '', photoCount: 0, shareNoun: shareNoun('routine') })).toBe('Shared a routine');
  });
});

describe('push planning', () => {
  const r = (userId: string, over: Partial<PushRecipient> = {}): PushRecipient => ({
    userId,
    status: 'active',
    muted: false,
    previews: true,
    requestNotified: false,
    blockedSender: false,
    ...over,
  });
  const msg = { conversationId: 'c1', senderId: A, senderName: 'Riya', groupTitle: null, preview: 'Run at 6?' };

  it('direct: the sender name as title, the preview as body, a deep link as data', () => {
    expect(planMessagePush(msg, [r(A), r(B)])).toEqual([
      { userId: B, title: 'Riya', body: 'Run at 6?', data: { url: '/share/c1', conversationId: 'c1' }, markRequestNotified: false },
    ]);
  });

  it('group: "Sender · Group"; previews off says "New message"', () => {
    const plans = planMessagePush({ ...msg, groupTitle: 'Sunrise Runners' }, [r(B), r(C, { previews: false })]);
    expect(plans.map((p) => [p.userId, p.title, p.body])).toEqual([
      [B, 'Riya · Sunrise Runners', 'Run at 6?'],
      [C, 'Riya · Sunrise Runners', 'New message'],
    ]);
  });

  it('skips muted chats, people who left or declined, and people who blocked the sender', () => {
    const plans = planMessagePush(msg, [r(B, { muted: true }), r(C, { status: 'left' }), r(D, { blockedSender: true }), r('e', { status: 'declined' })]);
    expect(plans).toEqual([]);
  });

  it('a request pushes once, without the text', () => {
    expect(planMessagePush(msg, [r(B, { status: 'request' })])).toEqual([
      { userId: B, title: 'Message request', body: 'Riya wants to message you', data: { url: '/share/c1', conversationId: 'c1' }, markRequestNotified: true },
    ]);
    expect(planMessagePush(msg, [r(B, { status: 'request', requestNotified: true })])).toEqual([]);
  });
});

describe('typing throttle', () => {
  it('lets one event through per key every 3 seconds', () => {
    let t = 0;
    const th = new Throttle(3000, () => t);
    expect(th.hit('c:a')).toBe(true);
    t = 1000;
    expect(th.hit('c:a')).toBe(false);
    expect(th.hit('c:b')).toBe(true);
    t = 3000;
    expect(th.hit('c:a')).toBe(true);
    t = 5999;
    expect(th.hit('c:a')).toBe(false);
  });
});
