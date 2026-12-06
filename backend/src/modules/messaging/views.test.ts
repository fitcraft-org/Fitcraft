import type { UserSummary } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import { listNames, replyOf, reportSnapshot, systemLine, tallyReactions, viewMessage, type MessageRecord } from './views';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

const riya: UserSummary = { id: A, handle: 'riya', displayName: 'Riya Kapoor', avatarUrl: null, isVerifiedExpert: false };

const record = (over: Partial<MessageRecord> = {}): MessageRecord => ({
  id: 'm1',
  conversationId: 'c1',
  senderId: A,
  clientId: 'client-1',
  kind: 'text',
  body: 'Run at 6?',
  photoUrls: [],
  share: null,
  replyTo: null,
  reactions: [],
  editedAt: null,
  deletedAt: null,
  createdAt: new Date('2026-11-18T06:00:00Z'),
  sender: riya,
  ...over,
});

describe('viewMessage', () => {
  it("is the sender's own view: mine and clientId", () => {
    const v = viewMessage(record(), A);
    expect(v.mine).toBe(true);
    expect(v.clientId).toBe('client-1');
    expect(v.fromBlocked).toBe(false);
  });

  it('hides clientId from everyone else', () => {
    const v = viewMessage(record(), B);
    expect(v.mine).toBe(false);
    expect(v.clientId).toBeNull();
  });

  it('flags senders the viewer blocked', () => {
    expect(viewMessage(record(), B, new Set([A])).fromBlocked).toBe(true);
    expect(viewMessage(record(), B, new Set([C])).fromBlocked).toBe(false);
  });

  it('empties deleted messages for everyone', () => {
    const v = viewMessage(
      record({
        deletedAt: new Date('2026-11-18T06:05:00Z'),
        photoUrls: ['https://x/p.jpg'],
        reactions: [{ reaction: 'fire', userId: B }],
        replyTo: { id: 'm0', senderName: 'Arjun', preview: 'hi' },
      }),
      B,
    );
    expect(v).toMatchObject({ body: '', photoUrls: [], share: null, replyTo: null, reactions: [], deletedAt: '2026-11-18T06:05:00.000Z' });
  });

  it('tallies reactions in a fixed order with mine', () => {
    const rows = [
      { reaction: 'fire' as const, userId: B },
      { reaction: 'cheer' as const, userId: C },
      { reaction: 'fire' as const, userId: A },
    ];
    expect(tallyReactions(rows, A)).toEqual([
      { reaction: 'cheer', count: 1, mine: false },
      { reaction: 'fire', count: 2, mine: true },
    ]);
    expect(viewMessage(record({ reactions: rows }), C).reactions).toEqual([
      { reaction: 'cheer', count: 1, mine: true },
      { reaction: 'fire', count: 2, mine: false },
    ]);
  });
});

describe('quotes, snapshots and system lines', () => {
  it('quotes a reply target by its preview', () => {
    const base = { id: 'm0', kind: 'text' as const, body: 'Morning!', photoCount: 0, shareTitle: null, deletedAt: null, senderName: 'Arjun' };
    expect(replyOf(base)).toEqual({ id: 'm0', senderName: 'Arjun', preview: 'Morning!' });
    expect(replyOf({ ...base, kind: 'photo', body: '' , photoCount: 1 }).preview).toBe('Photo');
    expect(replyOf({ ...base, kind: 'share', body: '', shareTitle: 'New best · 5 km' }).preview).toBe('New best · 5 km');
    expect(replyOf({ ...base, deletedAt: new Date() }).preview).toBe('Message deleted');
    expect(replyOf({ ...base, senderName: null }).senderName).toBe('FitCraft');
  });

  it('snapshots a reported message for moderators', () => {
    expect(reportSnapshot(record())).toBe('@riya: Run at 6?');
    expect(reportSnapshot(record({ kind: 'photo', body: '', photoUrls: ['https://m/a.jpg', 'https://m/b.jpg'] }))).toBe('@riya: [2 photos: https://m/a.jpg https://m/b.jpg]');
    expect(
      reportSnapshot(
        record({
          kind: 'share',
          body: 'look',
          share: { type: 'activity', id: 'x', title: 'Morning run', subtitle: null, metric: null, tone: null, imageUrl: null, polyline: null, url: '/activity/x' },
        }),
      ),
    ).toBe('@riya: look [shared activity: Morning run (/activity/x)]');
    expect(reportSnapshot(record({ deletedAt: new Date() }))).toBe('@riya: (deleted)');
  });

  it('lists names naturally', () => {
    expect(listNames(['Arjun'])).toBe('Arjun');
    expect(listNames(['Arjun', 'Meera'])).toBe('Arjun and Meera');
    expect(listNames(['Arjun', 'Meera', 'Kabir'])).toBe('Arjun, Meera and Kabir');
    expect(listNames(['Arjun', 'Meera', 'Kabir', 'Sana', 'Dev'])).toBe('Arjun, Meera and 3 others');
  });

  it('writes the system lines', () => {
    expect(systemLine.renamed('Riya', 'Sunrise Runners')).toBe('Riya named the group Sunrise Runners');
    expect(systemLine.added('Riya', ['Arjun', 'Meera'])).toBe('Riya added Arjun and Meera');
    expect(systemLine.left('Arjun')).toBe('Arjun left');
    expect(systemLine.newOwner('Meera')).toBe('Meera is now the group owner');
  });
});
