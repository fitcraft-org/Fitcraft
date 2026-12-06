import {
  type ConversationKind,
  DM_AUDIENCE,
  MESSAGE_EDIT_MINUTES,
  PINNED_CONVERSATIONS_MAX,
  REQUEST_MESSAGES_MAX,
  type ChatPresence,
  type DmAudience,
  type MessageKind,
  type MessagingSettings,
  type SectionAudience,
  type ShareType,
  type Sport,
  type UnreadCounts,
} from '@fitcraft/shared';
import { sectionVisible } from '../users/privacy';

/**
 * Pure rules behind the Share tab: who can start a chat, request limits,
 * unread maths, read receipts, presence, previews, push wording and who gets
 * each realtime event. Nothing here reads the database or the clock.
 */

export type MemberRole = 'owner' | 'admin' | 'member';
/**
 * `request`: someone outside your audience started it (or added you) and you have not accepted.
 * `pending`: you started it and they have not accepted. `declined` and `left` are no longer in it.
 */
export type MemberStatus = 'active' | 'request' | 'pending' | 'declined' | 'left';

/** Statuses that make someone part of a chat: they see it, its messages and its events. */
export const CURRENT_STATUSES = ['active', 'request', 'pending'] as const satisfies readonly MemberStatus[];
export const isCurrent = (s: MemberStatus) => (CURRENT_STATUSES as readonly MemberStatus[]).includes(s);
export const isAdmin = (role: MemberRole) => role === 'owner' || role === 'admin';

/**
 * Chats that belong to something else (a Circle, a pact, a club or a
 * challenge): who is in them follows that, so nobody adds, removes or
 * promotes people in the chat itself, and the name and photo stay as they are.
 */
export const isManagedKind = (kind: ConversationKind) => kind !== 'direct' && kind !== 'group';

// ---------------------------------------------------------------- settings

export const DEFAULT_MESSAGING: MessagingSettings = { audience: 'following', readReceipts: true, previews: true };

/** The stored columns, read defensively: unknown values fall back to the defaults. */
export function normalizeMessaging(row: { dmAudience: unknown; readReceipts: boolean | null; messagePreviews: boolean | null }): MessagingSettings {
  const audience = (DM_AUDIENCE as readonly unknown[]).includes(row.dmAudience) ? (row.dmAudience as DmAudience) : DEFAULT_MESSAGING.audience;
  return {
    audience,
    readReceipts: row.readReceipts ?? DEFAULT_MESSAGING.readReceipts,
    previews: row.messagePreviews ?? DEFAULT_MESSAGING.previews,
  };
}

// ---------------------------------------------------------------- who can start a chat

/** Direct chats are unique per pair: the two ids sorted and joined. */
export function directKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export interface ReachInput {
  /** The recipient's `messaging.audience`. */
  audience: DmAudience;
  /** The recipient follows the starter (accepted). */
  recipientFollowsStarter: boolean;
  /** The starter follows the recipient (accepted). */
  starterFollowsRecipient: boolean;
}

/**
 * Whether the starter lands straight in the recipient's chats (otherwise in
 * Requests). Blocks are checked before this and always win (403 `blocked`).
 * `following` = people the recipient follows; `followers` = people who follow
 * the recipient; `everyone` = anyone.
 */
export function canReachDirectly(r: ReachInput): boolean {
  if (r.audience === 'everyone') return true;
  if (r.audience === 'followers') return r.starterFollowsRecipient;
  return r.recipientFollowsStarter;
}

/** Statuses for a new direct chat. In a group the adder is already active and the added person gets `recipient`. */
export function startStatuses(allowed: boolean): { starter: 'active' | 'pending'; recipient: 'active' | 'request' } {
  return allowed ? { starter: 'active', recipient: 'active' } : { starter: 'pending', recipient: 'request' };
}

export type SendDecision =
  | { ok: true; /** Make both sides active before sending (an accept, or the starter is now within the audience). */ activate: boolean }
  | { ok: false; code: 'not_member' | 'request_pending' };

/**
 * Whether a member may send now.
 * - `request`: sending (replying) accepts the chat.
 * - `pending` (direct only): up to `REQUEST_MESSAGES_MAX` messages until the other
 *   side accepts; none once they declined. If the recipient's audience now lets
 *   the starter in (say they followed back), the chat simply becomes active.
 */
export function sendDecision(input: {
  myStatus: MemberStatus;
  /** The other person's status in a direct chat; null in groups. */
  otherStatus: MemberStatus | null;
  /** Non-system messages the member has sent in this chat so far. */
  sentSoFar: number;
  /** The recipient's audience lets the starter in right now. */
  nowAllowed: boolean;
}): SendDecision {
  const { myStatus, otherStatus } = input;
  if (!isCurrent(myStatus)) return { ok: false, code: 'not_member' };
  if (myStatus === 'request') return { ok: true, activate: true };
  if (myStatus === 'pending') {
    if (otherStatus === 'declined' || otherStatus === 'left') return { ok: false, code: 'request_pending' };
    if (input.nowAllowed && otherStatus === 'request') return { ok: true, activate: true };
    if (input.sentSoFar >= REQUEST_MESSAGES_MAX) return { ok: false, code: 'request_pending' };
    return { ok: true, activate: false };
  }
  return { ok: true, activate: false };
}

// ---------------------------------------------------------------- unread maths

export interface Position {
  id: string;
  createdAt: Date;
}

/** Messages are ordered by (createdAt, id), like the SQL `(created_at, id)` row comparison. */
export function isAfter(a: Position, b: Position): boolean {
  const d = a.createdAt.getTime() - b.createdAt.getTime();
  return d > 0 || (d === 0 && a.id > b.id);
}

/** The read pointer only moves forward. */
export function canMoveReadPointer(current: Position | null, next: Position): boolean {
  return !current || isAfter(next, current);
}

export interface UnreadCandidate extends Position {
  senderId: string | null;
  kind: MessageKind;
  deletedAt: Date | null;
}

export interface ReadState {
  /** Messages before this are not shown to the member and never count. */
  joinedAt: Date;
  lastRead: Position | null;
}

/**
 * A message is unread for a member when someone else sent it (not a system
 * line), it is not deleted, it arrived after they joined and after their read
 * pointer, and they have not blocked its sender.
 */
export function isUnread(m: UnreadCandidate, viewerId: string, state: ReadState, blockedByViewer: ReadonlySet<string>): boolean {
  if (m.kind === 'system' || m.senderId == null || m.senderId === viewerId) return false;
  if (m.deletedAt) return false;
  if (m.createdAt.getTime() < state.joinedAt.getTime()) return false;
  if (blockedByViewer.has(m.senderId)) return false;
  return !state.lastRead || isAfter(m, state.lastRead);
}

export function unreadCount(
  messages: readonly UnreadCandidate[],
  viewerId: string,
  state: ReadState,
  blockedByViewer: ReadonlySet<string> = new Set(),
): number {
  return messages.reduce((n, m) => n + (isUnread(m, viewerId, state, blockedByViewer) ? 1 : 0), 0);
}

export interface InboxChat {
  status: MemberStatus;
  muted: boolean;
  archived: boolean;
  /** Direct chats only show once they have a message. */
  hasMessages: boolean;
  unread: number;
}

/**
 * The Share tab badge: unread messages in chats you are in (active, or ones
 * you started), not muted and not archived. `requests`: chats waiting in Requests.
 */
export function unreadTotals(chats: readonly InboxChat[]): UnreadCounts {
  let total = 0;
  let requests = 0;
  for (const c of chats) {
    if (!c.hasMessages) continue;
    if (c.status === 'request') requests += 1;
    else if ((c.status === 'active' || c.status === 'pending') && !c.muted && !c.archived) total += c.unread;
  }
  return { total, requests };
}

// ---------------------------------------------------------------- read receipts

export interface ReceiptMember {
  userId: string;
  status: MemberStatus;
  readReceipts: boolean;
}

/**
 * Whether `viewer` may see how far `reader` has read: both have read receipts
 * on and both are active (no "Seen" inside an unanswered request).
 */
export function readReceiptVisible(reader: ReceiptMember, viewer: ReceiptMember): boolean {
  return reader.userId !== viewer.userId && reader.readReceipts && viewer.readReceipts && reader.status === 'active' && viewer.status === 'active';
}

// ---------------------------------------------------------------- realtime audiences

export interface FanoutMember extends ReceiptMember {
  /** Ids this member has blocked. */
  blocked: ReadonlySet<string>;
}

/** `message` / `message_updated` / `conversation`: every current member, the sender too (their other phones). */
export function messageAudience(members: readonly FanoutMember[]): string[] {
  return members.filter((m) => isCurrent(m.status)).map((m) => m.userId);
}

/** `unread`: current members other than the sender, whose counts change. */
export function unreadAudience(members: readonly FanoutMember[], senderId: string | null): string[] {
  return members.filter((m) => isCurrent(m.status) && m.userId !== senderId).map((m) => m.userId);
}

/** `typing`: the other active members, never one who blocked the typist; nothing while the typist is not active. */
export function typingAudience(members: readonly FanoutMember[], typistId: string): string[] {
  const typist = members.find((m) => m.userId === typistId);
  if (!typist || typist.status !== 'active') return [];
  return members.filter((m) => m.userId !== typistId && m.status === 'active' && !m.blocked.has(typistId)).map((m) => m.userId);
}

/** `read`: only when the reader shares receipts, and only to members who share theirs too. */
export function readAudience(members: readonly FanoutMember[], readerId: string): string[] {
  const reader = members.find((m) => m.userId === readerId);
  if (!reader) return [];
  return members.filter((m) => readReceiptVisible(reader, m)).map((m) => m.userId);
}

// ---------------------------------------------------------------- per-member settings

/** Pinning one more chat is allowed under the limit; re-pinning a pinned chat is a no-op. */
export function canPin(pinnedCount: number, alreadyPinned: boolean): boolean {
  return alreadyPinned || pinnedCount < PINNED_CONVERSATIONS_MAX;
}

export type EditCheck = 'ok' | 'not_yours' | 'not_editable' | 'edit_window_closed';

/** Only your own text messages, not deleted, within `MESSAGE_EDIT_MINUTES` of sending. */
export function editCheck(m: { senderId: string | null; kind: MessageKind; deletedAt: Date | null; createdAt: Date }, userId: string, now: Date): EditCheck {
  if (m.senderId !== userId) return 'not_yours';
  if (m.kind !== 'text' || m.deletedAt) return 'not_editable';
  if (now.getTime() - m.createdAt.getTime() > MESSAGE_EDIT_MINUTES * 60_000) return 'edit_window_closed';
  return 'ok';
}

/** Your own messages; in groups, owners and admins may also remove anyone's. System lines stay. */
export function canDeleteMessage(m: { senderId: string | null; kind: MessageKind }, actor: { userId: string; role: MemberRole }, isGroup: boolean): boolean {
  if (m.kind === 'system') return false;
  if (m.senderId === actor.userId) return true;
  return isGroup && isAdmin(actor.role);
}

/** Who becomes owner when the owner leaves: the longest-standing active admin, else the longest-standing active member. */
export function nextOwner(members: readonly { userId: string; role: MemberRole; status: MemberStatus; joinedAt: Date }[], leavingId: string): string | null {
  const stay = members
    .filter((m) => m.userId !== leavingId && m.status === 'active')
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime() || (a.userId < b.userId ? -1 : 1));
  return (stay.find((m) => m.role === 'admin') ?? stay[0])?.userId ?? null;
}

// ---------------------------------------------------------------- presence

/** A live status counts while updated within this long. */
export const LIVE_FRESH_MS = 10 * 60_000;

export interface PresenceSubject {
  shareLive: boolean;
  isPrivate: boolean;
  orbit: SectionAudience;
  /** The viewer follows them (accepted). */
  following: boolean;
  /** A block either way. */
  blocked: boolean;
}

export interface LiveRow {
  sport: Sport;
  startedAt: Date;
  movingSeconds: number;
  distanceM: number;
  updatedAt: Date;
}

/** A live session still being updated, as `ChatPresence.live`. */
export function liveNow(live: LiveRow | null, now: Date): ChatPresence['live'] {
  if (!live || now.getTime() - live.updatedAt.getTime() > LIVE_FRESH_MS) return null;
  return { sport: live.sport, startedAt: live.startedAt.toISOString(), movingSeconds: live.movingSeconds, distanceM: live.distanceM };
}

/** Their Orbit is visible to you: no block, a private account only to approved followers, then the Orbit section audience. */
export function orbitVisible(s: Omit<PresenceSubject, 'shareLive'>): boolean {
  if (s.blocked) return false;
  if (s.isPrivate && !s.following) return false;
  return sectionVisible(s.orbit, { self: false, following: s.following });
}

/**
 * Presence on a direct chat: only when they share live sessions and their
 * Orbit is visible to you; `movedToday` counts only sessions you may see.
 */
export function presenceFor(s: PresenceSubject, live: LiveRow | null, movedToday: boolean, now: Date): ChatPresence | null {
  if (!s.shareLive || !orbitVisible(s)) return null;
  return { live: liveNow(live, now), movedToday };
}

export interface MovingCandidate<U> {
  user: U;
  shareLive: boolean;
  live: LiveRow | null;
  /** Latest visible session today (their time zone), if any. */
  lastMovedAt: Date | null;
}

/** "Moving now": live first (newest start first), then moved today (latest first); nobody else. */
export function rankMovingNow<U>(candidates: readonly MovingCandidate<U>[], now: Date, limit = 20): { user: U; presence: ChatPresence }[] {
  const rows = candidates
    .map((c) => ({ c, live: c.shareLive ? liveNow(c.live, now) : null }))
    .filter((r) => r.live || r.c.lastMovedAt);
  rows.sort((a, b) => {
    if (!!a.live !== !!b.live) return a.live ? -1 : 1;
    if (a.live && b.live) return Date.parse(b.live.startedAt) - Date.parse(a.live.startedAt);
    return (b.c.lastMovedAt?.getTime() ?? 0) - (a.c.lastMovedAt?.getTime() ?? 0);
  });
  return rows.slice(0, limit).map((r) => ({ user: r.c.user, presence: { live: r.live, movedToday: r.c.lastMovedAt != null } }));
}

// ---------------------------------------------------------------- previews and push

export const PREVIEW_MAX = 120;

/** One line, at most `max` characters, with an ellipsis when cut. */
export function clip(text: string, max = PREVIEW_MAX): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

export interface PreviewSource {
  kind: MessageKind;
  body: string;
  photoCount: number;
  /** The shared card's title, for shares. */
  shareTitle: string | null;
  deleted: boolean;
}

/** Inbox and reply preview: the text, "Photo", or the shared card's title. */
export function messagePreview(m: PreviewSource): string {
  if (m.deleted) return 'Message deleted';
  if (m.kind === 'photo') return m.body.trim() ? clip(m.body) : m.photoCount > 1 ? `${m.photoCount} photos` : 'Photo';
  if (m.kind === 'share') return clip(m.shareTitle ?? '') || 'Shared a card';
  return clip(m.body);
}

const SPORT_NOUN: Partial<Record<Sport, string>> = {
  run: 'run',
  trail_run: 'trail run',
  treadmill: 'treadmill run',
  walk: 'walk',
  hike: 'hike',
  ride: 'ride',
  indoor_ride: 'ride',
  swim: 'swim',
  open_water_swim: 'swim',
  yoga: 'yoga session',
};

const SHARE_NOUN: Partial<Record<ShareType, string>> = { live_class: 'live class', life_story: 'real story' };

/** What a share is called in a push: "run", "workout", "post", "record", "live class"… */
export function shareNoun(type: ShareType, sport?: Sport | null): string {
  if (type === 'activity') return (sport && SPORT_NOUN[sport]) ?? 'workout';
  return SHARE_NOUN[type] ?? type;
}

const withArticle = (noun: string) => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;

/** Push body when previews are on: the text, "Sent a photo" or "Shared a run". */
export function pushPreview(m: { kind: MessageKind; body: string; photoCount: number; shareNoun: string | null }): string {
  if (m.kind === 'photo') return m.photoCount > 1 ? `Sent ${m.photoCount} photos` : 'Sent a photo';
  if (m.kind === 'share') return `Shared ${withArticle(m.shareNoun ?? 'post')}`;
  return clip(m.body);
}

export interface PushRecipient {
  userId: string;
  status: MemberStatus;
  muted: boolean;
  /** Their `messaging.previews`. */
  previews: boolean;
  /** The one request push was already sent. */
  requestNotified: boolean;
  /** They blocked the sender. */
  blockedSender: boolean;
}

export interface PushPlan {
  userId: string;
  title: string;
  body: string;
  data: { url: string; conversationId: string };
  /** Remember that the request push went out, so it is sent once. */
  markRequestNotified: boolean;
}

/**
 * One push per recipient for a new message. Muted chats, the sender, people
 * who left or declined and people who blocked the sender get nothing. A
 * request pushes once ("Riya wants to message you"), not per message.
 */
export function planMessagePush(
  msg: { conversationId: string; senderId: string; senderName: string; groupTitle: string | null; preview: string },
  recipients: readonly PushRecipient[],
): PushPlan[] {
  const data = { url: `/share/${msg.conversationId}`, conversationId: msg.conversationId };
  const out: PushPlan[] = [];
  for (const r of recipients) {
    if (r.userId === msg.senderId || !isCurrent(r.status) || r.muted || r.blockedSender) continue;
    if (r.status === 'request') {
      if (r.requestNotified) continue;
      out.push({ userId: r.userId, title: msg.groupTitle ?? 'Message request', body: `${msg.senderName} wants to message you`, data, markRequestNotified: true });
      continue;
    }
    out.push({
      userId: r.userId,
      title: msg.groupTitle ? `${msg.senderName} · ${msg.groupTitle}` : msg.senderName,
      body: r.previews ? msg.preview : 'New message',
      data,
      markRequestNotified: false,
    });
  }
  return out;
}

// ---------------------------------------------------------------- typing throttle

/** At most one hit per key per window (typing: one event per member per chat every 3 s). */
export class Throttle {
  private readonly last = new Map<string, number>();

  constructor(
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** True when this hit should go through. */
  hit(key: string): boolean {
    const t = this.now();
    const prev = this.last.get(key);
    if (prev != null && t - prev < this.windowMs) return false;
    this.last.set(key, t);
    if (this.last.size > 10_000) this.sweep(t);
    return true;
  }

  private sweep(t: number) {
    for (const [k, v] of this.last) if (t - v >= this.windowMs) this.last.delete(k);
  }
}

export const TYPING_THROTTLE_MS = 3_000;
/** Per member: messages a minute, new chats a day. */
export const MESSAGES_PER_MINUTE = 30;
export const CONVERSATIONS_PER_DAY = 30;
