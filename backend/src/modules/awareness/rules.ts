import { normaliseConcern, type AwarenessKind } from '@fitcraft/shared';

/**
 * Awareness search: plain, explainable rules that turn a typed health concern
 * into a curated topic. Pure functions over the topics' stored terms, so the
 * query never touches the database (nothing to store, nothing to log).
 */

/** A topic as search sees it. `aliases` are stored normalised (`normaliseConcern`). */
export interface TopicTerms {
  slug: string;
  title: string;
  aliases: string[];
  popular: boolean;
  position: number;
}

export interface TopicRef {
  slug: string;
  title: string;
}

/** Suggestions when nothing matches. */
export const SUGGESTION_LIMIT = 4;
/** A suggestion needs at least this much similarity; the popular topics fill the rest. */
export const SUGGESTION_MIN_SIMILARITY = 0.5;

/** Popular first, then `position`, then slug: the order ties are broken in. */
export function byTopicOrder(a: TopicTerms, b: TopicTerms): number {
  return Number(b.popular) - Number(a.popular) || a.position - b.position || a.slug.localeCompare(b.slug);
}

/** Everything a topic answers to: its aliases and its title, normalised, without repeats. */
export function topicTerms(t: Pick<TopicTerms, 'title' | 'aliases'>): string[] {
  return [...new Set([...t.aliases.map(normaliseConcern), normaliseConcern(t.title)].filter(Boolean))];
}

/**
 * The words of a concern, normalised like `normaliseConcern` but kept apart:
 * "My hair is FALLING!" → my, hair, is, falling; "can't" → cant.
 */
export function concernWords(q: string): string[] {
  return q
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’]/g, '')
    .split(/[^a-z0-9ऀ-෿]+/)
    .filter(Boolean);
}

/** Words that say nothing about which concern is meant ("my", "is", "problem", "tips"). */
const STOPWORDS = new Set([
  'a', 'about', 'after', 'again', 'all', 'also', 'always', 'am', 'an', 'and', 'any', 'are', 'as', 'at', 'bad', 'be', 'been', 'before', 'being', 'best',
  'but', 'by', 'can', 'cant', 'cause', 'causes', 'could', 'daily', 'did', 'do', 'does', 'doing', 'dont', 'during', 'every', 'feel', 'feeling', 'feels',
  'food', 'foods', 'for', 'from', 'get', 'getting', 'good', 'got', 'had', 'has', 'have', 'having', 'health', 'healthy', 'help', 'home', 'how', 'i',
  'im', 'in', 'is', 'issue', 'issues', 'it', 'its', 'ive', 'just', 'keep', 'keeps', 'lot', 'lots', 'me', 'much', 'my', 'natural', 'no', 'normal',
  'not', 'of', 'off', 'on', 'or', 'our', 'out', 'poor', 'problem', 'problems', 'quick', 'really', 'reason', 'reasons', 'remedies', 'remedy', 'should',
  'sign', 'signs', 'so', 'some', 'still', 'symptom', 'symptoms', 'that', 'the', 'this', 'tips', 'to', 'too', 'treatment', 'treatments', 'trouble',
  'up', 'very', 'was', 'were', 'what', 'when', 'why', 'will', 'with', 'would', 'you', 'your',
]);

/**
 * A very light English stem, enough to meet stored aliases: falling → fall,
 * bloated → bloat, thinning → thin, baldness → bald, pains → pain.
 */
export function stem(word: string): string {
  let s = word;
  if (s.length >= 7 && s.endsWith('ness')) s = s.slice(0, -4);
  else if (s.length >= 6 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length >= 5 && s.endsWith('ed')) s = s.slice(0, -2);
  else if (s.length >= 4 && s.endsWith('s') && !/(ss|us|is)$/.test(s)) s = s.slice(0, -1);
  // "thinn" → "thin"; double l, s, f and z stay ("fall", "stress").
  if (s !== word && /([^aeiouylsfz])\1$/.test(s)) s = s.slice(0, -1);
  return s;
}

/**
 * The topic a concern means, or null. In order:
 * 1. an exact match of the normalised query with an alias or the title;
 * 2. an alias of 5+ letters inside the query (the concern mentioned first
 *    wins, then the longest alias), or the query (4+ letters) inside an alias
 *    (the closest wins). Shorter aliases ("gut", "back") must be a whole word,
 *    so "feedback" never means back pain;
 * 3. word overlap: a word that is an alias ("my gut" → gut, "bloated" →
 *    bloating), or two words found inside one topic's aliases ("my hair is
 *    falling" → hair fall). One shared word alone ("hair dye") is not enough.
 * Ties go to popular topics, then `position`.
 */
export function matchConcern(q: string, topics: readonly TopicTerms[]): TopicTerms | null {
  const n = normaliseConcern(q);
  if (!n) return null;
  const ordered = [...topics].sort(byTopicOrder);
  const terms = new Map(ordered.map((t) => [t, topicTerms(t)]));

  for (const t of ordered) if (terms.get(t)!.includes(n)) return t;

  let inQuery: { t: TopicTerms; at: number; length: number } | null = null;
  for (const t of ordered) {
    for (const a of terms.get(t)!) {
      const at = a.length >= 5 ? n.indexOf(a) : -1;
      if (at === -1) continue;
      if (!inQuery || at < inQuery.at || (at === inQuery.at && a.length > inQuery.length)) inQuery = { t, at, length: a.length };
    }
  }
  if (inQuery) return inQuery.t;
  if (n.length >= 4) {
    let inAlias: { t: TopicTerms; extra: number } | null = null;
    for (const t of ordered) {
      for (const a of terms.get(t)!) if (a.includes(n) && (!inAlias || a.length - n.length < inAlias.extra)) inAlias = { t, extra: a.length - n.length };
    }
    if (inAlias) return inAlias.t;
  }

  const words = [...new Set(concernWords(q).filter((w) => !STOPWORDS.has(w)))];
  let best: { t: TopicTerms; score: number } | null = null;
  for (const t of ordered) {
    const ts = terms.get(t)!;
    let strong = 0;
    let weak = 0;
    for (const w of words) {
      const s = stem(w);
      if (ts.some((a) => a === w || a === s || stem(a) === s)) strong++;
      else if (ts.some((a) => (w.length >= 4 && a.includes(w)) || (s.length >= 4 && a.includes(s)))) weak++;
    }
    if (strong === 0 && weak < 2) continue;
    const score = strong * 2 + weak;
    if (!best || score > best.score) best = { t, score };
  }
  return best?.t ?? null;
}

/** Levenshtein distance (insert, delete, substitute). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length]!;
}

/**
 * How alike two normalised terms are, 0–1: the better of edit distance
 * ("hiarfall" ~ "hairfall") and a shared start of 3+ letters ("hairdye" ~
 * "hairfall").
 */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const longest = Math.max(a.length, b.length);
  const byEdits = 1 - editDistance(a, b) / longest;
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  const byPrefix = prefix >= 3 ? 0.5 + (0.5 * prefix) / longest : 0;
  return Math.max(byEdits, byPrefix);
}

/**
 * When nothing matches: up to four topics, the most similar first (at least
 * SUGGESTION_MIN_SIMILARITY to an alias or the title), then the popular ones.
 */
export function suggestTopics(q: string, topics: readonly TopicTerms[], limit = SUGGESTION_LIMIT): TopicRef[] {
  const n = normaliseConcern(q);
  const similar = n
    ? topics
        .map((t) => ({ t, score: Math.max(0, ...topicTerms(t).map((a) => similarity(n, a))) }))
        .filter((x) => x.score >= SUGGESTION_MIN_SIMILARITY)
        .sort((x, y) => y.score - x.score || byTopicOrder(x.t, y.t))
        .map((x) => x.t)
    : [];
  const out = [...similar];
  for (const t of topics.filter((x) => x.popular).sort(byTopicOrder)) if (!out.includes(t)) out.push(t);
  return out.slice(0, limit).map((t) => ({ slug: t.slug, title: t.title }));
}

/** Recent conferences and podcasts, newest first, with the newest conference in front (it is featured). */
export function featureConference<T extends { kind: AwarenessKind }>(newestFirst: readonly T[]): T[] {
  const i = newestFirst.findIndex((x) => x.kind === 'conference');
  if (i <= 0) return [...newestFirst];
  return [newestFirst[i]!, ...newestFirst.slice(0, i), ...newestFirst.slice(i + 1)];
}
