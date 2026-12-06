import type { ExpertSummary } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { humanize } from '@/lib/format';
import { useTheme } from '@/theme';

import { INK, PressCard } from './activity/Parts';
import { TONE } from './frost/Matte';
import { Icon } from './Icon';
import { Avatar, Text } from './ui';
import { Tag } from './vault/VaultUi';

/** Expert card with a verified tick and languages. */
export function ExpertCard({ expert: e }: { expert: ExpertSummary }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <PressCard onPress={() => router.push(`/experts/${e.user.id}`)} label={`${e.user.displayName}, ${humanize(e.discipline)}${e.isVerified ? ', verified' : ''}. ${e.headline}`} style={styles.card}>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <Avatar name={e.user.displayName} url={e.user.avatarUrl} size={56} ring={e.isVerified} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: t.font.family.semibold, fontSize: 17, lineHeight: 23, color: INK.title }}>
              {e.user.displayName}
            </Text>
            {e.isVerified ? <Icon name="shield" size={15} color={TONE.social.ink} filled /> : null}
          </View>
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 13.5, lineHeight: 18, color: INK.muted }}>{humanize(e.discipline)}</Text>
        </View>
        <Icon name="chevronRight" size={16} color={INK.faint} />
      </View>
      <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>{e.headline}</Text>
      {e.areas.length ? (
        // What they help with, as tags; the languages read as one labelled line below.
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {e.areas.slice(0, 3).map((a) => (
            <Tag key={a} label={humanize(a)} />
          ))}
        </View>
      ) : null}
      {e.languages.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="globe" size={14} color={INK.meta} />
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: INK.meta }}>
            Speaks {e.languages.join(', ')}
          </Text>
        </View>
      ) : null}
    </PressCard>
  );
}

const styles = StyleSheet.create({
  card: { padding: 20, gap: 14 },
});
