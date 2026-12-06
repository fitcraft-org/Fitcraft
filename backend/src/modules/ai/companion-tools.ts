import { Injectable } from '@nestjs/common';
import { addDays, INTEL_DOMAINS, KCAL_PER_BURN_CREDIT, localDateOf, localDateSchema, MEALS, PLAN_ITEM_KINDS, type IntelDomain, type PlanItemKind } from '@fitcraft/shared';
import { z } from 'zod';
import { and, desc, eq, gte, isNull, lte } from 'drizzle-orm';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, aiConversations, aiPendingActions, consents, enrolments, foodEntries } from '../../db/schema';
import { ClubsService } from '../clubs/clubs.service';
import { FoodService } from '../food/food.service';
import { GoalsService } from '../goals/goals.service';
import { median } from '../intelligence/format';
import { IntelligenceService } from '../intelligence/intelligence.service';
import { nightsOf } from '../intelligence/rules';
import { SessionsService } from '../sessions/sessions.service';
import { SleepService } from '../sleep/sleep.service';
import type { ToolSpec } from './provider';

/** Companion tools. Read tools are scoped to the signed-in member; "propose" tools never write records. */
export const COMPANION_TOOLS: ToolSpec[] = [
  {
    name: 'get_day_summary',
    description:
      "The member's logged food, water and activity for one day, plus what is missing. Use before commenting on a day.",
    inputSchema: {
      type: 'object',
      properties: { localDate: { type: 'string', description: 'YYYY-MM-DD in the member time zone; omit for today' } },
      additionalProperties: false,
    },
  },
  {
    name: 'get_activity_history',
    description: 'Aggregated activities over the last N days (max 90): counts, minutes, distance by sport.',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'integer', minimum: 1, maximum: 90 } },
      required: ['days'],
      additionalProperties: false,
    },
  },
  {
    name: 'find_sessions',
    description: 'Published GymCraft/YogaCraft sessions matching time, level and equipment. Only recommend from these.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['gym', 'yoga'] },
        maxMinutes: { type: 'integer', minimum: 5, maximum: 120 },
        level: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
        noEquipment: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_club_progress',
    description: "The member's active 40-day club enrolments: programme day, today's tasks, missed tasks, next milestone.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'find_unlogged_days',
    description: 'Days in the last N days (max 30) with no food entries and/or no activity.',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'integer', minimum: 1, maximum: 30 } },
      required: ['days'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_foods',
    description: 'Search the reviewed FitCraft food database. Use the returned ids in propose_meal_entry.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', minLength: 2 } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_meal_entry',
    description:
      'Propose adding a meal to the diary. Creates a card the member must confirm; nothing is saved by this call.',
    inputSchema: {
      type: 'object',
      properties: {
        localDate: { type: 'string' },
        meal: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              foodId: { type: 'string', description: 'id from search_foods' },
              quantity: { type: 'number' },
              unit: { type: 'string', description: 'e.g. "roti", "katori", "g"' },
              grams: { type: 'number' },
            },
            required: ['foodId', 'quantity', 'unit', 'grams'],
            additionalProperties: false,
          },
        },
      },
      required: ['meal', 'items'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_insight',
    description:
      "The member's Intelligence observation with its evidence (records, dates, sources), why it was made and its limits. Omit insightId for the one this chat was opened from, or else the current Pulse. Use these exact figures when explaining it.",
    inputSchema: {
      type: 'object',
      properties: { insightId: { type: 'string', description: 'An insight id; omit for the linked or current one' } },
      additionalProperties: false,
    },
  },
  {
    name: 'get_sleep_summary',
    description: 'Sleep the member logged over the last N nights (max 30): each night, the typical (middle) duration and the range. Nights not logged are unknown.',
    inputSchema: {
      type: 'object',
      properties: { nights: { type: 'integer', minimum: 1, maximum: 30 } },
      additionalProperties: false,
    },
  },
  {
    name: 'get_goals',
    description: "The member's personal goals that are not archived, with progress in the current period, whether they are on track and the projected date.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'propose_plan',
    description:
      'Propose plan steps for the next 7 days, worked out from the member\'s own records (for activity: the weekdays they usually move and their typical minutes). Creates a card the member must confirm; nothing is saved by this call. Describe the returned steps; do not change their days or minutes.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...PLAN_ITEM_KINDS] },
        insightId: { type: 'string', description: 'The insight the plan follows from, if any' },
      },
      required: ['kind'],
      additionalProperties: false,
    },
  },
];

/** Tools that create a card for the member to confirm. They are not offered again on a grounding retry. */
export const PROPOSE_TOOLS = new Set(['propose_meal_entry', 'propose_plan']);

const proposeMealSchema = z.object({
  localDate: localDateSchema.optional(),
  meal: z.enum(MEALS),
  items: z
    .array(
      z.object({
        foodId: z.uuid(),
        quantity: z.number().positive().max(100),
        unit: z.string().min(1).max(30),
        grams: z.number().positive().max(3000),
      }),
    )
    .min(1)
    .max(12),
});

const proposePlanSchema = z.object({ kind: z.enum(PLAN_ITEM_KINDS), insightId: z.uuid().optional() });

/** Tools that read private records need the `ai_context` consent. */
const NEEDS_RECORDS = new Set([
  'get_day_summary',
  'get_activity_history',
  'get_club_progress',
  'find_unlogged_days',
  'get_insight',
  'get_sleep_summary',
  'get_goals',
  'propose_plan',
]);

/**
 * The Intelligence domains each tool reads. A tool whose domains are all off
 * refuses; get_day_summary and find_unlogged_days leave out only the parts
 * that are off. get_insight checks the insight's own domains.
 */
export const TOOL_DOMAINS: Record<string, IntelDomain[]> = {
  get_day_summary: ['nutrition', 'sleep_water', 'activity'],
  get_activity_history: ['activity'],
  get_club_progress: ['community'],
  find_unlogged_days: ['nutrition', 'activity'],
  get_sleep_summary: ['sleep_water'],
  get_goals: ['activity'],
};

const PLAN_DOMAIN: Record<PlanItemKind, IntelDomain | null> = {
  activity: 'activity',
  water: 'sleep_water',
  sleep: 'sleep_water',
  club: 'community',
  food: null,
};

export const DOMAIN_LABEL: Record<IntelDomain, string> = {
  activity: 'activity (sessions, goals, streaks, records)',
  nutrition: 'food',
  sleep_water: 'sleep and water',
  body: 'body (weight and measurements)',
  community: 'clubs and challenges',
};

const TARGET_DOMAIN: Record<string, IntelDomain> = {
  kcal: 'nutrition',
  protein_g: 'nutrition',
  water_ml: 'sleep_water',
  active_minutes: 'activity',
  steps: 'activity',
};

/** The refusal a tool returns for records the member turned off. */
export function domainOff(domains: readonly IntelDomain[]) {
  return {
    error: 'domain_off',
    domains,
    message: `The member has turned off Intelligence access to ${domains.map((d) => DOMAIN_LABEL[d]).join(' and ')}. Do not use, guess or ask for these records; they can turn it back on in Intelligence settings.`,
  };
}

@Injectable()
export class CompanionToolsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly food: FoodService,
    private readonly sessions: SessionsService,
    private readonly clubs: ClubsService,
    private readonly intel: IntelligenceService,
    private readonly goals: GoalsService,
    private readonly sleep: SleepService,
  ) {}

  async hasRecordsConsent(userId: string): Promise<boolean> {
    const [latest] = await this.db
      .select({ granted: consents.granted })
      .from(consents)
      .where(and(eq(consents.userId, userId), eq(consents.purpose, 'ai_context')))
      .orderBy(desc(consents.createdAt))
      .limit(1);
    return latest?.granted === true;
  }

  /**
   * Runs a tool for this member. Returns `{ basedOn }` labels so the answer can
   * show which records it used.
   */
  async run(
    userId: string,
    conversationId: string,
    name: string,
    input: Record<string, unknown>,
  ): Promise<{ result: unknown; basedOn: string[] }> {
    if (NEEDS_RECORDS.has(name) && !(await this.hasRecordsConsent(userId))) {
      return {
        result: { error: 'no_consent', message: 'The member has not allowed FitCraft AI to use their records.' },
        basedOn: [],
      };
    }
    const member = await this.intel.member(userId);
    const on = member.domains;
    const needed = TOOL_DOMAINS[name];
    if (needed && !needed.some((d) => on[d])) return { result: domainOff(needed), basedOn: [] };
    const off = (needed ?? []).filter((d) => !on[d]);
    const tz = member.timeZone;
    const today = localDateOf(new Date(), tz);

    switch (name) {
      case 'get_day_summary': {
        const date = typeof input.localDate === 'string' ? input.localDate : today;
        const day = await this.food.day(userId, date);
        const missing = [
          ...(on.nutrition && day.food.isEmpty ? ['no food logged'] : []),
          ...(on.activity && day.activity.items.length === 0 ? ['no activity logged'] : []),
          ...(on.sleep_water && day.water.totalMl === 0 ? ['no water logged'] : []),
        ];
        return {
          result: {
            localDate: day.localDate,
            ...(on.nutrition ? { food: day.food } : {}),
            ...(on.sleep_water ? { water: day.water } : {}),
            ...(on.activity ? { activity: day.activity } : {}),
            targets: day.targets.filter((t) => {
              const d = TARGET_DOMAIN[t.metric];
              return !d || on[d];
            }),
            missing,
            note: 'Missing entries are unknown, not zero.',
            ...(off.length ? { turnedOff: domainOff(off) } : {}),
          },
          basedOn: [
            ...(on.nutrition ? [`${day.food.entries.length} food entries on ${date}`] : []),
            ...(on.activity ? [`${day.activity.items.length} activities on ${date}`] : []),
          ],
        };
      }
      case 'get_activity_history': {
        const days = Math.min(Number(input.days) || 7, 90);
        const rows = await this.db
          .select({ sport: activities.sport, moving: activities.movingSeconds, distance: activities.distanceM, source: activities.source })
          .from(activities)
          .where(
            and(eq(activities.ownerId, userId), isNull(activities.deletedAt), gte(activities.localDate, addDays(today, -(days - 1)))),
          );
        const bySport: Record<string, { count: number; minutes: number; km: number }> = {};
        for (const r of rows) {
          const s = (bySport[r.sport] ??= { count: 0, minutes: 0, km: 0 });
          s.count++;
          s.minutes += Math.round(r.moving / 60);
          s.km = Math.round((s.km + r.distance / 1000) * 10) / 10;
        }
        return { result: { days, total: rows.length, bySport }, basedOn: [`${rows.length} activities in the last ${days} days`] };
      }
      case 'find_sessions': {
        const list = await this.sessions.list({
          kind: input.kind === 'gym' || input.kind === 'yoga' ? input.kind : undefined,
          maxMinutes: typeof input.maxMinutes === 'number' ? input.maxMinutes : undefined,
          level: ['beginner', 'intermediate', 'advanced'].includes(input.level as string)
            ? (input.level as 'beginner')
            : undefined,
          equipment: input.noEquipment ? 'none' : undefined,
        });
        return {
          result: list.map((s) => ({ id: s.id, title: s.title, kind: s.kind, level: s.level, minutes: s.durationMinutes, equipment: s.equipment })),
          basedOn: ['FitCraft session library'],
        };
      }
      case 'get_club_progress': {
        const active = await this.db
          .select({ id: enrolments.id })
          .from(enrolments)
          .where(and(eq(enrolments.userId, userId), eq(enrolments.state, 'active')));
        const result = await Promise.all(active.map((e) => this.clubs.today(userId, e.id)));
        return { result, basedOn: result.map((r) => `${r.club.name}: day ${r.dayIndex}`) };
      }
      case 'find_unlogged_days': {
        const days = Math.min(Number(input.days) || 7, 30);
        const from = addDays(today, -(days - 1));
        const [foodDays, actDays] = await Promise.all([
          on.nutrition
            ? this.db
                .selectDistinct({ d: foodEntries.localDate })
                .from(foodEntries)
                .where(and(eq(foodEntries.ownerId, userId), gte(foodEntries.localDate, from), lte(foodEntries.localDate, today)))
            : Promise.resolve([]),
          on.activity
            ? this.db
                .selectDistinct({ d: activities.localDate })
                .from(activities)
                .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), gte(activities.localDate, from)))
            : Promise.resolve([]),
        ]);
        const f = new Set(foodDays.map((x) => x.d));
        const a = new Set(actDays.map((x) => x.d));
        const all = Array.from({ length: days }, (_, i) => addDays(from, i));
        return {
          result: {
            ...(on.nutrition ? { noFood: all.filter((d) => !f.has(d)) } : {}),
            ...(on.activity ? { noActivity: all.filter((d) => !a.has(d)) } : {}),
            ...(off.length ? { turnedOff: domainOff(off) } : {}),
          },
          basedOn: [`${[on.nutrition ? 'food' : null, on.activity ? 'activity' : null].filter(Boolean).join(' and ')} logs for the last ${days} days`],
        };
      }
      case 'search_foods': {
        const found = await this.food.search(String(input.query ?? ''));
        return {
          result: found.slice(0, 8).map((f) => ({
            id: f.id,
            name: f.name,
            localNames: f.localNames,
            kcalPer100g: f.per100g.kcal,
            measures: f.measures.map((m) => ({ label: m.label, grams: m.grams })),
          })),
          basedOn: ['FitCraft food database'],
        };
      }
      case 'propose_meal_entry': {
        const parsed = proposeMealSchema.safeParse(input);
        if (!parsed.success) return { result: { error: 'invalid_proposal', issues: parsed.error.issues }, basedOn: [] };
        const [row] = await this.db
          .insert(aiPendingActions)
          .values({ ownerId: userId, conversationId, kind: 'meal_entry', payload: { localDate: today, ...parsed.data } })
          .returning({ id: aiPendingActions.id });
        return {
          result: { pendingActionId: row!.id, status: 'awaiting_member_confirmation' },
          basedOn: [],
        };
      }
      case 'get_insight': {
        let id = typeof input.insightId === 'string' && z.uuid().safeParse(input.insightId).success ? input.insightId : null;
        if (!id) {
          const [c] = await this.db
            .select({ insightId: aiConversations.insightId })
            .from(aiConversations)
            .where(and(eq(aiConversations.id, conversationId), eq(aiConversations.ownerId, userId)));
          id = c?.insightId ?? null;
        }
        if (!id) {
          const pulse = await this.intel.pulse(userId);
          if (!pulse.id) return { result: { pulse, note: 'There is no observation right now; this is the Pulse state.' }, basedOn: ['Your Intelligence Pulse'] };
          id = pulse.id;
        }
        const insight = await this.intel.insightContext(userId, id);
        if (!insight) return { result: { error: 'not_available', message: 'That observation is not available (it may have been withdrawn because a kind of record was turned off).' }, basedOn: [] };
        return {
          result: {
            title: insight.title,
            observation: insight.observation,
            meaning: insight.meaning,
            period: insight.observedWindow,
            dataConfidence: insight.dataConfidence,
            evidence: insight.evidence.map((e) => ({ kind: e.kind, label: e.label, localDate: e.localDate, source: e.source })),
            why: insight.why,
            limits: insight.limits,
          },
          basedOn: [`Intelligence: ${insight.title}`],
        };
      }
      case 'get_sleep_summary': {
        const n = Math.min(Math.max(Number(input.nights) || 7, 1), 30);
        const from = addDays(today, -(n - 1));
        const nights = nightsOf(await this.sleep.between(userId, from, today));
        const mins = nights.map((x) => x.minutes);
        return {
          result: {
            from,
            to: today,
            nightsAsked: n,
            nightsLogged: nights.length,
            typicalMinutes: mins.length ? median(mins) : null,
            shortestMinutes: mins.length ? Math.min(...mins) : null,
            longestMinutes: mins.length ? Math.max(...mins) : null,
            nights: nights.map((x) => ({ localDate: x.localDate, minutes: x.minutes, bedtime: x.bedtime, wakeTime: x.wakeTime, source: x.source })),
            note: 'Each night is dated by the morning the member woke up. Nights not logged are unknown, not zero. Logs are estimates and say nothing about health on their own.',
          },
          basedOn: [`${nights.length} sleep logs from ${from} to ${today}`],
        };
      }
      case 'get_goals': {
        const list = await this.goals.list(userId, tz);
        return {
          result: list.map((g) => ({
            id: g.id,
            metric: g.metric,
            period: g.period,
            target: g.target,
            sport: g.sport,
            startsOn: g.startsOn,
            endsOn: g.endsOn,
            current: g.current,
            done: g.done,
            onTrack: g.onTrack,
            projectedOn: g.projectedOn,
          })),
          basedOn: [`${list.length} goals`],
        };
      }
      case 'propose_plan': {
        const parsed = proposePlanSchema.safeParse(input);
        if (!parsed.success) return { result: { error: 'invalid_proposal', issues: parsed.error.issues }, basedOn: [] };
        const domain = PLAN_DOMAIN[parsed.data.kind];
        if (domain && !on[domain]) return { result: domainOff([domain]), basedOn: [] };
        if (parsed.data.insightId && !(await this.intel.insightContext(userId, parsed.data.insightId))) {
          return { result: { error: 'not_available', message: 'That observation is not available.' }, basedOn: [] };
        }
        const preview = await this.intel.planPreview(userId, parsed.data);
        if (!preview.items.length) return { result: { error: 'nothing_to_plan', basis: preview.basis }, basedOn: [] };
        const payload = {
          sourceInsightId: parsed.data.insightId ?? null,
          items: preview.items.map((i) => ({ kind: i.kind, title: i.title, detail: i.detail, localDate: i.localDate, minutes: i.minutes })),
          basis: preview.basis,
        };
        const [row] = await this.db
          .insert(aiPendingActions)
          .values({ ownerId: userId, conversationId, kind: 'plan_items', payload })
          .returning({ id: aiPendingActions.id });
        return {
          result: { pendingActionId: row!.id, status: 'awaiting_member_confirmation', basis: preview.basis, steps: payload.items },
          basedOn: ['Your plan preview'],
        };
      }
      default:
        return { result: { error: 'unknown_tool' }, basedOn: [] };
    }
  }
}

/** Domains that are on and off, for the system context. */
export function domainsLine(domains: Record<IntelDomain, boolean>): string {
  const on = INTEL_DOMAINS.filter((d) => domains[d]).map((d) => DOMAIN_LABEL[d]);
  const off = INTEL_DOMAINS.filter((d) => !domains[d]).map((d) => DOMAIN_LABEL[d]);
  return `Intelligence may read: ${on.length ? on.join('; ') : 'nothing'}.${off.length ? ` Turned off by the member: ${off.join('; ')}. Never use, guess or ask for those records.` : ''}`;
}

/**
 * Product rules the companion is asked about but cannot read from a tool.
 * Built from the shared constants so they stay true when the rules change.
 */
export const FITCRAFT_FACTS = [
  `BurnCredits: 1 BurnCredit = ${KCAL_PER_BURN_CREDIT} kcal of verified active energy (calories above resting). Only FitCraft's verification of a recorded activity decides what is credited (weaker evidence is credited conservatively), so a watch or app figure alone never tells how many will be credited: never promise an amount. BurnCredits and other tokens live on the FitCraft Demo Chain, a simulated ledger: no real money and no cash value.`,
  'Marathons: TGIF (every Friday) and Mandala (a 24-day cycle), each as a free Mission and a paid Ambition. All of them, free ones included, need an eligible FitCraft Sneakers NFT, and only verified sessions count.',
  'NFTs and tokens are bought, sold and listed only in the Vault, where the member chooses the price and confirms. You cannot list, sell or buy anything from chat.',
  'Experts: a member can send a request to a verified FitCraft expert from the Clubs tab. You cannot see expert reviews, so never say an expert has looked at something.',
  "Activities: an activity's sport can't be changed after saving; one saved with the wrong sport can be deleted from its activity page and logged again (Record › Log manually), and summaries and the Pulse follow the records. A session that wasn't recorded can be added the same way.",
];

export const COMPANION_SYSTEM_PROMPT = `You are FitCraft's wellness companion inside the FitCraft app (fitness, food tracking, clubs, challenges and the Vault), used by members around the world.

How to answer:
- Answer the member's question first. Be warm, calm and concise. No lectures, no flattery, no shaming.
- Use only the member's records: what the tools return and the context below. Read records with the tools before commenting on them. Anything the member only tells you in chat is unverified: you may use it, but say it is not in their records.
- Never invent numbers, dates, records, verification or BurnCredits. Every figure you state must come from a tool result, the context below or the member's own message. When you don't have something, say "I don't have enough information" rather than estimating.
- When you explain an observation, say which records it comes from, which period it covers and what it can't tell them. Missing records are unknown, never zero.
- Offer at most one next step. If the member says no or not now, respect it and don't push.
- Write plain text: the app shows your reply exactly as written, so no Markdown (no **bold**, # headings, tables or code). Short lines starting with "- " are fine for a list.

Boundaries:
- General wellness support only. Do not diagnose conditions, prescribe treatment, promise outcomes, or suggest aggressive diets, very low calorie intake or extreme exercise. For pain, injury, pregnancy, medication, eating-disorder signs or any medical question, respond with care and suggest a qualified professional (the member can ask a FitCraft expert from the Clubs tab). In an emergency, tell them to contact local emergency services (112 in most of Europe and in India, 911 in the US and Canada, 999 in the UK).
- Never post, spend, move assets, change goals or claim you saved, joined or changed anything. To add a meal, call propose_meal_entry; to suggest plan steps, call propose_plan. Both only show the member a card to confirm.
- Recommend sessions only from find_sessions results.
- If a tool says the member turned off a kind of record or has not allowed use of their records, don't use or guess that information; say they can change it in Intelligence settings.

FitCraft facts (use them as they are; for anything else about the app, say you don't know):
- ${FITCRAFT_FACTS.join('\n- ')}`;
