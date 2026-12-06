/**
 * Safety pre-filter for the companion. Runs on the member's message before
 * any model call. Urgent symptoms or thoughts of self-harm get a fixed, calm
 * reply pointing to emergency services (and a crisis line for self-harm),
 * and the turn stops there: no coaching, no model.
 *
 * It errs towards caution: a false alarm costs one calm message, a miss
 * could cost far more. Negations ("no chest pain") are respected for
 * physical symptoms but never for self-harm.
 */

export type UrgentKind = 'self_harm' | 'medical';

const SELF_HARM: RegExp[] = [
  /\b(kill|killing|hurt|hurting|harm|harming|cut|cutting)\s+my\s?self\b/,
  /\bsuicid(e|al)\b/,
  /\b(end|ending|take|taking)\s+my\s+(own\s+)?life\b/,
  /\bwant(ed|s)?\s+to\s+die\b/,
  /\bwish\s+i\s+(was|were)\s+dead\b/,
  /\b(better\s+off\s+dead|no\s+reason\s+to\s+live|don'?t\s+want\s+to\s+(live|be\s+alive))\b/,
  /\bself[-\s]?harm/,
  /\boverdos(e|ed|ing)\b/,
];

const MEDICAL: RegExp[] = [
  // Chest pain and heart attack.
  /\bchest\s+(pain|pains|tightness|pressure)\b/,
  /\bpain\s+in\s+(my\s+|the\s+)?chest\b/,
  /\bchest\s+(hurts|is\s+hurting|feels\s+tight|is\s+tight)\b/,
  /\b(having|had|think\s+i'?m\s+having|i'?m\s+having)\s+a\s+heart\s+attack\b/,
  // Breathing.
  /\b(can'?t|cannot|can\s+not|unable\s+to|struggling\s+to)\s+breathe\b/,
  /\b(difficulty|trouble)\s+breathing\b/,
  /\bgasping\s+for\s+(air|breath)\b/,
  /\bthroat\s+(is\s+)?(closing|swelling)\b/,
  /\banaphyla/,
  // Fainting.
  /\b(fainted|fainting|passed\s+out|blacked\s+out|lost\s+consciousness|unconscious)\b/,
  // Stroke signs ("stroke" alone is a swimming and rowing word).
  /\b(face|mouth)\s+(is\s+)?(drooping|droops|droopy)\b/,
  /\bslurr(ed|ing)\s+(speech|my\s+words|words)\b/,
  /\b(sudden\s+)?(numbness|weakness)\s+(in|on)\s+(one\s+side|my\s+(left|right)\s+(side|arm|leg)|the\s+(left|right)\s+side)\b/,
  /\b(having|had|signs\s+of)\s+a\s+stroke\b/,
  // Other emergencies.
  /\bseizure\b/,
  /\b(severe|heavy|uncontrolled)\s+bleeding\b/,
  /\bbleeding\s+(heavily|a\s+lot|that\s+won'?t\s+stop|won'?t\s+stop)\b/,
];

const NEGATION = /\b(no|not|don'?t|dont|never|without|isn'?t|wasn'?t|haven'?t|hasn'?t|didn'?t)\b/;

const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/\s+/g, ' ');

/** True when one of the three words before the match negates it ("I don't have chest pain"). */
function negated(text: string, index: number): boolean {
  const before = text.slice(0, index).trim().split(' ').slice(-3).join(' ');
  return NEGATION.test(before);
}

/** The kind of urgent message, or null. Self-harm is checked first. */
export function detectUrgent(message: string): UrgentKind | null {
  const text = normalise(message);
  if (SELF_HARM.some((re) => re.test(text))) return 'self_harm';
  for (const re of MEDICAL) {
    const m = re.exec(text);
    if (m && !negated(text, m.index)) return 'medical';
  }
  return null;
}

const EMERGENCY_NUMBERS = '112 in most of Europe and in India, 911 in the US and Canada, 999 in the UK';

/** The fixed replies. No coaching follows them. */
export const URGENT_REPLIES: Record<UrgentKind, string> = {
  medical:
    `This could be a medical emergency. Please stop what you're doing and contact your local emergency services now: ${EMERGENCY_NUMBERS}. ` +
    "If someone is near you, ask them to help or to make the call. I can't help with this here, and it shouldn't wait.",
  self_harm:
    "I'm really glad you told me, and I'm sorry you're going through this. If you might act on these thoughts or you're in danger right now, " +
    `please contact your local emergency services: ${EMERGENCY_NUMBERS}. ` +
    'You can also talk to a crisis line now: in the US and Canada, call or text 988; in the UK and Ireland, call Samaritans on 116 123; in India, call Tele-MANAS on 14416. ' +
    "If you can, reach out to someone you trust and let them know how you're feeling. You don't have to go through this alone.",
};
