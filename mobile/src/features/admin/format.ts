import type { ReviewFlag, Visibility } from '@fitcraft/shared';

import type { IconName } from '@/components/Icon';
import { formatRelative, humanize } from '@/lib/format';

/** The risky-claims codes (backend `life-stories/rules.ts`) in plain words. */
const RULE_LABEL: Record<string, string> = {
  cure_claim: 'Claims a cure',
  medication: 'Stopping medication',
  detox: 'A detox',
  starving: 'Starving',
  purging: 'Purging',
  rapid_weight_loss: 'Fast weight loss ("N kg in N days")',
  very_low_calorie: 'Very low calories a day',
  diet_pills: 'Laxatives or diet pills',
  miracle_claim: 'A miracle claim',
  reversal_claim: 'Reversing an illness',
  extreme_fasting: 'Water, dry or juice fasting',
  doctor_dismissed: '"No need for a doctor"',
};

export const ruleLabel = (code: string) => RULE_LABEL[code] ?? humanize(code);

/** Where a flag came from, for the line under it. */
export const FLAG_SOURCE: Record<ReviewFlag['source'], { text: string; icon: IconName }> = {
  ai: { text: 'Found by the AI check', icon: 'sparkle' },
  rules: { text: 'Found by the risky-claims check', icon: 'alert' },
  reports: { text: 'From member reports', icon: 'flag' },
  new_member: { text: 'New to Explore', icon: 'user' },
};

/** What a report says was wrong, in the words the report sheet uses. */
const REASON_LABEL: Record<string, string> = {
  spam: 'Spam',
  harassment: 'Harassment',
  hate: 'Hate',
  nudity: 'Nudity',
  self_harm: 'Self-harm',
  eating_disorder: 'Eating disorder content',
  dangerous: 'Dangerous activity',
  misinformation: 'Misinformation',
  privacy: 'Filmed or shared without agreeing',
  copyright: 'Copyright or music',
  child_safety: 'A child at risk',
  other: 'Something else',
};

export const reasonLabel = (reason: string) => REASON_LABEL[reason] ?? humanize(reason);

/** A reported thing, by its report target type. A reel is a post with a video. */
export function targetNoun(type: string, isReel = false): string {
  if (type === 'post') return isReel ? 'Reel' : 'Post';
  return (
    {
      comment: 'Comment',
      user: 'Account',
      activity: 'Activity',
      story: '24-hour story',
      life_story: 'Real story',
      kind_word: 'Kind word',
      message: 'Chat message',
    } as Record<string, string>
  )[type] ?? humanize(type);
}

export function targetIcon(type: string, isReel = false): IconName {
  if (type === 'post') return isReel ? 'reel' : 'image';
  return (
    {
      comment: 'comment',
      user: 'user',
      activity: 'move',
      story: 'image',
      life_story: 'book',
      kind_word: 'handHeart',
      message: 'chat',
    } as Record<string, IconName>
  )[type] ?? 'flag';
}

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  everyone: 'For everyone',
  followers: 'For followers',
  only_me: 'Only them',
};

/** "just now", "5 min ago", "yesterday", "12 Oct": to follow "Sent" or "Posted". */
export function ago(iso: string | null | undefined): string {
  if (!iso) return '';
  const rel = formatRelative(iso);
  return /^[A-Z][a-z]/.test(rel) ? rel.charAt(0).toLowerCase() + rel.slice(1) : rel;
}

/** "3 waiting" / "Nothing waiting". */
export const waiting = (n: number) => (n > 0 ? `${n.toLocaleString()} waiting` : 'Nothing waiting');

/** First name, for plain sentences ("Asha is told"). */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
