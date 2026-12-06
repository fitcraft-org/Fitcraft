import { SNEAKER_CLASS_INFO } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Share, StyleSheet, View } from 'react-native';

import { Facts, INK, Pill, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { DemoNote, Gallery, HAIRLINE, ModelImage, Price, StatBar, Well } from '@/components/market/Parts';
import { Icon } from '@/components/Icon';
import { AnimatedNumber, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { cap } from '@/components/vault/VaultUi';
import { useModel } from '@/features/market/queries';
import { sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

/**
 * A sneaker NFT: how it looks up close, what it is, its specifications, what
 * it earns and which marathons it enters. The price and the one Buy button
 * stay pinned at the bottom; Buy opens Review purchase, nothing is bought yet.
 */
export default function SneakerModelScreen() {
  const t = useTheme();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const q = useModel(slug);
  const m = q.data;
  const left = m ? Math.max(0, m.supply - m.minted) : 0;

  return (
    <FrostPage
      scene="market"
      title="Marketplace"
      fallback="/"
      contentStyle={{ gap: 36 }}
      right={m ? <LiquidButton size={44} icon="share" accessibilityLabel="Share this sneaker" onPress={() => void Share.share({ message: `${m.name}, ${m.priceFtc} FTC on the FitCraft Marketplace` })} /> : null}
      footer={
        m ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <View style={{ flex: 1, gap: 1 }}>
              <Price value={m.priceFtc} size={26} />
              <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>Fee and total at review</Text>
            </View>
            <NeuButton
              label={m.soldOut ? 'Sold out' : 'Buy'}
              accessibilityLabel={m.soldOut ? `${m.name} is sold out` : `Buy ${m.name}: review purchase`}
              accessibilityHint={m.soldOut ? undefined : 'Shows the fee and total before anything is bought'}
              icon="arrowRight"
              iconAfter
              wellIcon
              height={56}
              disabled={m.soldOut}
              onPress={() => router.push({ pathname: '/market/review', params: { kind: 'model', id: m.slug } })}
              style={{ flex: 1 }}
            />
          </View>
        ) : null
      }
      footerSpace={96}
    >
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !m ? (
        <SkeletonOut style={{ gap: 20 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this sneaker">
          <Skeleton height={360} radius={30} />
          <Skeleton height={30} width="70%" />
          <Skeleton height={16} width="45%" />
          <Skeleton height={120} radius={24} />
        </SkeletonOut>
      ) : (
        <>
          <Enter index={0}>
            <View style={{ gap: 22 }}>
              <Gallery
                height={360}
                label={m.gallery.length ? `${m.name}: a side view and ${m.gallery.length === 1 ? 'a close-up' : `${m.gallery.length} close-ups`}` : m.name}
                slides={[
                  { key: 'main', render: (w) => <ModelImage m={m} width={Math.min(300, w - 60)} /> },
                  ...m.gallery.map((uri, i) => ({ key: `${i}-${uri}`, render: () => <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} /> })),
                ]}
              />
              <View style={{ gap: 8, marginHorizontal: 2 }}>
                <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.meta }}>{m.collection} · Digital collectible</Text>
                <Text accessibilityRole="header" style={{ fontSize: 32, lineHeight: 38, letterSpacing: -0.6, fontFamily: t.font.family.semibold, color: INK.title }}>
                  {m.name}
                </Text>
                <Text style={{ fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.body }}>
                  {SNEAKER_CLASS_INFO[m.class].label} class · {cap(m.rarity)} rarity
                </Text>
                {m.owned || m.sample || m.soldOut ? (
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                    {m.soldOut ? <Pill label="Sold out" /> : null}
                    {m.owned ? <Pill label={`You own ${m.owned}`} icon="check" /> : null}
                    {m.sample ? <Pill label="Sample" /> : null}
                  </View>
                ) : null}
                <Text style={{ marginTop: 6, fontSize: 16, lineHeight: 24, color: INK.body }}>{m.blurb}</Text>
              </View>
            </View>
          </Enter>

          <Enter index={1}>
            <Section title="What it earns">
              <GlassCard radius={30} tone="reward" style={{ padding: 22, gap: 12 }}>
                <View accessible accessibilityLabel={`About ${m.profitPerMinute.toFixed(2)} $ProFit a minute`} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                  <AnimatedNumber value={m.profitPerMinute} format={(n) => `≈${n.toFixed(2)}`} style={{ fontFamily: t.font.family.dot, fontSize: 46, lineHeight: 52, color: INK.title, fontVariant: ['tabular-nums'] }} />
                  <Icon name="zap" size={15} color={TONE.reward.ink} filled />
                  <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.body }}>$ProFit a minute</Text>
                </View>
                <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>
                  Full rate in {m.fullRateSports.slice(0, 4).map((s) => sportLabel(s).toLowerCase()).join(', ')}
                  {m.fullRateSports.length > 4 ? ` and ${m.fullRateSports.length - 4} more` : ''}. Other sports earn half. Levels, boosts and staking add to it.
                </Text>
              </GlassCard>
            </Section>
          </Enter>

          <Enter index={2}>
            <Section title="Specifications">
              <View>
                {(['efficiency', 'luck', 'comfort', 'resilience'] as const).map((s, i) => (
                  <View key={s} style={{ borderTopWidth: i ? 1 : 0, borderColor: HAIRLINE }}>
                    <StatBar stat={s} value={m.stats[s]} />
                  </View>
                ))}
                <View style={{ borderTopWidth: 1, borderColor: HAIRLINE }}>
                  <StatBar stat="durability" value={100} max={100} />
                </View>
              </View>
            </Section>
          </Enter>

          <Enter index={3}>
            <Section title="Marathon entry">
              <View>
                {m.marathons.length ? (
                  m.marathons.map((r, i) => (
                    <View key={r.format}>
                      {i ? <View style={{ height: 1, backgroundColor: HAIRLINE, marginLeft: 60 }} /> : null}
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel={`${r.title}, ${r.line}. Mission and Ambition`}
                        disabled={!r.nextId}
                        onPress={() => r.nextId && router.push({ pathname: '/challenges/marathon/[id]', params: { id: r.nextId } })}
                        haptic="light"
                        scaleTo={0.985}
                        style={{ minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 14 }}
                      >
                        <Well icon="run" tone="move" size={46} />
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>{r.title}</Text>
                          <Facts items={[r.line, 'Mission and Ambition']} lines={2} style={{ fontSize: 13.5, lineHeight: 18 }} />
                        </View>
                        {r.nextId ? <Icon name="chevronRight" size={16} color={INK.faint} /> : null}
                      </PressableScale>
                    </View>
                  ))
                ) : (
                  <Text style={{ paddingVertical: 8, fontSize: 15, lineHeight: 21, color: INK.muted }}>No marathon takes this pair yet.</Text>
                )}
              </View>
              <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 18, color: INK.meta }}>Registering for a marathon is a separate step in Challenges.</Text>
            </Section>
          </Enter>

          <DemoNote text={`${left.toLocaleString('en-IN')} of ${m.supply.toLocaleString('en-IN')} left · On the FitCraft Demo Chain: no real money.`} />
        </>
      )}
    </FrostPage>
  );
}
