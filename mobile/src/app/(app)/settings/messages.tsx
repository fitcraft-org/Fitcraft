import type { DmAudience, MessagingSettings } from '@fitcraft/shared';
import { Alert, StyleSheet, Switch, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { CardWell } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, NeuSegment } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { Enter, Text } from '@/components/ui';
import { useMeData, useUpdateProfile } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

const AUDIENCE: { key: DmAudience; label: string }[] = [
  { key: 'following', label: 'I follow' },
  { key: 'followers', label: 'Followers' },
  { key: 'everyone', label: 'Everyone' },
];

const AUDIENCE_TEXT: Record<DmAudience, string> = {
  following: 'Only people you follow can message you straight away. Everyone else lands in Requests.',
  followers: 'People who follow you can message you straight away. Everyone else lands in Requests.',
  everyone: 'Anyone on FitCraft can message you straight away. You can still block anyone.',
};

/** A setting with a switch: an icon well in sky (chat is about people), the name, one line of meaning. */
function SwitchRow({ icon, title, body, value, onChange, disabled, first }: { icon: IconName; title: string; body: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; first?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.row, first ? null : styles.rule]}>
      <CardWell icon={icon} tone="social" size={42} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>{title}</Text>
        <Text style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted }}>{body}</Text>
      </View>
      <Switch
        accessibilityLabel={title}
        accessibilityHint={body}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: ACCENT.ink, false: '#2A2D33' }}
        thumbColor="#F4F8FC"
        ios_backgroundColor="#2A2D33"
        // react-native-web colours the "on" thumb with its own prop.
        {...({ activeThumbColor: '#F4F8FC' } as object)}
      />
    </View>
  );
}

/** Chat settings: who can start a chat, read receipts and notification previews. */
export default function MessageSettings() {
  const t = useTheme();
  const me = useMeData();
  const update = useUpdateProfile();
  const s: MessagingSettings = me.messaging ?? { audience: 'following', readReceipts: true, previews: true };
  const set = (patch: Partial<MessagingSettings>) => update.mutate({ messaging: patch }, { onError: (e) => Alert.alert("Couldn't save", errorMessage(e)) });

  return (
    <FrostPage title="Messages" titleIcon="chat" fallback="/settings" contentStyle={{ gap: 34 }}>
      <Enter>
        <View style={{ gap: 14 }}>
          <SectionLabel title="Who can message you" style={{ marginHorizontal: 2 }} />
          <NeuSegment options={AUDIENCE} value={s.audience} onChange={(audience) => set({ audience })} height={46} accessibilityLabel="Who can message you" />
          <Text accessibilityLiveRegion="polite" style={{ marginHorizontal: 2, fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.body }}>
            {AUDIENCE_TEXT[s.audience]}
          </Text>
        </View>
      </Enter>

      <Enter index={1}>
        <View style={{ gap: 6 }}>
          <SectionLabel title="In your chats" style={{ marginHorizontal: 2 }} />
          <View>
            <SwitchRow first icon="eye" title="Read receipts" body={'Others see "Seen" under their messages. Turning it off also hides theirs from you.'} value={s.readReceipts} onChange={(readReceipts) => set({ readReceipts })} />
            <SwitchRow icon="bell" title="Message previews" body={'Off shows only "New message", handy on a shared phone.'} value={s.previews} onChange={(previews) => set({ previews })} />
          </View>
        </View>
      </Enter>

      <Enter index={2}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginHorizontal: 2 }}>
          <View style={{ paddingTop: 2 }}>
            <Icon name="lock" size={15} color={INK.meta} />
          </View>
          <Text style={{ flex: 1, fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted }}>
            Chats are encrypted on the way and on our servers, but not end-to-end, so we can act on reports. The FitCraft assistant never reads your chats, and food, weight and body numbers can&apos;t be sent.
          </Text>
        </View>
      </Enter>
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 14 },
  rule: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
});
