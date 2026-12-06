/**
 * The phone's language and language names, for "Read in Spanish" on a real
 * story. No extra module: the device locale comes from Intl, and names fall
 * back to a short list where Intl.DisplayNames isn't available.
 */

/** "es" from "es-MX"; lower case. */
export const baseLanguage = (code: string | null | undefined) => (code ?? '').trim().split(/[-_]/)[0]!.toLowerCase();

/** The phone's language, e.g. "es". English when it can't be read. */
export function phoneLanguage(): string {
  try {
    return baseLanguage(Intl.DateTimeFormat().resolvedOptions().locale) || 'en';
  } catch {
    return 'en';
  }
}

export const sameLanguage = (a: string | null | undefined, b: string | null | undefined) => baseLanguage(a) === baseLanguage(b);

const NAMES: Record<string, string> = {
  ar: 'Arabic',
  bn: 'Bengali',
  da: 'Danish',
  de: 'German',
  el: 'Greek',
  en: 'English',
  es: 'Spanish',
  fa: 'Persian',
  fi: 'Finnish',
  fil: 'Filipino',
  fr: 'French',
  gu: 'Gujarati',
  he: 'Hebrew',
  hi: 'Hindi',
  id: 'Indonesian',
  it: 'Italian',
  ja: 'Japanese',
  kn: 'Kannada',
  ko: 'Korean',
  ml: 'Malayalam',
  mr: 'Marathi',
  ms: 'Malay',
  nl: 'Dutch',
  no: 'Norwegian',
  nb: 'Norwegian',
  pa: 'Punjabi',
  pl: 'Polish',
  pt: 'Portuguese',
  ro: 'Romanian',
  ru: 'Russian',
  sv: 'Swedish',
  sw: 'Swahili',
  ta: 'Tamil',
  te: 'Telugu',
  th: 'Thai',
  tr: 'Turkish',
  uk: 'Ukrainian',
  ur: 'Urdu',
  vi: 'Vietnamese',
  zh: 'Chinese',
};

/** "Spanish" for "es", in English like the rest of the app. */
export function languageName(code: string): string {
  const base = baseLanguage(code);
  try {
    const DisplayNames = (Intl as unknown as { DisplayNames?: new (locales: string[], o: { type: 'language' }) => { of: (c: string) => string | undefined } }).DisplayNames;
    if (DisplayNames) {
      const name = new DisplayNames(['en'], { type: 'language' }).of(base);
      if (name && name.toLowerCase() !== base) return name;
    }
  } catch {
    // Fall through to the list.
  }
  return NAMES[base] ?? base.toUpperCase();
}
