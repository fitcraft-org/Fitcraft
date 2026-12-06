/**
 * Grounding check for companion replies. After the model's final text, every
 * number, date and clock time in it must appear in this turn's evidence: the
 * tool results, the linked insight, the system context and the conversation
 * (the member's messages and earlier, already-checked replies). Unit
 * conversions the model reasonably makes (m → km, s → min, ml → L, a share
 * → %, minutes → "h min", seconds → "m:ss") count as supported.
 *
 * It is a guard against invented figures, not a proof of correctness:
 * numbers written as words ("four walks") are not checked.
 */

export type ClaimKind = 'number' | 'date' | 'time';

export interface Claim {
  kind: ClaimKind;
  /** As written in the reply. */
  text: string;
  /** number: the value; date: "MM-DD"; time: "H:MM" or "H:MM:SS" without a leading zero. */
  value: number | string;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const UUID_ANYWHERE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

const pad2 = (n: number) => String(n).padStart(2, '0');
const mmdd = (month: number, dayOfMonth: number) => `${pad2(month)}-${pad2(dayOfMonth)}`;
const validDay = (month: number, dayOfMonth: number) => month >= 1 && month <= 12 && dayOfMonth >= 1 && dayOfMonth <= 31;
/** "07:05" → "7:05"; "00:30" → "0:30". */
const normTime = (t: string) => t.replace(/^0(\d)/, '$1');

/** Numbers, dates and clock times stated in a text, each once per occurrence. */
export function extractClaims(text: string): Claim[] {
  const claims: Claim[] = [];
  let rest = ` ${text} `;
  const blank = (s: string) => ' '.repeat(s.length);
  const take = (re: RegExp, toClaims: (m: string[]) => Claim[]) => {
    rest = rest.replace(re, (...m: string[]) => {
      claims.push(...toClaims(m));
      return blank(m[0]!);
    });
  };

  // Record ids are not figures.
  rest = rest.replace(UUID_ANYWHERE, blank);
  // ISO dates and timestamps: 2026-11-19, 2026-11-19T06:00:00Z.
  take(/\b(\d{4})-(\d{2})-(\d{2})(?:T[\d:.]+Z?)?\b/g, (m) => {
    const [mo, d] = [Number(m[2]), Number(m[3])];
    return validDay(mo, d) ? [{ kind: 'date', text: m[0]!, value: mmdd(mo, d) }, { kind: 'number', text: m[1]!, value: Number(m[1]) }] : [];
  });
  // 19 Nov, 19th November 2026.
  take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b(?:,?\\s+(\\d{4}))?`, 'gi'), (m) => {
    const [d, mo] = [Number(m[1]), MONTHS[m[2]!.toLowerCase()] ?? 0];
    if (!validDay(mo, d)) return [];
    return [{ kind: 'date', text: m[0]!.trim(), value: mmdd(mo, d) }, ...(m[3] ? [{ kind: 'number' as const, text: m[3], value: Number(m[3]) }] : [])];
  });
  // Nov 19, November 19th, 2026.
  take(new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'gi'), (m) => {
    const [mo, d] = [MONTHS[m[1]!.toLowerCase()] ?? 0, Number(m[2])];
    if (!validDay(mo, d)) return [];
    return [{ kind: 'date', text: m[0]!.trim(), value: mmdd(mo, d) }, ...(m[3] ? [{ kind: 'number' as const, text: m[3], value: Number(m[3]) }] : [])];
  });
  // Clock times and durations: 23:10, 7:05, 27:41, 1:02:05.
  take(/(?<![\d:])(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\d:])/g, (m) => [{ kind: 'time', text: m[0]!, value: normTime(m[0]!) }]);
  // List markers ("1. ", "2) ") are layout, not claims.
  rest = rest.replace(/(^|\n)\s*\d{1,2}[.)]\s/g, (s) => blank(s));
  // Plain numbers: 14, 2.4, 1,850, 70%.
  take(/(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?/g, (m) => {
    const value = Number(`${m[1]!.replace(/,/g, '')}${m[2] ?? ''}`);
    return Number.isFinite(value) ? [{ kind: 'number', text: m[0]!, value }] : [];
  });
  return claims;
}

/** What the evidence supports. */
export interface Evidence {
  numbers: Set<number>;
  dates: Set<string>;
  times: Set<string>;
}

const key = (n: number) => Math.round(n * 100) / 100;

function addNumber(ev: Evidence, n: number) {
  if (!Number.isFinite(n)) return;
  const add = (x: number) => Number.isFinite(x) && ev.numbers.add(key(x));
  const rounded = (x: number) => {
    add(x);
    add(Math.round(x));
    add(Math.round(x * 10) / 10);
  };
  rounded(n);
  // Unit conversions: m → km, ml → L, g → kg; s → min, min → h; s → h.
  for (const k of [1000, 60, 3600]) rounded(n / k);
  // A 0–1 share as a percentage.
  if (n > 0 && n <= 1) rounded(n * 100);
  if (Number.isInteger(n) && n >= 60) {
    // Minutes as "7 h 10 min", seconds as "27 min 41 s".
    add(Math.floor(n / 60));
    add(n % 60);
    if (n < 86_400) {
      const h = Math.floor(n / 3600);
      const m = Math.floor((n % 3600) / 60);
      const s = n % 60;
      ev.times.add(h ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`);
      if (n < 1440) ev.times.add(`${Math.floor(n / 60)}:${pad2(n % 60)}`);
    }
  }
}

function addText(ev: Evidence, raw: string) {
  // Record ids are not figures.
  const text = raw.replace(UUID_ANYWHERE, ' ');
  // Evidence is read generously: digits inside words count too ("run_5k" supports "5k").
  for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) addNumber(ev, Number(m[0]));
  for (const c of extractClaims(text)) {
    if (c.kind === 'date') {
      ev.dates.add(c.value as string);
      // "on the 19th" and "in 2026" refer to a stated date.
      ev.numbers.add(Number((c.value as string).slice(3)));
    } else if (c.kind === 'time') {
      ev.times.add(c.value as string);
    } else {
      addNumber(ev, c.value as number);
    }
  }
}

/** Collects every number, date and time in the evidence (JSON values or text). */
export function collectEvidence(sources: readonly unknown[]): Evidence {
  const ev: Evidence = { numbers: new Set(), dates: new Set(), times: new Set() };
  const walk = (v: unknown, depth: number) => {
    if (depth > 12 || v == null) return;
    if (typeof v === 'number') addNumber(ev, v);
    else if (typeof v === 'string') addText(ev, v);
    else if (v instanceof Date) addText(ev, v.toISOString());
    else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (typeof v === 'object') {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        addText(ev, k);
        walk(x, depth + 1);
      }
    }
  };
  sources.forEach((s) => walk(s, 0));
  return ev;
}

export function isSupported(c: Claim, ev: Evidence): boolean {
  if (c.kind === 'date') return ev.dates.has(c.value as string);
  if (c.kind === 'time') return ev.times.has(c.value as string);
  return ev.numbers.has(key(c.value as number));
}

export interface GroundingResult {
  ok: boolean;
  /** The claims with no support, as written. */
  unsupported: string[];
}

export function checkGrounding(reply: string, sources: readonly unknown[]): GroundingResult {
  const claims = extractClaims(reply);
  if (!claims.length) return { ok: true, unsupported: [] };
  const ev = collectEvidence(sources);
  const unsupported = [...new Set(claims.filter((c) => !isSupported(c, ev)).map((c) => c.text))];
  return { ok: unsupported.length === 0, unsupported };
}

/** Added to the system prompt for the one retry. */
export function correctionNote(unsupported: readonly string[]): string {
  return (
    `Correction: your previous draft stated figures that are not in the member's records or this conversation (${unsupported.slice(0, 8).join(', ')}). ` +
    "Write the answer again using only numbers and dates that appear in tool results, the context above or the member's own words. " +
    "If you don't have a figure, say plainly that you don't have enough information instead of estimating."
  );
}

/** The honest reply when the figures still can't be supported. It contains no numbers. */
export const GROUNDING_FALLBACK =
  "I don't have enough information in your records to give you exact figures for that, so I'd rather not guess. " +
  'You can see your numbers on your Progress and Intelligence screens, or ask me about a specific day or record.';
