import type { ProfilePrivacy, SectionAudience } from '@fitcraft/shared';
import { Alert, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuSegment } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Enter, Text } from '@/components/ui';
import { useMeData, useUpdateProfile } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

const AUDIENCE: { key: SectionAudience; label: string }[] = [
  { key: 'everyone', label: 'Everyone' },
  { key: 'followers', label: 'Followers' },
  { key: 'only_me', label: 'Only me' },
];

const SECTIONS: { key: keyof ProfilePrivacy; icon: IconName; title: string; body: string }[] = [
  { key: 'orbit', icon: 'target', title: 'Your Orbit', body: 'The ring of active days around your photo, and your streak.' },
  { key: 'insights', icon: 'trend', title: 'Insights', body: 'Momentum, your most active hour, sport mix, lifetime totals, and the "you vs them" card.' },
  { key: 'records', icon: 'award', title: 'Records and badges', body: 'Your fastest times, longest sessions and the badges you have earned.' },
];

/** Who sees each part of your profile. Food, weight and body numbers are never shown to anyone. */
export default function ProfilePrivacyScreen() {
  const t = useTheme();
  const me = useMeData();
  const update = useUpdateProfile();
  const privacy: ProfilePrivacy = me.profilePrivacy ?? { orbit: 'everyone', insights: 'everyone', records: 'everyone' };

  const set = (key: keyof ProfilePrivacy, value: SectionAudience) =>
    update.mutate({ profilePrivacy: { [key]: value } }, { onError: (e) => Alert.alert("Couldn't save", errorMessage(e)) });

  return (
    <FrostPage title="Profile privacy" titleIcon="lock" fallback="/settings" contentStyle={{ gap: 0 }}>
      <Enter>
        <Text style={{ marginHorizontal: 2, fontSize: 16, lineHeight: 23, fontFamily: t.font.family.regular, color: INK.body }}>
          Choose who sees each part of your profile.{me.isPrivate ? ' Your account is private, so only approved followers can see anything at all.' : ''}
        </Text>
      </Enter>
      {/* One part of the profile each: what it is, then who sees it. Sky is people. */}
      {SECTIONS.map((s, i) => (
        <Enter key={s.key} index={i + 1}>
          <View style={{ gap: 14, paddingVertical: 24, marginTop: i ? 0 : 10, borderTopWidth: i ? 1 : 0, borderTopColor: 'rgba(255,255,255,0.06)' }}>
            <View style={{ gap: 10 }}>
              <CardHeader icon={s.icon} tone="social" title={s.title} header />
              <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.muted }}>{s.body}</Text>
            </View>
            <NeuSegment options={AUDIENCE} value={privacy[s.key]} onChange={(v) => set(s.key, v)} height={46} accessibilityLabel={`Who sees ${s.title.toLowerCase()}`} />
          </View>
        </Enter>
      ))}
      <Enter index={4}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginHorizontal: 2, marginTop: 10 }}>
          <View style={{ paddingTop: 2 }}>
            <Icon name="lock" size={15} color={INK.meta} />
          </View>
          <Text style={{ flex: 1, fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted }}>Food, water, weight and body numbers are never shown on your profile, whatever you choose here.</Text>
        </View>
      </Enter>
    </FrostPage>
  );
}
