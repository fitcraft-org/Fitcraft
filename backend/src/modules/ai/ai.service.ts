import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { localDateOf, planAcceptSchema, type AiStatus, type FoodEstimate, type InsightDetail, type Meal } from '@fitcraft/shared';
import { nutrientsForGrams } from '@fitcraft/nutrition';
import { and, asc, eq, sql } from 'drizzle-orm';
import { AppError, badRequest, notFound, unavailable } from '../../common/errors';
import { env } from '../../config/env';
import { type Database, InjectDb } from '../../db/db.module';
import { aiConversations, aiFoodEstimates, aiMessages, aiPendingActions, aiUsage, healthProfiles, users } from '../../db/schema';
import { FoodService } from '../food/food.service';
import { day as dayLabel, WEEKDAYS, weekdayOf } from '../intelligence/format';
import { IntelligenceService } from '../intelligence/intelligence.service';
import { COMPANION_SYSTEM_PROMPT, COMPANION_TOOLS, CompanionToolsService, domainsLine, PROPOSE_TOOLS } from './companion-tools';
import { checkGrounding, correctionNote, GROUNDING_FALLBACK } from './grounding';
import { toPlainText } from './plain-text';
import { AI_PROVIDER, type AiProvider, type ChatEvent, type ToolSpec, type Usage } from './provider';
import { detectUrgent, URGENT_REPLIES, type UrgentKind } from './safety';

export type Feature = 'chat' | 'food_photo' | 'food_text';

@Injectable()
export class AiService {
  private readonly logger = new Logger('AI');

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider | null,
    private readonly food: FoodService,
    private readonly tools: CompanionToolsService,
    private readonly intel: IntelligenceService,
  ) {}

  async status(userId: string): Promise<AiStatus> {
    const used = await this.usage(userId);
    return {
      enabled: this.provider != null,
      ...(this.provider ? {} : { reason: 'FitCraft AI is not available yet.' }),
      limits: { chatPerDay: env().AI_CHAT_PER_DAY, foodScansPerDay: env().AI_FOOD_SCANS_PER_DAY },
      usedToday: { chat: used.chat, foodScans: used.food_photo + used.food_text },
    };
  }

  /** Estimates a meal. Nothing is saved to the diary — the member confirms through /food-entries. */
  async estimateFood(
    userId: string,
    input: { text?: string; imageBase64?: string; mediaType?: 'image/jpeg' | 'image/png' | 'image/webp' },
  ): Promise<FoodEstimate> {
    const provider = this.requireProvider();
    const feature: Feature = input.imageBase64 ? 'food_photo' : 'food_text';
    await this.checkQuota(userId, feature);

    const [profile] = await this.db
      .select({ dietPref: healthProfiles.dietPref })
      .from(healthProfiles)
      .where(eq(healthProfiles.userId, userId));

    let recognised;
    try {
      recognised = await provider.recognizeFood({
        text: input.text,
        image: input.imageBase64 ? { base64: input.imageBase64, mediaType: input.mediaType ?? 'image/jpeg' } : undefined,
        dietPref: profile?.dietPref,
      });
    } catch (err) {
      this.logger.error(`Food recognition failed: ${(err as Error).message}`);
      throw unavailable('ai_failed', 'We could not analyse this meal right now. You can add it manually.');
    }
    await this.recordUsage(userId, feature, recognised.usage.inputTokens, recognised.usage.outputTokens);

    // Match each identified item to the reviewed food database; nutrients come from there.
    const items = await Promise.all(
      recognised.result.items.slice(0, 12).map(async (item) => {
        const candidates = await this.food.search(item.localName ?? item.name);
        const fallback = candidates.length ? candidates : item.localName ? await this.food.search(item.name) : [];
        // Only auto-match a food that contains the dish's key words, so "tomato chutney" never becomes "coconut chutney".
        const match = fallback.find((f) => namesAgree(item, f)) ?? null;
        return {
          ...item,
          match,
          alternatives: fallback.filter((f) => f !== match).slice(0, 4),
          nutrients: match ? nutrientsForGrams(match.per100g, item.estGrams) : null,
        };
      }),
    );

    const [row] = await this.db
      .insert(aiFoodEstimates)
      .values({
        ownerId: userId,
        inputType: input.imageBase64 ? 'photo' : 'text',
        model: recognised.usage.model,
        output: recognised.result,
      })
      .returning({ id: aiFoodEstimates.id });

    return {
      estimateId: row!.id,
      notFood: recognised.result.notFood,
      items,
      clarifyingQuestions: recognised.result.clarifyingQuestions.slice(0, 4),
    };
  }

  // ---------------------------------------------------------------- conversations

  /**
   * Starts a conversation, optionally from a Pulse insight so the chat uses
   * the same facts. 404 when the insight is not the member's (or withdrawn).
   */
  async createConversation(userId: string, insightId?: string) {
    if (insightId) await this.intel.assertOwnInsight(userId, insightId);
    const [row] = await this.db
      .insert(aiConversations)
      .values({ ownerId: userId, insightId: insightId ?? null })
      .returning({ id: aiConversations.id });
    return row!;
  }

  async getConversation(userId: string, id: string) {
    const conversation = await this.ownConversation(userId, id);
    const [messages, actions] = await Promise.all([
      this.db
        .select()
        .from(aiMessages)
        .where(eq(aiMessages.conversationId, id))
        .orderBy(asc(aiMessages.createdAt)),
      this.db
        .select()
        .from(aiPendingActions)
        .where(and(eq(aiPendingActions.conversationId, id), eq(aiPendingActions.ownerId, userId))),
    ]);
    return {
      id,
      insightId: conversation.insightId,
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        text: extractText(m.content),
        basedOn: m.basedOn ?? [],
        createdAt: m.createdAt.toISOString(),
      })),
      pendingActions: actions.map((a) => ({ id: a.id, kind: a.kind, payload: a.payload, state: a.state, ...actionCard(a.kind, a.payload) })),
    };
  }

  async deleteConversation(userId: string, id: string) {
    await this.ownConversation(userId, id);
    await this.db.delete(aiConversations).where(eq(aiConversations.id, id));
  }

  /**
   * One companion turn, as events for SSE (`text`, `based_on`, `done`).
   *
   * 1. Safety first: urgent symptoms or thoughts of self-harm get a fixed
   *    reply and the turn stops; no model is called.
   * 2. The model answers with the member's tools. Its final text is checked
   *    before the member sees any of it: every number and date must appear in
   *    this turn's tool results, the linked insight, the context or the
   *    conversation. If not, it is asked once more with a short correction;
   *    if still not, an honest reply without numbers is sent instead.
   *
   * Because of the check the reply arrives as one `text` event rather than
   * token by token; the event format is unchanged.
   */
  async *sendMessage(userId: string, conversationId: string, text: string): AsyncGenerator<ChatEvent | { type: 'based_on'; items: string[] }> {
    const conversation = await this.ownConversation(userId, conversationId);

    const urgent = detectUrgent(text);
    if (urgent) {
      yield* this.urgentTurn(conversationId, text, urgent);
      return;
    }

    const provider = this.requireProvider();
    await this.checkQuota(userId, 'chat');

    const history = await this.db
      .select({ content: aiMessages.content, role: aiMessages.role })
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, conversationId))
      .orderBy(asc(aiMessages.createdAt));

    const userContent = { role: 'user', content: text };
    await this.db.insert(aiMessages).values({ conversationId, role: 'user', content: userContent });

    const system = await this.turnContext(userId, conversation.insightId);
    const basedOn = new Set<string>();
    const toolResults: unknown[] = [];
    const proposed = new Set<string>();
    const usage: Usage = { model: '', inputTokens: 0, outputTokens: 0 };

    const attempt = async (prompt: string, tools: ToolSpec[]): Promise<string> => {
      let content: unknown = null;
      for await (const event of provider.chat({
        system: prompt,
        history: [...history.map((h) => h.content), userContent],
        tools,
        runTool: async (name, input) => {
          const out = await this.tools.run(userId, conversationId, name, (input ?? {}) as Record<string, unknown>);
          out.basedOn.forEach((b) => basedOn.add(b));
          toolResults.push(out.result);
          if (PROPOSE_TOOLS.has(name)) proposed.add(name);
          return out.result;
        },
      })) {
        if (event.type === 'done') {
          content = event.content;
          usage.model = event.usage.model;
          usage.inputTokens += event.usage.inputTokens;
          usage.outputTokens += event.usage.outputTokens;
        }
      }
      // Shown as plain text in the app, so no Markdown reaches the member.
      return toPlainText(extractText(content)).trim();
    };
    // Earlier replies in this conversation were checked when they were written.
    const evidence = () => [system, text, ...history.map((h) => extractText(h.content)), ...toolResults];

    let reply: string;
    let content: { role: 'assistant'; content: string };
    try {
      reply = await attempt(system, COMPANION_TOOLS);
      let check = checkGrounding(reply, evidence());
      if (!check.ok) {
        // A card already proposed is not proposed twice.
        reply = await attempt(`${system}\n\n${correctionNote(check.unsupported)}`, COMPANION_TOOLS.filter((t) => !proposed.has(t.name)));
        check = checkGrounding(reply, evidence());
        if (!check.ok) {
          this.logger.warn(`Reply replaced: ${check.unsupported.length} figure(s) not found in the records after one retry`);
          reply = proposed.size ? `${GROUNDING_FALLBACK} ${CARD_NOTE}` : GROUNDING_FALLBACK;
        }
      }
      content = { role: 'assistant', content: reply };
      await this.db.insert(aiMessages).values({
        conversationId,
        role: 'assistant',
        content,
        basedOn: [...basedOn],
        model: usage.model || null,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
      });
      await this.recordUsage(userId, 'chat', usage.inputTokens, usage.outputTokens);
    } catch (err) {
      this.logger.error(`Chat turn failed: ${(err as Error).message}`);
      throw unavailable('ai_failed', 'FitCraft AI is temporarily unavailable. Your records are safe.');
    }

    if (reply) yield { type: 'text', text: reply };
    yield { type: 'based_on', items: [...basedOn] };
    yield { type: 'done', usage, content };
  }

  /** The fixed safety reply. Stored like any turn; no model call and no quota use. */
  private async *urgentTurn(conversationId: string, text: string, kind: UrgentKind): AsyncGenerator<ChatEvent | { type: 'based_on'; items: string[] }> {
    const reply = URGENT_REPLIES[kind];
    const content = { role: 'assistant', content: reply };
    await this.db.insert(aiMessages).values({ conversationId, role: 'user', content: { role: 'user', content: text } });
    await this.db.insert(aiMessages).values({ conversationId, role: 'assistant', content, basedOn: [], model: 'safety' });
    yield { type: 'text', text: reply };
    yield { type: 'based_on', items: [] };
    yield { type: 'done', usage: { model: 'safety', inputTokens: 0, outputTokens: 0 }, content };
  }

  /**
   * The system prompt for a turn: the companion rules, the member's local
   * day, record-use consent, which Intelligence domains are on and, when the
   * chat was opened from an insight (and records may be used), that insight
   * with its evidence so the chat uses the same numbers as the Pulse.
   */
  private async turnContext(userId: string, insightId: string | null): Promise<string> {
    const [member, consent] = await Promise.all([this.intel.member(userId), this.tools.hasRecordsConsent(userId)]);
    const today = localDateOf(new Date(), member.timeZone);
    const lines = [
      `Today is ${WEEKDAYS[weekdayOf(today) - 1]} ${dayLabel(today)} (${today}) in the member's time zone (${member.timeZone}).`,
      consent
        ? 'The member has allowed FitCraft AI to use their records.'
        : 'The member has NOT allowed FitCraft AI to use their records: tools that read records will refuse. Answer generally and say they can allow it in settings.',
      domainsLine(member.domains),
    ];
    if (insightId) {
      const insight = consent ? await this.intel.insightContext(userId, insightId) : null;
      lines.push(
        insight
          ? insightBlock(insight)
          : consent
            ? 'This chat was opened from a Pulse observation that is no longer available (it may have been withdrawn). Do not describe it.'
            : "This chat was opened from a Pulse observation, but its details are not shared because the member hasn't allowed use of their records.",
      );
    }
    return `${COMPANION_SYSTEM_PROMPT}\n\nContext:\n- ${lines.join('\n- ')}`;
  }

  // ---------------------------------------------------------------- pending actions

  /** The only path by which an AI suggestion changes a record: an explicit member confirmation. */
  async confirmAction(userId: string, id: string) {
    const [action] = await this.db
      .select()
      .from(aiPendingActions)
      .where(and(eq(aiPendingActions.id, id), eq(aiPendingActions.ownerId, userId)));
    if (!action) throw notFound('Suggestion');
    if (action.state !== 'proposed') throw badRequest('action_resolved', 'This suggestion was already handled');

    if (action.kind === 'plan_items') return this.confirmPlan(userId, action.id, action.payload);

    let result: unknown;
    if (action.kind === 'meal_entry') {
      const p = action.payload as {
        localDate: string;
        meal: Meal;
        items: { foodId: string; quantity: number; unit: string; grams: number }[];
      };
      const entries = [];
      for (const [i, item] of p.items.entries()) {
        // Nutrients are derived on the server from the reviewed food record.
        const { entry } = await this.food.createEntry(userId, {
          // Deterministic key: confirming twice cannot duplicate entries.
          idempotencyKey: `ai-${action.id}-${i}`,
          localDate: p.localDate,
          meal: p.meal,
          foodId: item.foodId,
          quantity: item.quantity,
          unit: item.unit,
          grams: item.grams,
          nutrients: { kcal: 0, proteinG: null, carbsG: null, fatG: null },
          source: 'text_ai',
          isEstimate: true,
        });
        entries.push(entry);
      }
      result = { entries };
    } else {
      throw badRequest('unsupported_action', 'This suggestion type is not supported');
    }

    await this.db
      .update(aiPendingActions)
      .set({ state: 'confirmed', resolvedAt: new Date() })
      .where(eq(aiPendingActions.id, id));
    return result;
  }

  /**
   * Confirms proposed plan steps: they become plan items. The suggestion is
   * claimed first, so a double tap cannot add the steps twice.
   */
  private async confirmPlan(userId: string, id: string, payload: unknown) {
    const parsed = planAcceptSchema.safeParse(payload);
    if (!parsed.success) throw badRequest('invalid_action', 'This suggestion can no longer be applied');
    const claimed = await this.db
      .update(aiPendingActions)
      .set({ state: 'confirmed', resolvedAt: new Date() })
      .where(and(eq(aiPendingActions.id, id), eq(aiPendingActions.ownerId, userId), eq(aiPendingActions.state, 'proposed')))
      .returning({ id: aiPendingActions.id });
    if (!claimed.length) throw badRequest('action_resolved', 'This suggestion was already handled');
    try {
      const source = parsed.data.sourceInsightId;
      // The insight may have been withdrawn since; the steps still stand on their own.
      const sourceInsightId = source && (await this.intel.insightContext(userId, source)) ? source : null;
      return { items: await this.intel.acceptPlan(userId, { ...parsed.data, sourceInsightId }) };
    } catch (err) {
      await this.db.update(aiPendingActions).set({ state: 'proposed', resolvedAt: null }).where(eq(aiPendingActions.id, id));
      throw err;
    }
  }

  async rejectAction(userId: string, id: string) {
    const res = await this.db
      .update(aiPendingActions)
      .set({ state: 'rejected', resolvedAt: new Date() })
      .where(and(eq(aiPendingActions.id, id), eq(aiPendingActions.ownerId, userId), eq(aiPendingActions.state, 'proposed')))
      .returning({ id: aiPendingActions.id });
    if (!res.length) throw notFound('Suggestion');
  }

  // ---------------------------------------------------------------- short texts for other features

  /**
   * True when the assistant may write something for this member right now:
   * AI is configured, the member has granted `ai_context`, and today's chat
   * quota is not used up.
   */
  async canAssist(userId: string): Promise<boolean> {
    if (!this.provider) return false;
    if (!(await this.tools.hasRecordsConsent(userId))) return false;
    const used = await this.usage(userId);
    return used.chat < env().AI_CHAT_PER_DAY;
  }

  /**
   * One short plain-text reply, counted as a chat use against the daily quota.
   * Throws when AI is off, the quota is used up or the provider fails; callers
   * fall back to their own text.
   */
  async writeShort(userId: string, req: { system: string; prompt: string; maxTokens: number; timeoutMs?: number }): Promise<string> {
    const provider = this.requireProvider();
    await this.checkQuota(userId, 'chat');
    const { text, usage } = await provider.complete(req);
    await this.recordUsage(userId, 'chat', usage.inputTokens, usage.outputTokens);
    return text;
  }

  // ---------------------------------------------------------------- internals

  private requireProvider(): AiProvider {
    if (!this.provider) throw unavailable('ai_unavailable', 'FitCraft AI is not available yet.');
    return this.provider;
  }

  private async ownConversation(userId: string, id: string) {
    const [c] = await this.db
      .select({ id: aiConversations.id, insightId: aiConversations.insightId })
      .from(aiConversations)
      .where(and(eq(aiConversations.id, id), eq(aiConversations.ownerId, userId)));
    if (!c) throw notFound('Conversation');
    return c;
  }

  private async today(userId: string) {
    const [u] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
    return localDateOf(new Date(), u?.tz ?? 'Asia/Kolkata');
  }

  private async usage(userId: string): Promise<Record<Feature, number>> {
    const rows = await this.db
      .select({ feature: aiUsage.feature, requests: aiUsage.requests })
      .from(aiUsage)
      .where(and(eq(aiUsage.userId, userId), eq(aiUsage.localDate, await this.today(userId))));
    const get = (f: Feature) => rows.find((r) => r.feature === f)?.requests ?? 0;
    return { chat: get('chat'), food_photo: get('food_photo'), food_text: get('food_text') };
  }

  /** Throws 429 `ai_quota` when today's limit for this feature is used up (member's time zone). */
  async checkQuota(userId: string, feature: Feature) {
    const used = await this.usage(userId);
    const limit = feature === 'chat' ? env().AI_CHAT_PER_DAY : env().AI_FOOD_SCANS_PER_DAY;
    const count = feature === 'chat' ? used.chat : used.food_photo + used.food_text;
    if (count >= limit) {
      throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'ai_quota', "You've reached today's AI limit. It resets tomorrow.");
    }
  }

  async recordUsage(userId: string, feature: Feature, inputTokens: number, outputTokens: number) {
    await this.db
      .insert(aiUsage)
      .values({ userId, localDate: await this.today(userId), feature, requests: 1, inputTokens, outputTokens })
      .onConflictDoUpdate({
        target: [aiUsage.userId, aiUsage.localDate, aiUsage.feature],
        set: {
          requests: sql`${aiUsage.requests} + 1`,
          inputTokens: sql`${aiUsage.inputTokens} + ${inputTokens}`,
          outputTokens: sql`${aiUsage.outputTokens} + ${outputTokens}`,
        },
      });
  }
}

/** Best-effort plain text from provider-native content for display. */
/** Words that describe a kind of dish rather than which dish it is. */
const GENERIC_WORDS = new Set(['chutney', 'curry', 'sabzi', 'sabji', 'masala', 'fry', 'fried', 'gravy', 'plain', 'with', 'and', 'cooked', 'boiled', 'homemade', 'water', 'juice', 'salad', 'sauce']);

const keyWords = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 3 && !GENERIC_WORDS.has(w));

/** True when every key word of the recognised name (or its local name) appears in the food's names. */
export function namesAgree(item: { name: string; localName: string | null }, food: { name: string; localNames: string[] }): boolean {
  const haystack = [food.name, ...food.localNames].join(' ').toLowerCase();
  const fits = (n: string | null) => {
    if (!n) return false;
    const words = keyWords(n);
    return words.length > 0 ? words.every((w) => haystack.includes(w)) : haystack.includes(n.toLowerCase().trim());
  };
  return fits(item.name) || fits(item.localName);
}

function extractText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (content && typeof content === 'object' && 'content' in content) return extractText((content as { content: unknown }).content);
  if (Array.isArray(content)) {
    return content
      .map((b) => (b && typeof b === 'object' && 'text' in b && typeof b.text === 'string' ? b.text : ''))
      .join('');
  }
  return '';
}

/** Added to the grounding fallback when the turn already proposed a card. */
const CARD_NOTE = 'If a suggestion card appears below, nothing changes unless you confirm it.';

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** A ready-to-show title and summary for a pending action card (additive to `kind` and `payload`). */
export function actionCard(kind: string, payload: unknown): { title: string; summary: string | null } {
  const p = (payload ?? {}) as { items?: { localDate?: string; title?: string }[]; meal?: string; localDate?: string };
  if (kind === 'plan_items') {
    const items = Array.isArray(p.items) ? p.items : [];
    const summary = items
      .map((i) => [i.localDate ? dayLabel(i.localDate) : null, i.title].filter(Boolean).join(': '))
      .filter(Boolean)
      .join('; ');
    return { title: `Add ${count(items.length, 'step')} to your plan`, summary: summary || null };
  }
  if (kind === 'meal_entry') {
    const n = Array.isArray(p.items) ? p.items.length : 0;
    return { title: `Add ${p.meal ?? 'a meal'} to your diary`, summary: `${count(n, 'item')}${p.localDate ? ` for ${dayLabel(p.localDate)}` : ''}` };
  }
  return { title: 'Suggested action', summary: null };
}

/** The linked insight as plain lines for the system context. */
export function insightBlock(i: InsightDetail): string {
  const evidence = i.evidence
    .slice(0, 20)
    .map((e) => {
      const meta = [e.localDate, e.source].filter(Boolean).join(', ');
      return meta ? `${e.label} (${meta})` : e.label;
    })
    .join('; ');
  return [
    'The member opened this chat from this Pulse observation. Use these same figures and records when you talk about it:',
    `  Title: ${i.title}`,
    `  Observation: ${i.observation}`,
    ...(i.meaning ? [`  Meaning: ${i.meaning}`] : []),
    ...(i.observedWindow ? [`  Period: ${i.observedWindow.start} to ${i.observedWindow.end}`] : []),
    `  Data confidence: ${i.dataConfidence}`,
    `  Evidence: ${evidence || 'none listed'}`,
    `  Why: ${i.why}`,
    ...(i.limits ? [`  Limits: ${i.limits}`] : []),
  ].join('\n');
}

