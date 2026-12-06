import { SHOP_CATEGORY_LABEL } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { INK, Pill, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { DemoNote, Gallery, HAIRLINE, Well } from '@/components/market/Parts';
import { Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useProduct } from '@/features/market/queries';
import { useTheme } from '@/theme';

/** A Fitness Shop product: photos, price, what it's for, a course that uses it, and a demo order. */
export default function ProductScreen() {
  const t = useTheme();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const q = useProduct(slug);
  const [qty, setQty] = useState(1);
  const p = q.data;
  const nudge = (d: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setQty((n) => Math.max(1, Math.min(5, n + d)));
  };
  const photos = p ? [p.imageUrl, ...p.gallery].filter((u, i, all): u is string => !!u && all.indexOf(u) === i) : [];

  return (
    <FrostPage
      scene="market"
      title="Fitness Shop"
      fallback="/"
      contentStyle={{ gap: 34 }}
      footer={
        p ? (
          <View style={{ gap: 10 }}>
            <DemoNote center text="Demo shop: orders are not charged or shipped." />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <NeuButton round={46} icon="minus" accessibilityLabel="One less" disabled={qty <= 1} onPress={() => nudge(-1)} />
                <Text accessibilityLabel={`Quantity ${qty}`} style={{ width: 26, textAlign: 'center', fontSize: 19, lineHeight: 24, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>
                  {qty}
                </Text>
                <NeuButton round={46} icon="plus" accessibilityLabel="One more" disabled={qty >= 5} onPress={() => nudge(1)} />
              </View>
              <NeuButton label={`Review · ₹${(p.priceInr * qty).toLocaleString('en-IN')}`} icon="arrowRight" iconAfter wellIcon height={56} onPress={() => router.push({ pathname: '/market/review', params: { kind: 'product', id: p.slug, qty: String(qty) } })} style={{ flex: 1 }} />
            </View>
          </View>
        ) : null
      }
      footerSpace={110}
    >
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !p ? (
        <SkeletonOut style={{ gap: 20 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this product">
          <Skeleton height={360} radius={30} />
          <Skeleton height={30} width="70%" />
          <Skeleton height={22} width="30%" />
          <Skeleton height={90} radius={20} />
        </SkeletonOut>
      ) : (
        <>
          <Enter index={0}>
            <View style={{ gap: 22 }}>
              <Gallery
                height={360}
                label={`${p.name}${photos.length ? '' : ': no photo yet'}`}
                slides={photos.length ? photos.map((uri) => ({ key: uri, render: () => <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} /> })) : [{ key: 'none', render: () => null }]}
              />
              <View style={{ gap: 8, marginHorizontal: 2 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pill label={SHOP_CATEGORY_LABEL[p.category]} />
                  {p.sample ? <Pill label="Sample" /> : null}
                </View>
                <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
                  {p.name}
                </Text>
                <Text accessibilityLabel={`${p.priceInr} rupees each`} style={{ fontSize: 26, lineHeight: 32, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>
                  ₹{p.priceInr.toLocaleString('en-IN')}
                </Text>
                <Text style={{ marginTop: 4, fontSize: 16, lineHeight: 24, color: INK.body }}>{p.blurb}</Text>
              </View>
            </View>
          </Enter>

          {p.details.length ? (
            <Enter index={1}>
              <Section title="Details">
                <View>
                  {p.details.map((d, i) => (
                    <View key={d} style={{ flexDirection: 'row', gap: 12, paddingVertical: 13, borderTopWidth: i ? 1 : 0, borderColor: HAIRLINE }}>
                      <View style={{ marginTop: 2 }}>
                        <Icon name="check" size={17} color={INK.muted} />
                      </View>
                      <Text style={{ flex: 1, fontSize: 15.5, lineHeight: 22, color: INK.body }}>{d}</Text>
                    </View>
                  ))}
                </View>
              </Section>
            </Enter>
          ) : null}

          {p.usedIn ? (
            <Enter index={2}>
              <Section title="Goes with">
                <PressableScale accessibilityRole="button" accessibilityLabel={`Used in ${p.usedIn.title}`} onPress={() => router.push(`/courses/${p.usedIn!.slug}`)} haptic="light" scaleTo={0.985} style={{ minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <Well icon={p.usedIn.craft === 'yoga' ? 'lotus' : 'dumbbell'} tone={p.usedIn.craft === 'yoga' ? 'calm' : 'move'} size={46} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>Used in {p.usedIn.title}</Text>
                    <Text style={{ fontSize: 13.5, lineHeight: 18, color: INK.meta }}>{p.usedIn.craft === 'yoga' ? 'A YogaCraft course' : 'A GymCraft course'}</Text>
                  </View>
                  <Icon name="chevronRight" size={16} color={INK.faint} />
                </PressableScale>
              </Section>
            </Enter>
          ) : null}
        </>
      )}
    </FrostPage>
  );
}
