import { View } from 'react-native';

import { useTheme } from '@/theme';

import { TONE, type Tone } from './frost/Matte';
import { Icon, type IconName } from './Icon';
import { Text } from './ui';

/** Plain-language consent texts. Changing the wording requires bumping CONSENT_VERSION. */
export const CONSENT_TEXT = {
  ai_context: {
    title: 'Let FitCraft AI use my records',
    body:
      'When you chat with the FitCraft AI companion, it may read your own food logs, activities and club progress to give answers about your day. ' +
      'It can only suggest changes — nothing is saved, joined or posted unless you tap Confirm. You can turn this off at any time.',
  },
  social_share: {
    title: 'Share progress socially',
    body:
      'Lets FitCraft suggest sharing milestones and progress cards to your feed. Each post still needs you to tap Share, and you choose who sees it. ' +
      'Food logs, body metrics and health details are never shared automatically.',
  },
} as const;

function Point({ icon, tone, title, body }: { icon: IconName; tone: Tone; title: string; body: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 14, paddingVertical: 16 }}>
      <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE[tone].soft }}>
        <Icon name={icon} size={20} color={TONE[tone].ink} strokeWidth={2} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontFamily: t.font.family.semibold, fontSize: 17, lineHeight: 23, color: '#EEF3F9' }}>{title}</Text>
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' }}>{body}</Text>
      </View>
    </View>
  );
}

/** The two privacy promises, as an open list. */
export function PrivateVsShared() {
  return (
    <View>
      <Point icon="lock" tone="calm" title="Private by default" body="Your food diary, water, body metrics and health details are only visible to you." />
      <View style={{ height: 1, marginLeft: 60, backgroundColor: 'rgba(255,255,255,0.06)' }} />
      <Point
        icon="users"
        tone="social"
        title="Shared only when you choose"
        body="Activities and posts have their own visibility — Everyone, Followers or Only me — which you pick each time. You can hide the map and set privacy zones around home or work."
      />
    </View>
  );
}
