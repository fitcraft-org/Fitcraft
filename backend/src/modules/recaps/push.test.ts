import { describe, expect, it } from 'vitest';
import { jobSecretMatches } from './job-secret';
import { chunk, EXPO_PUSH_URL, isExpoPushToken, readTickets, sendExpoPush, type PushMessage } from './push';

const msg = (i: number): PushMessage => ({ to: `ExponentPushToken[t${i}]`, title: 'Your week in short', body: 'b', data: { url: '/progress' } });

describe('push helpers', () => {
  it('recognises Expo push tokens only', () => {
    expect(isExpoPushToken('ExponentPushToken[abc123]')).toBe(true);
    expect(isExpoPushToken('ExpoPushToken[abc123]')).toBe(true);
    expect(isExpoPushToken('fcm-raw-token')).toBe(false);
    expect(isExpoPushToken('ExponentPushToken[]')).toBe(false);
  });

  it('splits into batches', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 100)).toEqual([]);
  });

  it('reads tickets in order and picks out unregistered devices', () => {
    const r = readTickets([msg(1), msg(2), msg(3)], [
      { status: 'ok', id: 'x' },
      { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
      { status: 'error', message: 'too big', details: { error: 'MessageTooBig' } },
    ]);
    expect(r).toEqual({ sent: 1, failed: 2, unregistered: ['ExponentPushToken[t2]'] });
  });
});

describe('sendExpoPush', () => {
  it('sends batches of 100 and totals the tickets', async () => {
    const batches: PushMessage[][] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      expect(url).toBe(EXPO_PUSH_URL);
      const batch = JSON.parse(String(init.body)) as PushMessage[];
      batches.push(batch);
      const data = batch.map((m) => (m.to === 'ExponentPushToken[t7]' ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: m.to }));
      return new Response(JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;
    const r = await sendExpoPush(Array.from({ length: 150 }, (_, i) => msg(i)), { fetch: fakeFetch });
    expect(batches.map((b) => b.length)).toEqual([100, 50]);
    expect(r).toEqual({ sent: 149, failed: 1, unregistered: ['ExponentPushToken[t7]'] });
  });

  it('never throws: a failed or rejected batch is counted', async () => {
    let call = 0;
    const flaky = (async () => {
      call += 1;
      if (call === 1) throw new Error('network down');
      return new Response(JSON.stringify({ errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS' }] }), { status: 400 });
    }) as unknown as typeof fetch;
    const r = await sendExpoPush(Array.from({ length: 120 }, (_, i) => msg(i)), { fetch: flaky });
    expect(r).toEqual({ sent: 0, failed: 120, unregistered: [] });
  });
});

describe('jobSecretMatches', () => {
  it('needs the exact secret', () => {
    expect(jobSecretMatches('s3cret-value', 's3cret-value')).toBe(true);
    expect(jobSecretMatches('s3cret-valuX', 's3cret-value')).toBe(false);
    expect(jobSecretMatches('', 's3cret-value')).toBe(false);
    expect(jobSecretMatches(undefined, 's3cret-value')).toBe(false);
    expect(jobSecretMatches(['s3cret-value'], 's3cret-value')).toBe(false);
  });
});
