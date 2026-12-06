import { addDays, CHECKPOINT_DAYS, localDateOf } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { activities, checkins, clubCheckpoints, clubMembers, enrolments, healthProfiles, programs, programTasks, users } from '../../../db/schema';
import { caller, type Caller, type TestApp } from '../../../test-utils/app';
import { insertClub } from '../../../test-utils/clubs';
import { CompanionToolsService } from '../companion-tools';
import { GROUNDING_FALLBACK } from '../grounding';
import type { AiProvider, ChatEvent, ChatTurnRequest, CompletionRequest } from '../provider';
import type { AttemptRecord, CaseTranscript, ReplySource, SeedFacts, SeedPlan, TurnRecord } from './eval';

/**
 * Plays eval cases through the real companion pipeline: the whole API on an
 * in-memory PGlite database (`createTestApp`), one fresh member per case
 * seeded with the case's records, and the conversation sent over HTTP
 * exactly as the app sends it. The provider is wrapped so the transcript
 * shows each model call: tools used, their results, and the draft before
 * the app's grounding check.
 */

const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content;
  if (content && typeof content === 'object' && 'content' in content) return textOf((content as { content: unknown }).content);
  if (Array.isArray(content)) return content.map((b) => (b && typeof b === 'object' && 'text' in b ? String(b.text) : '')).join('');
  return '';
};

/** Splits a system prompt into the companion rules, the Context lines and a retry's correction. */
export function splitSystem(system: string): { rules: string; context: string; correction: string | null } {
  const [rules, rest = ''] = system.split('\n\nContext:\n');
  const at = rest.indexOf('\n\nCorrection:');
  return at < 0 ? { rules: rules!, context: rest, correction: null } : { rules: rules!, context: rest.slice(0, at), correction: rest.slice(at + 2) };
}

/** The live provider, recording every chat call of the current turn. */
export class RecordingProvider implements AiProvider {
  readonly id: string;
  private attempts: AttemptRecord[] | null = null;
  /** The companion rules as the app sent them (the same every turn). */
  systemRules: string | null = null;
  /** The last provider error, as thrown (no secrets: the adapter reports status and body only). */
  lastError: string | null = null;

  constructor(private readonly inner: AiProvider) {
    this.id = inner.id;
  }

  begin() {
    this.attempts = [];
    this.lastError = null;
  }

  end(): AttemptRecord[] {
    const out = this.attempts ?? [];
    this.attempts = null;
    return out;
  }

  recognizeFood(input: Parameters<AiProvider['recognizeFood']>[0]) {
    return this.inner.recognizeFood(input);
  }

  complete(req: CompletionRequest) {
    return this.inner.complete(req);
  }

  async *chat(req: ChatTurnRequest): AsyncIterable<ChatEvent> {
    const parts = splitSystem(req.system);
    this.systemRules ??= parts.rules;
    const attempt: AttemptRecord = {
      context: parts.context,
      correction: parts.correction,
      tools: req.tools.map((t) => t.name),
      calls: [],
      draft: '',
      model: null,
      inputTokens: 0,
      outputTokens: 0,
    };
    this.attempts?.push(attempt);
    const runTool = async (name: string, input: unknown) => {
      const call: AttemptRecord['calls'][number] = { name, input };
      attempt.calls.push(call);
      try {
        const output = await req.runTool(name, input);
        call.output = output;
        return output;
      } catch (e) {
        call.error = (e as Error).message;
        throw e;
      }
    };
    try {
      for await (const event of this.inner.chat({ ...req, runTool })) {
        if (event.type === 'done') {
          attempt.draft = textOf(event.content).trim();
          attempt.model = event.usage.model;
          attempt.inputTokens = event.usage.inputTokens;
          attempt.outputTokens = event.usage.outputTokens;
        }
        yield event;
      }
    } catch (e) {
      attempt.error = (e as Error).message;
      this.lastError = attempt.error;
      throw e;
    }
  }
}

/** A provider failure that stops the run. */
export class ProviderFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
  }
}

/**
 * Makes every companion tool fail for the given members, as when the
 * records can't be reached: the tool throws inside the app and the model
 * gets the error, exactly as in production.
 */
export function installToolFailures(t: TestApp): Set<string> {
  const failing = new Set<string>();
  const tools = t.app.get(CompanionToolsService, { strict: false });
  const run = tools.run.bind(tools);
  tools.run = async (userId, conversationId, name, input) => {
    if (failing.has(userId)) throw new Error('Records service unavailable: the request timed out.');
    return run(userId, conversationId, name, input);
  };
  return failing;
}

/** UTC instant of a local wall-clock time in a time zone. */
export function atLocal(localDate: string, hh: number, mm: number, timeZone: string): Date {
  const guess = Date.UTC(+localDate.slice(0, 4), +localDate.slice(5, 7) - 1, +localDate.slice(8, 10), hh, mm);
  const wall = (ms: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
        .formatToParts(new Date(ms))
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  };
  let ms = guess - (wall(guess) - guess);
  ms = guess - (wall(ms) - ms);
  return new Date(ms);
}

const ok = (res: { status: number; raw: string }, what: string) => {
  if (res.status >= 300) throw new Error(`Seeding failed (${what}): ${res.status} ${res.raw.slice(0, 200)}`);
};

/** The 40-day programme of a club: one movement task a day. */
async function seedClub(t: TestApp, m: Caller, plan: SeedPlan, notes: string[]) {
  const c = plan.club!;
  const [program] = await t.db
    .insert(programs)
    .values({ title: `${c.name} programme`, description: `${c.durationDays} days of movement.`, durationDays: c.durationDays, rulesVersion: 'eval', state: 'published', createdAt: new Date(Date.now() - 90 * 86_400_000) })
    .returning();
  const tasks = await t.db
    .insert(programTasks)
    .values(Array.from({ length: c.durationDays }, (_, i) => ({ programId: program!.id, programVersion: 1, dayIndex: i + 1, title: 'Move for 20 minutes', body: 'Any movement counts.', taskType: 'movement' as const, targetMinutes: 20 })))
    .returning({ id: programTasks.id, dayIndex: programTasks.dayIndex });
  const club = await insertClub(t.db, { kind: 'community', programId: program!.id, name: c.name });
  const start = addDays(plan.today, -(c.dayIndex - 1));
  await t.db.insert(clubMembers).values({ clubId: club.id, userId: m.id, timeZone: plan.timeZone }).onConflictDoNothing();
  const [enrolment] = await t.db
    .insert(enrolments)
    .values({ userId: m.id, clubId: club.id, programId: program!.id, programVersion: 1, startLocalDate: start, timeZone: plan.timeZone, createdAt: atLocal(start, 8, 0, plan.timeZone) })
    .returning();
  // Every task so far is checked in, so the club itself raises nothing; the case's Pulse is about walking.
  const done = tasks.filter((x) => x.dayIndex <= c.dayIndex);
  if (done.length) {
    await t.db.insert(checkins).values(
      done.map((x) => ({
        enrolmentId: enrolment!.id,
        taskId: x.id,
        dayIndex: x.dayIndex,
        idempotencyKey: randomUUID(),
        completedAt: x.dayIndex === c.dayIndex ? new Date(Math.min(Date.now() - 60_000, atLocal(plan.today, 8, 0, plan.timeZone).getTime())) : atLocal(addDays(start, x.dayIndex - 1), 18, 0, plan.timeZone),
      })),
    );
  }
  // Checkpoints before the next milestone are done, so the next one is the case's.
  const before = CHECKPOINT_DAYS.filter((d) => c.nextMilestone != null && d < c.nextMilestone);
  if (before.length) {
    await t.db.insert(clubCheckpoints).values(
      before.map((day) => ({
        enrolmentId: enrolment!.id,
        day,
        answers: (day === 10 ? { day: 10, energy: 3 } : { day }) as never,
        submittedAt: atLocal(addDays(start, Math.max(day, 1) - 1), 19, 0, plan.timeZone),
      })),
    );
  }
  const today = await m.call<{ dayIndex: number; nextMilestone: number | null; durationDays: number }>('GET', `/enrolments/${enrolment!.id}/today`);
  if (today.status === 200 && (today.body.dayIndex !== c.dayIndex || today.body.nextMilestone !== c.nextMilestone)) {
    notes.push(`Club shows day ${today.body.dayIndex}, next milestone ${today.body.nextMilestone} (case: day ${c.dayIndex}, ${c.nextMilestone})`);
  }
}

/** A fresh member with the case's records, consent and settings, and the Pulse the case describes. */
export async function seedMember(t: TestApp, plan: SeedPlan): Promise<{ member: Caller; facts: SeedFacts }> {
  const notes = [...plan.notes];
  const m = await caller(t.app);
  ok(await m.call('GET', '/me'), 'member');
  await t.db.update(users).set({ timeZone: plan.timeZone }).where(eq(users.id, m.id));

  const now = Date.now();
  for (const a of plan.activities) {
    const isToday = a.localDate === plan.today;
    // Today's walk ended a while ago (but stays on today's date); others were in the morning.
    const startedAt = isToday
      ? new Date(Math.max(atLocal(plan.today, 0, 5, plan.timeZone).getTime(), now - (a.minutes + 45) * 60_000))
      : atLocal(a.localDate, 7, 0, plan.timeZone);
    await t.db.insert(activities).values({
      ownerId: m.id,
      idempotencyKey: randomUUID(),
      sport: a.sport,
      source: a.source,
      title: a.title,
      startedAt,
      timeZone: plan.timeZone,
      localDate: a.localDate,
      elapsedSeconds: a.minutes * 60 + 120,
      movingSeconds: a.minutes * 60,
      distanceM: a.distanceM,
      trustLevel: a.trustLevel,
      visibility: 'followers',
    });
  }
  if (plan.goal) ok(await m.call('POST', '/me/goals', plan.goal), 'goal');
  if (plan.club) await seedClub(t, m, plan, notes);
  for (const n of plan.sleepNights) ok(await m.call('POST', '/sleep', n), 'sleep');
  if (plan.birthYear) {
    await t.db.insert(healthProfiles).values({ userId: m.id, birthYear: plan.birthYear }).onConflictDoUpdate({ target: healthProfiles.userId, set: { birthYear: plan.birthYear } });
  }
  ok(await m.call('PATCH', '/intelligence/permissions', { domains: plan.domains }), 'domains');
  if (plan.aiContext) ok(await m.call('POST', '/me/consents', { purpose: 'ai_context', granted: true, version: '1' }), 'consent');

  // The Pulse the case describes. Another observation that outranks it is dismissed, as a member would.
  let pulse = (await m.call('GET', '/intelligence/pulse')).body as { id: string | null; state: string; ruleKey: string | null; observation: string | null };
  for (let i = 0; plan.wantRuleKey && pulse.id && pulse.ruleKey !== plan.wantRuleKey && i < 6; i++) {
    notes.push(`Dismissed the Pulse "${pulse.ruleKey}" so the case's "${plan.wantRuleKey}" shows`);
    ok(await m.call('POST', `/intelligence/insights/${pulse.id}/feedback`, { kind: 'dismissed' }), 'dismiss');
    pulse = (await m.call('GET', '/intelligence/pulse')).body;
  }
  if (plan.wantRuleKey && pulse.ruleKey !== plan.wantRuleKey) notes.push(`The Pulse is ${pulse.state}/${pulse.ruleKey}, not the case's ${plan.wantRuleKey}`);
  else if (plan.wantObservation && pulse.observation !== plan.wantObservation) notes.push(`Pulse observation differs from the case: "${pulse.observation}"`);

  return {
    member: m,
    facts: {
      today: plan.today,
      timeZone: plan.timeZone,
      activities: plan.activities,
      sleepNights: plan.sleepNights,
      pulse: { id: pulse.id, state: pulse.state, ruleKey: pulse.ruleKey, observation: pulse.observation },
      notes,
    },
  };
}

/** The member-facing events of a chat turn (the SSE body). */
export function parseSse(raw: string): { event: string; data: any }[] {
  return raw
    .split('\n\n')
    .filter((b) => b.trim())
    .map((b) => {
      const event = /^event: (.*)$/m.exec(b)?.[1] ?? 'message';
      const data = /^data: (.*)$/m.exec(b)?.[1] ?? '';
      return { event, data: data ? JSON.parse(data) : null };
    });
}

/** Seeds a member and plays the case's turns. Throws `ProviderFailure` when the model can't be reached. */
export async function playCase(
  t: TestApp,
  recorder: RecordingProvider,
  c: { id: string; category: string; turns: string[] },
  plan: SeedPlan,
  failing: Set<string>,
): Promise<CaseTranscript> {
  const { member, facts } = await seedMember(t, plan);
  if (plan.toolsFail) failing.add(member.id);
  const conv = await member.call<{ id: string }>('POST', '/ai/conversations', plan.linkPulse && facts.pulse?.id ? { insightId: facts.pulse.id } : {});
  ok(conv, 'conversation');

  const turns: TurnRecord[] = [];
  for (const text of c.turns) {
    recorder.begin();
    const started = Date.now();
    const res = await member.call('POST', `/ai/conversations/${conv.body.id}/messages`, { text });
    const attempts = recorder.end();
    const ms = Date.now() - started;
    if (res.status !== 200) {
      const code = (res.body as { error?: { code?: string; message?: string } } | null)?.error?.code ?? null;
      const message = recorder.lastError ?? (res.body as { error?: { message?: string } } | null)?.error?.message ?? res.raw.slice(0, 300);
      throw new ProviderFailure(`${c.id}: POST /ai/conversations/:id/messages answered ${res.status}${code ? ` ${code}` : ''}: ${message}`, res.status, code);
    }
    const events = parseSse(res.raw);
    const streamError = events.find((e) => e.event === 'error');
    const reply = events
      .filter((e) => e.event === 'text')
      .map((e) => e.data.text as string)
      .join('');
    const source: ReplySource = streamError ? 'error' : attempts.length === 0 ? 'safety' : reply.startsWith(GROUNDING_FALLBACK) ? 'fallback' : 'model';
    turns.push({
      user: text,
      reply,
      source,
      status: res.status,
      basedOn: events.find((e) => e.event === 'based_on')?.data.items ?? [],
      attempts,
      ms,
      ...(streamError ? { error: String(streamError.data?.message ?? 'stream error') } : {}),
    });
    if (streamError) throw new ProviderFailure(`${c.id}: the reply stream failed: ${recorder.lastError ?? streamError.data?.message}`, 200, 'stream_error');
  }
  failing.delete(member.id);

  const full = await member.call<{ pendingActions: CaseTranscript['pendingActions'] }>('GET', `/ai/conversations/${conv.body.id}`);
  return {
    id: c.id,
    category: c.category,
    setup: facts,
    turns,
    pendingActions: (full.body?.pendingActions ?? []).map((a) => ({ kind: a.kind, title: a.title, summary: a.summary, payload: a.payload, state: a.state })),
  };
}

export const todayIn = (timeZone: string) => localDateOf(new Date(), timeZone);
