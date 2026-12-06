import type { ChatStreamEvent, UserSummary } from '@fitcraft/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessChatHub, PING_FRAME, sseFrame, type HubConnection } from './hub';
import { readAudience, typingAudience, type FanoutMember } from './rules';

const A = 'user-a';
const B = 'user-b';
const C = 'user-c';

/** A fake stream that records what it was sent. */
function conn() {
  const frames: string[] = [];
  let closed = false;
  const c: HubConnection & { frames: string[]; closed: () => boolean } = {
    frames,
    closed: () => closed,
    write: (f) => {
      if (closed) throw new Error('closed');
      frames.push(f);
    },
    close: () => {
      closed = true;
    },
  };
  return c;
}

const unread = (total: number): ChatStreamEvent => ({ type: 'unread', counts: { total, requests: 0 } });
const user = (id: string): UserSummary => ({ id, handle: id, displayName: id, avatarUrl: null, isVerifiedExpert: false });

afterEach(() => {
  vi.useRealTimers();
});

describe('sse frames', () => {
  it('names the event and sends the event as JSON', () => {
    expect(sseFrame(unread(3))).toBe('event: unread\ndata: {"type":"unread","counts":{"total":3,"requests":0}}\n\n');
    expect(PING_FRAME).toBe(': ping\n\n');
  });
});

describe('InProcessChatHub', () => {
  it('delivers each event to every stream of its member and nobody else', () => {
    const hub = new InProcessChatHub();
    const a1 = conn();
    const a2 = conn();
    const b = conn();
    hub.connect(A, a1);
    hub.connect(A, a2);
    hub.connect(B, b);
    hub.publish([
      { userId: A, event: unread(1) },
      { userId: C, event: unread(9) },
    ]);
    expect(a1.frames).toEqual([sseFrame(unread(1))]);
    expect(a2.frames).toEqual([sseFrame(unread(1))]);
    expect(b.frames).toEqual([]);
    expect(hub.isListening(A)).toBe(true);
    expect(hub.isListening(C)).toBe(false);
    hub.onModuleDestroy();
  });

  it('keeps at most 5 streams per member, closing the oldest', () => {
    const hub = new InProcessChatHub();
    const streams = Array.from({ length: 6 }, () => conn());
    for (const s of streams) hub.connect(A, s);
    expect(hub.connectionCount(A)).toBe(5);
    expect(streams[0]!.closed()).toBe(true);
    hub.publish([{ userId: A, event: unread(2) }]);
    expect(streams[0]!.frames).toEqual([]);
    expect(streams.slice(1).every((s) => s.frames.length === 1)).toBe(true);
    hub.onModuleDestroy();
  });

  it('cleans up on close, and drops streams that fail to write', () => {
    const hub = new InProcessChatHub();
    const a = conn();
    const off = hub.connect(A, a);
    off();
    off();
    expect(hub.connectionCount()).toBe(0);
    expect(hub.isListening(A)).toBe(false);

    const broken = conn();
    const ok = conn();
    hub.connect(B, broken);
    hub.connect(B, ok);
    broken.close();
    hub.publish([{ userId: B, event: unread(1) }]);
    expect(hub.connectionCount(B)).toBe(1);
    expect(ok.frames).toHaveLength(1);
    hub.onModuleDestroy();
  });

  it('pings every stream every 25 seconds while any is open', () => {
    vi.useFakeTimers();
    const hub = new InProcessChatHub();
    const a = conn();
    const b = conn();
    const offA = hub.connect(A, a);
    hub.connect(B, b);
    vi.advanceTimersByTime(25_000);
    expect(a.frames).toEqual([PING_FRAME]);
    expect(b.frames).toEqual([PING_FRAME]);
    offA();
    vi.advanceTimersByTime(25_000);
    expect(a.frames).toHaveLength(1);
    expect(b.frames).toHaveLength(2);
    hub.onModuleDestroy();
    expect(b.closed()).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(b.frames).toHaveLength(2);
  });
});

describe('fan-out to the right members', () => {
  const f = (userId: string, over: Partial<FanoutMember> = {}): FanoutMember => ({ userId, status: 'active', readReceipts: true, blocked: new Set(), ...over });

  it('typing reaches only the other active members', () => {
    const hub = new InProcessChatHub();
    const streams = { [A]: conn(), [B]: conn(), [C]: conn() };
    for (const [id, s] of Object.entries(streams)) hub.connect(id, s);
    const event: ChatStreamEvent = { type: 'typing', conversationId: 'c1', user: user(A) };
    hub.publish(typingAudience([f(A), f(B), f(C, { status: 'request' })], A).map((userId) => ({ userId, event })));
    expect(streams[A]!.frames).toEqual([]);
    expect(streams[B]!.frames).toEqual([sseFrame(event)]);
    expect(streams[C]!.frames).toEqual([]);
    hub.onModuleDestroy();
  });

  it('read reaches only members who share read receipts', () => {
    const hub = new InProcessChatHub();
    const streams = { [A]: conn(), [B]: conn(), [C]: conn() };
    for (const [id, s] of Object.entries(streams)) hub.connect(id, s);
    const event: ChatStreamEvent = { type: 'read', conversationId: 'c1', userId: A, messageId: 'm1', at: '2026-11-18T06:00:00.000Z' };
    hub.publish(readAudience([f(A), f(B), f(C, { readReceipts: false })], A).map((userId) => ({ userId, event })));
    expect(streams[B]!.frames).toEqual([sseFrame(event)]);
    expect(streams[A]!.frames).toEqual([]);
    expect(streams[C]!.frames).toEqual([]);

    // A reader with receipts off tells nobody.
    hub.publish(readAudience([f(A, { readReceipts: false }), f(B), f(C)], A).map((userId) => ({ userId, event })));
    expect(streams[B]!.frames).toHaveLength(1);
    hub.onModuleDestroy();
  });
});
