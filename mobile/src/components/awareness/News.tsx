import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { GlassCard } from '@/components/frost/Matte';
import { PressableScale, Text } from '@/components/ui';
import type { Article } from '@/features/news/articles';
import { PHOTOS } from '@/lib/photos';
import { useTheme } from '@/theme';

/** "17 Nov": the day a guide was written. They are bundled with the app, so the date says how fresh each one is. */
export function guideDate(a: Article) {
  return new Date(`${a.publishedAt}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** "Running · 17 Nov · 3 min read". */
const metaLine = (a: Article) => `${a.topic} · ${guideDate(a)} · ${a.minutes} min read`;
const a11yLine = (a: Article) => `${a.title}. ${a.topic}, written ${guideDate(a)}, ${a.minutes} minute read`;

/** The lead guide: its photo, then the headline in the editorial face. */
export function NewsLead({ a, onPress }: { a: Article; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="link" accessibilityLabel={a11yLine(a)} onPress={onPress} scaleTo={0.985} haptic="light">
      <GlassCard radius={30} style={{ padding: 8 }}>
        <View style={{ height: 190, borderRadius: 22, overflow: 'hidden' }}>
          <Image source={PHOTOS[a.photo]} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
          <LinearGradient colors={['rgba(14,15,18,0)', 'rgba(14,15,18,0.6)']} locations={[0.5, 1]} style={StyleSheet.absoluteFill} />
        </View>
        <View style={{ paddingHorizontal: 10, paddingTop: 16, paddingBottom: 12, gap: 6 }}>
          <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>{metaLine(a)}</Text>
          <Text style={{ fontSize: 24, lineHeight: 29, letterSpacing: -0.3, fontFamily: t.font.family.semibold, color: INK.title }}>{a.title}</Text>
          <Text numberOfLines={3} style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>
            {a.dek}
          </Text>
        </View>
      </GlassCard>
    </PressableScale>
  );
}

/** A guide in a list: photo, headline, then topic, date and reading time. */
export function NewsRow({ a, onPress }: { a: Article; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="link" accessibilityLabel={a11yLine(a)} onPress={onPress} scaleTo={0.985} haptic="light" style={{ minHeight: 96, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
      <Image source={PHOTOS[a.photo]} style={{ width: 72, height: 72, borderRadius: 16 }} contentFit="cover" />
      {/* Headline first, then one quiet line: the same order as every other Awareness row. */}
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
          {a.title}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>
          {metaLine(a)}
        </Text>
      </View>
    </PressableScale>
  );
}

/** Guides straight on the page, with hairlines between them. */
export function NewsList({ items, onOpen }: { items: Article[]; onOpen: (a: Article) => void }) {
  return (
    <View>
      {items.map((a, i) => (
        <View key={a.slug} style={{ borderTopWidth: i ? 1 : 0, borderColor: 'rgba(255,255,255,0.06)' }}>
          <NewsRow a={a} onPress={() => onOpen(a)} />
        </View>
      ))}
    </View>
  );
}
