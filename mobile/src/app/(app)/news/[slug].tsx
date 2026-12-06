import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton } from '@/components/frost/Liquid';
import { EmptyState, Enter, Text } from '@/components/ui';
import { articleBySlug } from '@/features/news/articles';
import { PHOTOS } from '@/lib/photos';
import { useTheme } from '@/theme';

/** One News guide: a photo, the headline, the text and the sources it follows. */
export default function ArticleScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const a = articleBySlug(String(slug));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const hero = Math.round(Math.min(width, 520) * 0.9);

  if (!a) {
    return (
      <View style={{ flex: 1, backgroundColor: canvasBase('awareness'), paddingTop: insets.top + 60, paddingHorizontal: 20 }}>
        <Canvas scene="awareness" />
        <EmptyState icon="document" title="This guide isn't here" body="It may have been updated or removed." action={{ label: 'Go back', onPress: back }} />
      </View>
    );
  }

  return (
    // The canvas colour, so the photo's fade meets it without a seam; Awareness's faint lavender light sits under the text.
    <View style={{ flex: 1, backgroundColor: canvasBase('awareness') }}>
      <Canvas scene="awareness" />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 48 }} showsVerticalScrollIndicator={false}>
        <View style={{ height: hero }}>
          <Image source={PHOTOS[a.photo]} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityIgnoresInvertColors />
          <LinearGradient colors={[canvasFade('awareness', 0.35), canvasFade('awareness', 0), canvasFade('awareness', 0.75), canvasFade('awareness', 1)]} locations={[0, 0.3, 0.75, 1]} style={StyleSheet.absoluteFill} />
        </View>

        <Enter style={{ marginTop: -96, paddingHorizontal: 20, gap: 14, maxWidth: 680, alignSelf: 'center', width: '100%' }}>
          <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.meta, color: INK.body }}>
            {a.topic} · {a.minutes} min read · {new Date(a.publishedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
          </Text>
          <Text accessibilityRole="header" style={{ fontSize: 32, lineHeight: 38, letterSpacing: -0.6, fontFamily: t.font.family.semibold, color: INK.title }}>
            {a.title}
          </Text>
          <Text style={{ fontSize: 17, lineHeight: 26, fontFamily: t.font.family.regular, color: INK.body }}>{a.dek}</Text>

          <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', marginVertical: 10 }} />

          {a.sections.map((s, i) => (
            <View key={i} style={{ gap: 12, marginBottom: 14 }}>
              {s.heading ? (
                <Text accessibilityRole="header" style={{ fontSize: 20, lineHeight: 26, letterSpacing: -0.2, fontFamily: t.font.family.semibold, color: INK.title, marginTop: 8 }}>
                  {s.heading}
                </Text>
              ) : null}
              {s.paragraphs.map((p, k) => (
                <Text key={k} style={styles.body}>
                  {p}
                </Text>
              ))}
              {s.list?.length ? (
                <View style={{ gap: 8 }}>
                  {s.list.map((item, k) => (
                    <View key={k} style={{ flexDirection: 'row', gap: 10 }}>
                      <View style={styles.bullet} />
                      <Text style={[styles.body, { flex: 1 }]}>{item}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ))}

          {a.sources.length ? (
            <View style={styles.sources}>
              <Text accessibilityRole="header" style={{ fontSize: 19, lineHeight: 25, letterSpacing: -0.2, fontFamily: t.font.family.semibold, color: INK.title }}>
                Sources
              </Text>
              {a.sources.map((src) => (
                <Text key={src} style={{ fontSize: 14, lineHeight: 20, color: INK.muted }}>
                  {src}
                </Text>
              ))}
              <Text style={{ fontSize: 13, lineHeight: 19, color: INK.meta, marginTop: 6 }}>General guidance, not medical advice. If you have a health condition, check with your doctor first.</Text>
            </View>
          ) : null}
        </Enter>
      </ScrollView>

      <View style={{ position: 'absolute', top: insets.top + 10, left: 14 }}>
        <LiquidButton size={44} icon="chevronLeft" accessibilityLabel="Back" onPress={back} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 16, lineHeight: 26, color: INK.body },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: INK.meta, marginTop: 10 },
  sources: { marginTop: 14, paddingTop: 24, gap: 8, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
});
