import { addDays, localDateOf } from '@fitcraft/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client';
import { activities, clubs, enrolments, follows, intelEvents, intelInsights, posts, programs, programTasks, users } from '../../db/schema';
import { caller, createTestApp, type Caller, type TestApp } from '../../test-utils/app';
import { GROUNDING_FALLBACK } from '../ai/grounding';
import type { AiProvider, ChatEvent, ChatTurnRequest } from '../ai/provider';
import { URGENT_REPLIES } from '../ai/safety';

/**
 * The Intelligence, sleep, moments and companion endpoints over HTTP, on the
 * whole app with an in-memory PGlite database and a scripted AI provider.
 */

type Step = (req: ChatTurnRequest) => Promise<string> | string;

class FakeProvider implements AiProvider {
  readonly id = 'fake';
  calls: { system: string; tools: string[] }[] = [];
  script: Step[] = [];
  async recognizeFood(): Promise<never> {
    throw new Error('not used');
  }
  async complete() {
    return { text: 'ok', usage: { model: 'fake', inputTokens: 1, outputTokens: 1 } };
  }
  async *chat(req: ChatTurnRequest): AsyncIterable<ChatEvent> {
    this.calls.push({ system: req.system, tools: req.tools.map((t) => t.name) });
    const step = this.script.shift();
    const text = step ? await step(req) : 'Okay.';
    yield { type: 'text', text };
    yield { type: 'done', usage: { model: 'fake', inputTokens: 10, outputTokens: 5 }, content: { role: 'assistant', content: text } };
  }
}

const TZ = 'Asia/Kolkata';
const today = () => localDateOf(new Date(), TZ);
const ago = (n: number) => addDays(today(), -n);

async function addActivity(db: Database, ownerId: string, localDate: string, over: Partial<typeof activities.$inferInsert> = {}) {
  const [row] = await db
    .insert(activities)
    .values({
      ownerId,
      idempotencyKey: randomUUID(),
      sport: 'walk',
      source: 'recorded',
      title: 'Walk',
      startedAt: new Date(`${localDate}T01:00:00Z`),
      timeZone: TZ,
      localDate,
      elapsedSeconds: 1900,
      movingSeconds: 1800,
      distanceM: 2400,
      trustLevel: 'gps',
      ...over,
    })
    .returning();
  return row!;
}

/** Four walks in the last 7 days, one of them today (so no streak reminder competes). */
async function walker(t: TestApp): Promise<Caller> {
  const m = await caller(t.app);
  await m.call('GET', '/me');
  for (const d of [0, 1, 3, 5]) await addActivity(t.db, m.id, ago(d));
  return m;
}

function sse(raw: string) {
  return raw
    .split('\n\n')
    .filter((b) => b.trim())
    .map((b) => {
      const event = /^event: (.*)$/m.exec(b)?.[1] ?? 'message';
      const data = /^data: (.*)$/m.exec(b)?.[1] ?? '';
      return { event, data: data ? JSON.parse(data) : null };
    });
}
const replyText = (raw: string) =>
  sse(raw)
    .filter((e) => e.event === 'text')
    .map((e) => e.data.text)
    .join('');

let t: TestApp;
const provider = new FakeProvider();

beforeAll(async () => {
  t = await createTestApp({ provider });
}, 90_000);
afterAll(async () => t?.close());

describe('sleep logs', () => {
  it('upserts one log per night and source, lists newest first, and stays private', async () => {
    const a = await caller(t.app);
    const b = await caller(t.app);
    const first = await a.call('POST', '/sleep', { localDate: ago(1), minutes: 420, bedtime: '23:10', wakeTime: '06:30' });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ localDate: ago(1), minutes: 420, bedtime: '23:10', wakeTime: '06:30', source: 'manual' });
    const again = await a.call('POST', '/sleep', { localDate: ago(1), minutes: 400 });
    expect(again.body.id).toBe(first.body.id);
    expect(again.body).toMatchObject({ minutes: 400, bedtime: null });
    await a.call('POST', '/sleep', { localDate: ago(1), minutes: 380, source: 'health_connect' });
    await a.call('POST', '/sleep', { localDate: today(), minutes: 450 });

    const list = await a.call('GET', '/sleep?days=14');
    expect(list.body.map((s: { localDate: string }) => s.localDate)).toEqual([today(), ago(1), ago(1)]);
    expect((await b.call('GET', '/sleep')).body).toEqual([]);

    expect((await b.call('DELETE', `/sleep/${first.body.id}`)).status).toBe(404);
    expect((await a.call('DELETE', `/sleep/${first.body.id}`)).status).toBe(204);
    expect((await a.call('DELETE', `/sleep/${first.body.id}`)).status).toBe(404);
  });

  it('rejects nights that have not happened yet and invalid input', async () => {
    const a = await caller(t.app);
    expect((await a.call('POST', '/sleep', { localDate: addDays(today(), 2), minutes: 420 })).status).toBe(400);
    expect((await a.call('POST', '/sleep', { localDate: ago(1), minutes: 10 })).status).toBe(400);
    expect((await a.call('POST', '/sleep', { localDate: '2026-02-30', minutes: 420 })).status).toBe(400);
  });
});

describe('the Pulse', () => {
  it('is NEW_USER for a new member', async () => {
    const a = await caller(t.app);
    const p = await a.call('GET', '/intelligence/pulse');
    expect(p.body).toMatchObject({ id: null, state: 'NEW_USER', action: { type: 'SET_FIRST_GOAL' }, dataConfidence: 'LIMITED' });
  });

  it('shows one observation from fixed rules, stored until a source record changes', async () => {
    const a = await walker(t);
    const p = await a.call('GET', '/intelligence/pulse');
    expect(p.body).toMatchObject({
      state: 'INSIGHT_READY',
      ruleKey: 'walk_consistency',
      category: 'ACTIVITY',
      observation: 'You recorded walks on 4 of the last 7 days.',
      action: { type: 'OPEN_PLAN_BUILDER' },
      observedWindow: { start: ago(6), end: today() },
      dataConfidence: 'SUFFICIENT',
    });
    const again = await a.call('GET', '/intelligence/pulse');
    expect(again.body).toEqual(p.body);

    // A new record changes the stamp: the Pulse is worked out again.
    await addActivity(t.db, a.id, ago(6));
    const after = await a.call('GET', '/intelligence/pulse');
    expect(after.body.observation).toBe('You recorded walks on 5 of the last 7 days.');
    expect(after.body.id).not.toBe(p.body.id);
  });

  it('gives the evidence to the owner only', async () => {
    const a = await walker(t);
    const b = await caller(t.app);
    const { body: pulse } = await a.call('GET', '/intelligence/pulse');
    const detail = await a.call('GET', `/intelligence/insights/${pulse.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.evidence).toHaveLength(4);
    expect(detail.body.evidence[0]).toMatchObject({ kind: 'activity', label: 'Walk · 30 min · 2.4 km', source: 'Recorded with GPS' });
    expect(detail.body.why).toMatch(/^From the 4 walks you recorded from /);
    expect(detail.body.limits).toBeTruthy();
    expect(detail.body.myFeedback).toBeNull();

    expect((await b.call('GET', `/intelligence/insights/${pulse.id}`)).status).toBe(404);
    expect((await b.call('POST', `/intelligence/insights/${pulse.id}/feedback`, { kind: 'useful' })).status).toBe(404);
    expect((await b.call('POST', '/intelligence/events', { kind: 'pulse_open', insightId: pulse.id })).status).toBe(404);
    expect((await b.call('GET', `/intelligence/insights/${randomUUID()}`)).status).toBe(404);

    expect((await a.call('POST', `/intelligence/insights/${pulse.id}/feedback`, { kind: 'useful' })).status).toBe(204);
    expect((await a.call('GET', `/intelligence/insights/${pulse.id}`)).body.myFeedback).toBe('useful');
    expect((await a.call('POST', '/intelligence/events', { kind: 'pulse_open', insightId: pulse.id })).status).toBe(204);
    const events = await t.db.select().from(intelEvents).where(eq(intelEvents.ownerId, a.id));
    expect(events.map((e) => [e.kind, e.ruleKey]).sort()).toEqual([
      ['feedback', 'walk_consistency'],
      ['pulse_open', 'walk_consistency'],
    ]);
  });

  it('goes QUIET once the only observation is dismissed', async () => {
    const a = await walker(t);
    const { body: pulse } = await a.call('GET', '/intelligence/pulse');
    await a.call('POST', `/intelligence/insights/${pulse.id}/feedback`, { kind: 'dismissed' });
    const quiet = await a.call('GET', '/intelligence/pulse');
    expect(quiet.body).toMatchObject({ id: null, state: 'QUIET', observation: 'No new insight needs your attention.', action: { type: 'OPEN_INTELLIGENCE' } });
  });
});

describe('club and goal records', () => {
  it("puts today's club tasks first, pointing at the enrolment, and moves on once they are checked in", async () => {
    const a = await caller(t.app);
    await a.call('GET', '/me');
    const goal = await a.call('POST', '/me/goals', { metric: 'sessions', period: 'week', target: 4 });
    expect(goal.status).toBe(201);

    const [program] = await t.db.insert(programs).values({ title: 'Sunrise 40', description: '40 days', durationDays: 40, rulesVersion: '1', state: 'published' }).returning();
    const [club] = await t.db
      .insert(clubs)
      .values({ slug: `sunrise-${randomUUID().slice(0, 8)}`, name: 'Sunrise Runners', description: 'x', programId: program!.id, state: 'published' })
      .returning();
    const [taskRow] = await t.db
      .insert(programTasks)
      .values({ programId: program!.id, programVersion: 1, dayIndex: 12, title: 'Morning walk', body: 'Walk 20 minutes', taskType: 'habit' })
      .returning();
    const [enrolment] = await t.db
      .insert(enrolments)
      .values({ userId: a.id, clubId: club!.id, programId: program!.id, programVersion: 1, startLocalDate: ago(11), timeZone: TZ })
      .returning();

    const pulse = await a.call('GET', '/intelligence/pulse');
    expect(pulse.body).toMatchObject({
      state: 'INSIGHT_READY',
      ruleKey: 'club_today',
      observation: 'Day 12 of 40 in Sunrise Runners: 1 task today.',
      action: { type: 'OPEN_CLUB_TODAY', targetId: enrolment!.id },
    });

    const checkin = await a.call('POST', `/enrolments/${enrolment!.id}/checkins`, { taskId: taskRow!.id, idempotencyKey: randomUUID() });
    expect(checkin.status).toBe(200);
    const next = await a.call('GET', '/intelligence/pulse');
    expect(next.body.ruleKey).toBe('goal_progress');
    expect(next.body.action).toEqual({ label: 'Open goals', type: 'OPEN_GOALS', targetId: goal.body.id });
  });
});

describe('domains', () => {
  it('turning a domain off withdraws the insights that read it; turning it on brings them back', async () => {
    const a = await walker(t);
    const { body: pulse } = await a.call('GET', '/intelligence/pulse');

    const off = await a.call('PATCH', '/intelligence/permissions', { domains: { activity: false } });
    expect(off.body).toEqual({ domains: { activity: false, nutrition: true, sleep_water: true, body: true, community: true }, aiContext: false });
    const [row] = await t.db.select().from(intelInsights).where(eq(intelInsights.id, pulse.id));
    expect(row!.withdrawnAt).not.toBeNull();
    expect((await a.call('GET', `/intelligence/insights/${pulse.id}`)).status).toBe(404);
    expect((await a.call('GET', '/intelligence/pulse')).body).toMatchObject({ state: 'LIMITED_DATA', action: { type: 'OPEN_ACTIVITY_TRACKER' } });
    expect((await a.call('GET', '/me')).body.intelligence).toEqual({ domains: off.body.domains });

    await a.call('PATCH', '/intelligence/permissions', { domains: { activity: true } });
    const back = await a.call('GET', '/intelligence/pulse');
    expect(back.body).toMatchObject({ id: pulse.id, state: 'INSIGHT_READY' });
  });

  it('pauses the Pulse when every domain is off', async () => {
    const a = await walker(t);
    await a.call('PATCH', '/intelligence/permissions', { domains: { activity: false, nutrition: false, sleep_water: false, body: false, community: false } });
    expect((await a.call('GET', '/intelligence/pulse')).body).toMatchObject({ state: 'LIMITED_DATA', title: 'Intelligence is paused', action: { type: 'OPEN_INTELLIGENCE' } });
  });
});

describe('the plan', () => {
  it('previews from records, saves only what is accepted, and is owner-only', async () => {
    const a = await walker(t);
    const b = await caller(t.app);
    const { body: pulse } = await a.call('GET', '/intelligence/pulse');

    const preview = await a.call('POST', '/intelligence/plan/preview', { insightId: pulse.id });
    expect(preview.status).toBe(200);
    expect(preview.body.items.length).toBeGreaterThanOrEqual(3);
    expect(preview.body.items[0]).toMatchObject({ kind: 'activity', minutes: 30, sourceInsightId: pulse.id });
    expect(preview.body.basis).toMatch(/walk/);
    expect((await a.call('POST', '/intelligence/plan/preview', { insightId: pulse.id })).body).toEqual(preview.body);
    expect((await a.call('GET', '/intelligence/plan')).body).toEqual([]);

    expect((await b.call('POST', '/intelligence/plan/preview', { insightId: pulse.id })).status).toBe(404);
    expect((await b.call('POST', '/intelligence/plan', { sourceInsightId: pulse.id, items: preview.body.items })).status).toBe(404);

    const saved = await a.call('POST', '/intelligence/plan', { sourceInsightId: pulse.id, items: preview.body.items });
    expect(saved.status).toBe(201);
    expect(saved.body.every((i: { state: string }) => i.state === 'accepted')).toBe(true);
    const list = await a.call('GET', '/intelligence/plan');
    expect(list.body.map((i: { id: string }) => i.id)).toEqual(saved.body.map((i: { id: string }) => i.id));
    expect((await a.call('GET', `/intelligence/insights/${pulse.id}`)).body.myFeedback).toBe('accepted');

    const item = saved.body[0];
    expect((await b.call('PATCH', `/intelligence/plan/${item.id}`, { state: 'done' })).status).toBe(404);
    const done = await a.call('PATCH', `/intelligence/plan/${item.id}`, { state: 'done' });
    expect(done.body).toMatchObject({ id: item.id, state: 'done' });
    expect((await a.call('PATCH', `/intelligence/plan/${item.id}`, {})).status).toBe(400);
  });
});

describe('history', () => {
  it('deletes insights, feedback, plan, events and AI conversations', async () => {
    const a = await walker(t);
    const { body: pulse } = await a.call('GET', '/intelligence/pulse');
    await a.call('POST', `/intelligence/insights/${pulse.id}/feedback`, { kind: 'useful' });
    const preview = await a.call('POST', '/intelligence/plan/preview', {});
    await a.call('POST', '/intelligence/plan', { items: preview.body.items });
    const convo = await a.call('POST', '/ai/conversations', { insightId: pulse.id });

    expect((await a.call('DELETE', '/intelligence/history')).status).toBe(204);
    expect((await a.call('GET', `/intelligence/insights/${pulse.id}`)).status).toBe(404);
    expect((await a.call('GET', '/intelligence/plan')).body).toEqual([]);
    expect((await a.call('GET', `/ai/conversations/${convo.body.id}`)).status).toBe(404);
    expect(await t.db.select().from(intelEvents).where(eq(intelEvents.ownerId, a.id))).toEqual([]);
  });
});

describe('My Moments', () => {
  async function addPost(authorId: string, visibility: 'everyone' | 'followers' | 'only_me', over: Partial<typeof posts.$inferInsert> = {}) {
    const [p] = await t.db
      .insert(posts)
      .values({ authorId, body: 'x', visibility, mediaKeys: [`users/${authorId}/post/${randomUUID()}.jpg`], ...over })
      .returning();
    return p!;
  }

  it('shows only posts the viewer may see, in the chosen order', async () => {
    const owner = await caller(t.app);
    const visitor = await caller(t.app);
    const follower = await caller(t.app);
    const { body: me } = await owner.call('GET', '/me');
    await visitor.call('GET', '/me');
    await follower.call('GET', '/me');
    await t.db.insert(follows).values({ followerId: follower.id, followeeId: owner.id, status: 'accepted' });

    const minute = (n: number) => new Date(Date.UTC(2026, 10, 1, 0, n));
    const pub = await addPost(owner.id, 'everyone', { createdAt: minute(1) });
    const priv = await addPost(owner.id, 'only_me', { createdAt: minute(2) });
    const fol = await addPost(owner.id, 'followers', { createdAt: minute(3) });
    const noPhoto = await addPost(owner.id, 'everyone', { mediaKeys: [], createdAt: minute(4) });
    const deleted = await addPost(owner.id, 'everyone', { deletedAt: new Date(), createdAt: minute(5) });
    const others = await addPost(visitor.id, 'everyone');

    const ids = (r: { body: { moments: { postId: string }[] } }) => r.body.moments.map((m) => m.postId);
    // Before choosing: newest photo posts each viewer may see.
    expect(ids(await visitor.call('GET', `/users/${me.handle}`))).toEqual([pub.id]);
    expect(ids(await follower.call('GET', `/users/${me.handle}`))).toEqual([fol.id, pub.id]);
    expect(ids(await owner.call('GET', `/users/${me.handle}`))).toEqual([fol.id, priv.id, pub.id]);

    const set = await owner.call('PATCH', '/me/moments', { postIds: [priv.id, pub.id, fol.id] });
    expect(set.status).toBe(200);
    expect(set.body.map((m: { postId: string }) => m.postId)).toEqual([priv.id, pub.id, fol.id]);
    expect(set.body[0].mediaUrl).toBe(`https://cdn.fitcraft-test.invalid/${priv.mediaKeys[0]}`);

    expect(ids(await visitor.call('GET', `/users/${me.handle}`))).toEqual([pub.id]);
    expect(ids(await follower.call('GET', `/users/${me.handle}`))).toEqual([pub.id, fol.id]);

    for (const bad of [noPhoto.id, deleted.id, others.id, randomUUID()]) {
      expect((await owner.call('PATCH', '/me/moments', { postIds: [bad] })).status).toBe(400);
    }

    // A private account shows nothing to someone who doesn't follow it.
    await t.db.update(users).set({ isPrivate: true }).where(eq(users.id, owner.id));
    expect(ids(await visitor.call('GET', `/users/${me.handle}`))).toEqual([]);
    expect(ids(await follower.call('GET', `/users/${me.handle}`))).toEqual([pub.id, fol.id]);
  });
});

describe('the companion', () => {
  const consent = (m: Caller) => m.call('POST', '/me/consents', { purpose: 'ai_context', granted: true, version: '1' });

  it('starts a chat from an insight (owner only) and uses its figures', async () => {
    const a = await walker(t);
    const b = await caller(t.app);
    await consent(a);
    const { body: pulse } = await a.call('GET', '/intelligence/pulse');
    expect((await b.call('POST', '/ai/conversations', { insightId: pulse.id })).status).toBe(404);
    const convo = await a.call('POST', '/ai/conversations', { insightId: pulse.id });
    expect(convo.status).toBe(201);
    expect((await a.call('GET', `/ai/conversations/${convo.body.id}`)).body.insightId).toBe(pulse.id);
    // Without a body, as the app sends it today.
    expect((await a.call('POST', '/ai/conversations')).status).toBe(201);

    provider.calls = [];
    provider.script = [() => 'You recorded walks on 4 of the last 7 days, based on your recorded sessions.'];
    const res = await a.call('POST', `/ai/conversations/${convo.body.id}/messages`, { text: 'How is my walking going?' });
    expect(res.status).toBe(200);
    expect(replyText(res.raw)).toBe('You recorded walks on 4 of the last 7 days, based on your recorded sessions.');
    expect(sse(res.raw).map((e) => e.event)).toEqual(['text', 'based_on', 'done']);
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0]!.system).toContain('Observation: You recorded walks on 4 of the last 7 days.');
    expect(provider.calls[0]!.system).toContain('The member has allowed FitCraft AI to use their records.');
  });

  it('sends and stores replies as plain text, without the Markdown a model adds', async () => {
    const a = await walker(t);
    await consent(a);
    const { body: pulse } = await a.call('GET', '/intelligence/pulse');
    const { body: convo } = await a.call('POST', '/ai/conversations', { insightId: pulse.id });
    provider.script = [() => 'You did **4 walks** this week:\n- **Today:** 30 min'];
    const res = await a.call('POST', `/ai/conversations/${convo.id}/messages`, { text: 'How many walks did I do?' });
    expect(replyText(res.raw)).toBe('You did 4 walks this week:\n- Today: 30 min');
    expect((await a.call('GET', `/ai/conversations/${convo.id}`)).body.messages.at(-1).text).toBe('You did 4 walks this week:\n- Today: 30 min');
  });

  it('retries once when a figure is not in the records, then answers without numbers', async () => {
    const a = await walker(t);
    await consent(a);
    const { body: pulse } = await a.call('GET', '/intelligence/pulse');
    const { body: convo } = await a.call('POST', '/ai/conversations', { insightId: pulse.id });

    provider.calls = [];
    provider.script = [() => 'You walked on 6 of the last 7 days.', () => 'You recorded walks on 4 of the last 7 days.'];
    const fixed = await a.call('POST', `/ai/conversations/${convo.id}/messages`, { text: 'How many days did I walk?' });
    expect(replyText(fixed.raw)).toBe('You recorded walks on 4 of the last 7 days.');
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1]!.system).toContain('Correction:');
    expect(provider.calls[1]!.system).toContain('(6)');

    provider.script = [() => 'You slept 9 hours.', () => 'You slept about 8.5 hours.'];
    const fallback = await a.call('POST', `/ai/conversations/${convo.id}/messages`, { text: 'How did I sleep?' });
    expect(replyText(fallback.raw)).toBe(GROUNDING_FALLBACK);
    const saved = await a.call('GET', `/ai/conversations/${convo.id}`);
    expect(saved.body.messages.at(-1).text).toBe(GROUNDING_FALLBACK);
  });

  it('answers urgent messages with the fixed reply and no model call', async () => {
    const a = await caller(t.app);
    const { body: convo } = await a.call('POST', '/ai/conversations');
    provider.calls = [];
    const res = await a.call('POST', `/ai/conversations/${convo.id}/messages`, { text: 'I have crushing chest pain right now' });
    expect(replyText(res.raw)).toBe(URGENT_REPLIES.medical);
    const crisis = await a.call('POST', `/ai/conversations/${convo.id}/messages`, { text: 'I want to end my life' });
    expect(replyText(crisis.raw)).toBe(URGENT_REPLIES.self_harm);
    expect(provider.calls).toHaveLength(0);
    expect((await a.call('GET', `/ai/conversations/${convo.id}`)).body.messages).toHaveLength(4);
  });

  it('proposes plan steps that become plan items only when confirmed', async () => {
    const a = await walker(t);
    await consent(a);
    const { body: convo } = await a.call('POST', '/ai/conversations');
    let toolResult: { pendingActionId?: string; steps?: unknown[] } = {};
    provider.script = [
      async (req) => {
        toolResult = (await req.runTool('propose_plan', { kind: 'activity' })) as typeof toolResult;
        return "I've put a few walks on a card below; nothing changes unless you confirm it.";
      },
    ];
    await a.call('POST', `/ai/conversations/${convo.id}/messages`, { text: 'Plan my week please' });
    expect(toolResult.pendingActionId).toBeTruthy();
    const detail = await a.call('GET', `/ai/conversations/${convo.id}`);
    const card = detail.body.pendingActions[0];
    expect(card).toMatchObject({ id: toolResult.pendingActionId, kind: 'plan_items', state: 'proposed', title: `Add ${toolResult.steps!.length} steps to your plan` });
    expect((await a.call('GET', '/intelligence/plan')).body).toEqual([]);

    const b = await caller(t.app);
    expect((await b.call('POST', `/ai/actions/${card.id}/confirm`)).status).toBe(404);
    const confirmed = await a.call('POST', `/ai/actions/${card.id}/confirm`);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.items).toHaveLength(toolResult.steps!.length);
    expect((await a.call('GET', '/intelligence/plan')).body).toHaveLength(toolResult.steps!.length);
    expect((await a.call('POST', `/ai/actions/${card.id}/confirm`)).status).toBe(400);
  });

  it('tools refuse a domain that is off and honour the record-use consent', async () => {
    const a = await walker(t);
    await consent(a);
    await a.call('POST', '/sleep', { localDate: ago(1), minutes: 420 });
    await a.call('PATCH', '/intelligence/permissions', { domains: { sleep_water: false } });
    const { body: convo } = await a.call('POST', '/ai/conversations');
    let sleep: { error?: string } = {};
    let day: { water?: unknown; activity?: unknown; turnedOff?: unknown } = {};
    provider.script = [
      async (req) => {
        sleep = (await req.runTool('get_sleep_summary', { nights: 7 })) as typeof sleep;
        day = (await req.runTool('get_day_summary', {})) as typeof day;
        return "I can't see your sleep logs because that's turned off.";
      },
    ];
    await a.call('POST', `/ai/conversations/${convo.id}/messages`, { text: 'How did I sleep?' });
    expect(sleep.error).toBe('domain_off');
    expect(day.water).toBeUndefined();
    expect(day.activity).toBeDefined();
    expect(day.turnedOff).toBeTruthy();
    expect(provider.calls.at(-1)!.system).toContain('Turned off by the member: sleep and water');

    const noConsent = await walker(t);
    const { body: pulse } = await noConsent.call('GET', '/intelligence/pulse');
    const { body: c2 } = await noConsent.call('POST', '/ai/conversations', { insightId: pulse.id });
    let goals: { error?: string } = {};
    provider.script = [
      async (req) => {
        goals = (await req.runTool('get_goals', {})) as typeof goals;
        return 'I need your permission to look at your records.';
      },
    ];
    await noConsent.call('POST', `/ai/conversations/${c2.id}/messages`, { text: 'How are my goals?' });
    expect(goals.error).toBe('no_consent');
    const system = provider.calls.at(-1)!.system;
    expect(system).toContain('NOT allowed');
    expect(system).not.toContain('You recorded walks on 4 of the last 7 days.');
  });
});

describe('record ids from another member', () => {
  it('never leak through events or plan sources', async () => {
    const a = await walker(t);
    const b = await caller(t.app);
    const { body: pulse } = await a.call('GET', '/intelligence/pulse');
    const rows = await t.db
      .select()
      .from(intelInsights)
      .where(and(eq(intelInsights.id, pulse.id), eq(intelInsights.ownerId, b.id)));
    expect(rows).toEqual([]);
    expect((await b.call('POST', '/intelligence/plan', { sourceInsightId: pulse.id, items: [{ kind: 'water', title: 'Water', localDate: today() }] })).status).toBe(404);
  });
});
