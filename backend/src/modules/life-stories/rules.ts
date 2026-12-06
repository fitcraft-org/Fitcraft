import {
  LIFE_STORY_MIN_SECTIONS,
  LIFE_STORY_PROMPTS,
  type LifeStoryPromptKey,
  type LifeStoryState,
  type MilestoneTrust,
  type Visibility,
} from '@fitcraft/shared';
import { z } from 'zod';
import type { StoredLifeStoryMilestone, StoredLifeStorySection } from '../../db/schema';
import { extractClaims } from '../ai/grounding';

/**
 * Pure rules behind real stories: the risky-claims check, the state a story
 * moves to, what a card shows (reading time, quote, highlight, age range) and
 * the checks on AI writing help (no new numbers, names or claims).
 */

// ---------------------------------------------------------------- risky claims

/**
 * Health claims a person might make in good faith that a moderator must read
 * before anyone else does: cures, stopping medication, detoxes, starving,
 * purging, very fast weight loss, very low calorie diets, diet pills, miracle
 * or reversal claims, extreme fasting, and "no need for a doctor". A match
 * only sends the story to review; it never rejects it.
 */
const RISKY: readonly [code: string, re: RegExp][] = [
  ['cure_claim', /\b(cure|cured|cures|curing)\b/i],
  [
    'medication',
    /\b(stopped|stop|quit|quitting|came off|come off|coming off|ditched|gave up|give up|threw away|no longer (?:need|take|taking))\b[^.!?\n]{0,30}?\b(medications?|medicines?|meds|insulin|pills|tablets|prescriptions?)\b/i,
  ],
  ['detox', /\bdetox\w*/i],
  ['starving', /\bstarv(e|ed|es|ing|ation)\b/i],
  ['purging', /\bpurg(e|ed|es|ing)\b/i],
  ['rapid_weight_loss', /\b\d+(?:[.,]\d+)?\s*(?:kg|kgs|kilos?|kilograms?|lbs?|pounds?)\s+in\s+(?:just\s+|only\s+|under\s+)?(?:\d+|a|one|two|three|four)\s*(?:days?|weeks?)\b/i],
  ['very_low_calorie', /\b[1-7]\d{2}\s*(?:k?cals?|calories)\s*(?:a|per|each|every)\s*day\b/i],
  ['diet_pills', /\b(laxatives?|diet pills?|slimming pills?|appetite suppressants?|fat burners?)\b/i],
  ['miracle_claim', /\bmiracle\w*/i],
  ['reversal_claim', /\brevers(?:e|ed|es|ing)\s+(?:my\s+)?(?:type\s*[12]\s+)?(diabetes|disease|cancer|condition|illness)\b/i],
  ['extreme_fasting', /\b(water|dry|juice)\s+fast(?:s|ed|ing)?\b/i],
  ['doctor_dismissed', /\b(?:don'?t|do not|didn'?t|did not|never)\s+(?:need|needed|listen to)\s+(?:a\s+|my\s+|the\s+|any\s+)?doctors?\b/i],
];

/** The risky-claim codes found in the text, each once, in a stable order. */
export function riskyClaims(text: string): string[] {
  const t = text.replace(/[’‘]/g, "'");
  return RISKY.filter(([, re]) => re.test(t)).map(([code]) => code);
}

/** Every word of a story that a reader or the check sees. */
export function storyText(s: { title: string; summary: string; contentNote: string | null; sections: readonly StoredLifeStorySection[] }): string {
  return [s.title, s.summary, s.contentNote ?? '', ...s.sections.flatMap((x) => [x.body, ...x.photos.map((p) => p.caption)])].join('\n');
}

// ---------------------------------------------------------------- states

/** Submitting: Everyone or flagged → in_review; Followers or Only me → published. */
export function stateOnSubmit(visibility: Visibility, flagged: boolean): LifeStoryState {
  return visibility === 'everyone' || flagged ? 'in_review' : 'published';
}

/**
 * Editing a published story. It goes back to review when it ends up for
 * Everyone and anything changed (or it just became Everyone), or when the
 * changed words are flagged. Making it more private keeps it published.
 */
export function stateOnEdit(p: { visibility: Visibility; wasVisibility: Visibility; contentChanged: boolean; flagged: boolean }): 'published' | 'in_review' {
  if (p.visibility === 'everyone' && (p.contentChanged || p.wasVisibility !== 'everyone')) return 'in_review';
  if (p.flagged && p.contentChanged) return 'in_review';
  return 'published';
}

/** What is still missing before a story can be sent: a title and two answered prompts. */
export function missingForSubmit(s: { title: string; sections: readonly StoredLifeStorySection[] }): string[] {
  const missing: string[] = [];
  if (!s.title.trim()) missing.push('title');
  if (s.sections.filter((x) => x.body.trim()).length < LIFE_STORY_MIN_SECTIONS) missing.push('sections');
  return missing;
}

// ---------------------------------------------------------------- what a card shows

const WORDS_PER_MINUTE = 200;

export function readMinutes(s: { summary: string; sections: readonly StoredLifeStorySection[] }): number {
  const words = [s.summary, ...s.sections.map((x) => x.body)].join(' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
}

const QUOTE_ORDER: readonly LifeStoryPromptKey[] = ['advice', 'now', 'change', 'hard', 'why', 'start'];

/** One short line from the story for the hero: the first sentence of 20–160 characters, advice first. */
export function quoteOf(sections: readonly StoredLifeStorySection[]): string | null {
  for (const key of QUOTE_ORDER) {
    const body = sections.find((s) => s.promptKey === key)?.body.trim();
    if (!body) continue;
    const first = body.split(/(?<=[.!?])\s+/)[0]!.trim();
    if (first.length >= 20 && first.length <= 160) return first;
  }
  return null;
}

/** "50s" from a birth year, only for adults; null when unknown. */
export function ageRange(birthYear: number | null | undefined, year: number): string | null {
  if (!birthYear) return null;
  const age = year - birthYear;
  if (age < 18 || age > 110) return null;
  return `${Math.floor(age / 10) * 10}s`;
}

/** The headline checked fact on a card: active days, else the best streak, else the latest checked milestone. */
export function highlightOf(milestones: readonly StoredLifeStoryMilestone[]): { label: string; trust: MilestoneTrust } | null {
  const pick =
    milestones.find((m) => m.key === 'active_days') ??
    milestones.find((m) => m.key === 'streak_best') ??
    [...milestones].reverse().find((m) => m.trust === 'checked');
  return pick ? { label: pick.title, trust: pick.trust } : null;
}

/** Sections in prompt order, with their headings. */
export function orderedSections(sections: readonly StoredLifeStorySection[]): (StoredLifeStorySection & { heading: string })[] {
  return LIFE_STORY_PROMPTS.flatMap((p) => {
    const s = sections.find((x) => x.promptKey === p.key);
    return s ? [{ ...s, heading: p.heading }] : [];
  });
}

// ---------------------------------------------------------------- AI writing help

export const SHAPE_SYSTEM_PROMPT = [
  'You help a FitCraft member tidy their own true story about how moving more changed their life.',
  'Keep their voice, the first person and their meaning. Fix spelling, grammar and flow, and shorten rambling sentences.',
  'Never add facts, numbers, dates, names, places, results, products, medical claims or advice that are not in their words.',
  'Write every number exactly as they wrote it. Keep each section separate and keep its promptKey.',
  'Suggest a short title (at most 80 characters) and a one- or two-sentence summary (at most 200 characters) using only what they wrote.',
  'Reply with JSON only, no other text: {"title": "...", "summary": "...", "sections": [{"promptKey": "...", "body": "..."}]}',
].join('\n');

const shapedReplySchema = z.object({
  title: z.string().max(200).default(''),
  summary: z.string().max(600).default(''),
  sections: z.array(z.object({ promptKey: z.string(), body: z.string().max(6000) })).default([]),
});
export type ShapedReply = z.infer<typeof shapedReplySchema>;

/** The model's JSON (code fences and chatter around it are ignored); null when it isn't usable. */
export function parseShaped(raw: string): ShapedReply | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = shapedReplySchema.safeParse(JSON.parse(raw.slice(start, end + 1)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const SENTENCE_START = /(^|[.!?]\s+|\n\s*)$/;
const ALWAYS_OK = new Set(['i', "i'm", "i've", "i'd", "i'll", 'fitcraft']);

/** Capitalised words that are not at the start of a sentence: names, places and brands. */
function properNouns(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/[A-Z][\p{L}'’-]*/gu)) {
    const before = text.slice(0, m.index);
    if (SENTENCE_START.test(before)) continue;
    out.push(m[0].replace(/[’]/g, "'").replace(/'s$/i, ''));
  }
  return out;
}

const wordsOf = (text: string) => new Set(text.toLowerCase().replace(/[’]/g, "'").match(/[\p{L}\p{N}'-]+/gu) ?? []);

/**
 * What a suggestion adds that the member never wrote: numbers, dates and
 * times (as written), names (capitalised words mid-sentence) and risky
 * claims. Empty when the suggestion only reshapes their words.
 */
export function newFacts(original: string, suggestion: string): string[] {
  const have = extractClaims(original);
  const numbers = new Set(have.filter((c) => c.kind === 'number').map((c) => Number(c.value)));
  const other = new Set(have.filter((c) => c.kind !== 'number').map((c) => `${c.kind}:${c.value}`));
  const added: string[] = [];
  for (const c of extractClaims(suggestion)) {
    if (c.kind === 'number' ? !numbers.has(Number(c.value)) : !other.has(`${c.kind}:${c.value}`)) added.push(c.text);
  }
  const words = wordsOf(original);
  for (const name of properNouns(suggestion)) {
    const w = name.toLowerCase();
    if (!ALWAYS_OK.has(w) && !words.has(w)) added.push(name);
  }
  const risky = new Set(riskyClaims(original));
  for (const code of riskyClaims(suggestion)) if (!risky.has(code)) added.push(code);
  return [...new Set(added)];
}

/** Added to the prompt for the one retry. */
export function shapeCorrection(added: readonly string[]): string {
  return `Correction: your previous answer added things the member never wrote (${added.slice(0, 8).join(', ')}). Use only their words, numbers and names.`;
}

/** The member's own first sentence (≤ 240 characters), used when no summary can be suggested. */
export function firstSentence(text: string, max = 240): string {
  const first = text.trim().split(/(?<=[.!?])\s+/)[0] ?? '';
  return first.length <= max ? first : `${first.slice(0, max - 1).trimEnd()}…`;
}

// ---------------------------------------------------------------- updates

/** An update to a published story: for Everyone, or flagged → read by a moderator first; otherwise published at once. */
export function updateStateOnCreate(visibility: Visibility, flagged: boolean): 'in_review' | 'published' {
  return visibility === 'everyone' || flagged ? 'in_review' : 'published';
}

// ---------------------------------------------------------------- insights

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/**
 * One plain paragraph for the author: "1,240 people read your story. 86 said
 * it helped. 12 started Strength Basics after reading it."
 */
export function storyInsightsSummary(p: { published: boolean; reads: number; helped: number; inspired: number; kindWords: number; onlyHelpedTitle: string | null }): string {
  if (!p.published) return "Your story isn't published yet. Reads and kind words will show here once it is.";
  if (p.reads === 0) return 'No reads yet. Stories usually find their first readers within a few days.';
  const parts = [`${count(p.reads, 'person', 'people')} read your story.`];
  if (p.helped) parts.push(`${p.helped.toLocaleString('en-US')} said it helped.`);
  if (p.inspired) parts.push(`${count(p.inspired, 'person', 'people')} started ${p.onlyHelpedTitle ?? 'one of the things that helped you'} after reading it.`);
  if (p.kindWords) parts.push(`You have ${count(p.kindWords, 'kind word', 'kind words')}.`);
  return parts.join(' ');
}

// ---------------------------------------------------------------- translation

/** A BCP 47 tag, lower-case (`es`, `pt-br`), or null when it isn't one. */
export function normalizeLanguage(raw: string): string | null {
  const tag = raw.trim().replace(/_/g, '-').toLowerCase();
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(tag)) return null;
  return tag;
}

export const primaryLanguage = (tag: string) => tag.split('-')[0]!;

/** "Spanish", "Brazilian Portuguese"; null for a tag no language matches. */
export function languageName(tag: string): string | null {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }).of(tag);
    return name && name.toLowerCase() !== tag ? name : null;
  } catch {
    return null;
  }
}

/**
 * The numbers in a text in any common notation, sorted: "5.2" and "5,2" are
 * 5.2; "1,240", "1.240" and "1 240" are 1240; dates and times give their
 * parts ("12 Nov" 12; "6:30" 6 and 30). Used to check that a translation
 * keeps every number of the original and adds none.
 */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  const groups = /^\d{1,3}(?:[,.   ]\d{3})+$/;
  for (const m of text.matchAll(/\d+(?:[,.   ]\d+)*/g)) {
    let raw = m[0];
    // "6:30" and "2026-11-19" come through as separate runs already; a trailing separator is punctuation.
    raw = raw.replace(/[,.   ]+$/, '');
    if (groups.test(raw)) {
      out.push(Number(raw.replace(/[^\d]/g, '')));
      continue;
    }
    // A decimal ("5.2", "5,2"); anything else splits into its parts ("3, 4").
    const dec = raw.match(/^(\d+)[.,](\d+)$/);
    if (dec) out.push(Number(`${dec[1]}.${dec[2]}`));
    else for (const part of raw.split(/[^\d]+/)) if (part) out.push(Number(part));
  }
  return out.sort((a, b) => a - b);
}

/** True when both texts state exactly the same numbers. */
export function sameNumbers(original: string, translated: string): boolean {
  const a = numbersIn(original);
  const b = numbersIn(translated);
  return a.length === b.length && a.every((n, i) => n === b[i]);
}

export function translateSystemPrompt(target: string, from: string): string {
  return [
    `Translate a FitCraft member's true story from ${from} into ${target}.`,
    'Keep their voice, the first person, their meaning and every detail. Do not add, drop, soften or explain anything.',
    'Write every number, date and time with the same digits as the original. Never turn digits into words or words into digits.',
    'Keep names of people, places, clubs, courses and challenges as they are.',
    'Translate each part separately and keep every promptKey and id unchanged.',
    'Reply with JSON only, in the same shape as the input: {"title": "...", "summary": "...", "sections": [{"promptKey": "...", "heading": "...", "body": "..."}], "updates": [{"id": "...", "title": "...", "body": "..."}]}',
  ].join('\n');
}

const translatedSchema = z.object({
  title: z.string().max(400).default(''),
  summary: z.string().max(1000).default(''),
  sections: z.array(z.object({ promptKey: z.string(), heading: z.string().max(200).default(''), body: z.string().max(8000) })).default([]),
  updates: z.array(z.object({ id: z.string(), title: z.string().max(300).default(''), body: z.string().max(4000) })).default([]),
});
export type TranslatedReply = z.infer<typeof translatedSchema>;

/** The model's JSON (code fences and chatter around it are ignored); null when it isn't usable. */
export function parseTranslated(raw: string): TranslatedReply | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = translatedSchema.safeParse(JSON.parse(raw.slice(start, end + 1)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface TranslationSource {
  title: string;
  summary: string;
  sections: { promptKey: LifeStoryPromptKey; heading: string; body: string }[];
  updates: { id: string; title: string; body: string }[];
}

/**
 * Checks a translation part by part against the source: every part present,
 * non-empty where the original isn't, and with the same numbers. Returns the
 * parts that pass (by key) and the keys of those that don't.
 */
export function checkTranslation(source: TranslationSource, reply: TranslatedReply | null): { ok: Map<string, string>; bad: string[] } {
  const ok = new Map<string, string>();
  const bad: string[] = [];
  const part = (key: string, original: string, translated: string | undefined) => {
    const t = (translated ?? '').trim();
    if (!original.trim()) ok.set(key, '');
    else if (t && sameNumbers(original, t)) ok.set(key, t);
    else bad.push(key);
  };
  part('title', source.title, reply?.title);
  part('summary', source.summary, reply?.summary);
  for (const s of source.sections) {
    const r = reply?.sections.find((x) => x.promptKey === s.promptKey);
    part(`section:${s.promptKey}:heading`, s.heading, r?.heading);
    part(`section:${s.promptKey}`, s.body, r?.body);
  }
  for (const u of source.updates) {
    const r = reply?.updates.find((x) => x.id === u.id);
    part(`update:${u.id}:title`, u.title, r?.title);
    part(`update:${u.id}`, u.body, r?.body);
  }
  return { ok, bad };
}
