import {
  MAX_PROJENATIONS,
  PROJENATION_SECONDS,
  SNEAKER_CLASS_INFO,
  type Sneaker,
} from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, View, useWindowDimensions } from 'react-native';

import { INK, ProgressLine, Section } from '@/components/activity/Parts';
import { CARD_HAIRLINE, CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { StartRadar } from '@/components/skia/StartRadar';
import { Enter, ErrorState, Skeleton, SkeletonOut, Text, ToggleRow } from '@/components/ui';
import { SneakerArt } from '@/components/vault/SneakerArt';
import {
  DemoChainNote,
  DemoNote,
  Meter,
  RarityBadge,
  SneakerTile,
  Tag,
  Well,
  cap,
  formatToken,
  sneakerName,
  useVaultType,
} from '@/components/vault/VaultUi';
import {
  useProjenate,
  useProjenationQuote,
  useSneaker,
  useSneakers,
  useVault,
} from '@/features/vault/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

const GAP = 12;

/** The Oxygen stage: 108 seconds of a breathing radar, then the reveal. */
function Oxygen({ childId, onDone }: { childId: string; onDone: () => void }) {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const child = useSneaker(childId);
  const [now, setNow] = useState(() => Date.now());
  const hatchAt = child.data?.hatchAt ? new Date(child.data.hatchAt).getTime() : null;
  const left = hatchAt ? Math.max(0, Math.ceil((hatchAt - now) / 1000)) : PROJENATION_SECONDS;
  const revealed = !!child.data?.hatched;
  useEffect(() => {
    if (revealed) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [revealed]);
  const refetch = child.refetch;
  useEffect(() => {
    if (hatchAt && left === 0 && !revealed) {
      void refetch().then(
        () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
      );
    }
  }, [hatchAt, left, revealed, refetch]);

  if (revealed && child.data) {
    const s = child.data;
    return (
      <FrostPage
        scene="market"
        title="A sneaker is born"
        titleIcon="sparkle"
        fallback="/vault"
        footerSpace={60}
        footer={
          <View style={{ gap: 10 }}>
            <NeuButton
              label="See your new sneaker"
              icon="sneaker"
              wellIcon
              height={56}
              onPress={() => router.replace(`/vault/sneakers/${s.id}`)}
            />
            <NeuButton label="Projenate again" height={48} onPress={onDone} />
          </View>
        }
      >
        <Enter>
          <GlassCard
            tone="reward"
            radius={32}
            style={{ padding: 22, gap: 14, alignItems: 'center' }}
          >
            <SneakerArt
              seed={s.seed}
              cls={s.class}
              rarity={s.rarity}
              width={Math.min(320, width - 84)}
            />
            <RarityBadge rarity={s.rarity} />
            <Text
              accessibilityRole="header"
              style={[type.pageTitle, { fontSize: 28, lineHeight: 34, textAlign: 'center' }]}
            >
              {sneakerName(s)}
            </Text>
            <Text style={[type.body, { textAlign: 'center' }]}>
              {s.class ? SNEAKER_CLASS_INFO[s.class].blurb : ''}. Born from #{s.parents?.[0]} + #
              {s.parents?.[1]}.
            </Text>
            <DemoNote
              text="Minted on the FitCraft Demo Chain. A demo collectible, not a real asset."
              style={{ alignSelf: 'stretch' }}
            />
          </GlassCard>
        </Enter>
      </FrostPage>
    );
  }

  const pct = 1 - left / PROJENATION_SECONDS;
  const radar = Math.min(300, width - 60);
  return (
    <FrostPage scene="market" title="Oxygen" titleIcon="sparkle" fallback="/vault">
      <View style={{ alignItems: 'center', gap: 22 }}>
        <View
          style={{ width: radar, height: radar, alignItems: 'center', justifyContent: 'center' }}
        >
          <StartRadar size={radar} core={84} active />
          <View
            style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}
            pointerEvents="none"
          >
            <SneakerArt
              seed={child.data?.seed ?? 7}
              cls={null}
              rarity={null}
              hatched={false}
              width={150}
              background={false}
            />
          </View>
        </View>
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Text
            accessibilityLabel={`${left} seconds left`}
            style={{
              fontFamily: t.font.family.dot,
              fontSize: 60,
              lineHeight: 68,
              color: INK.title,
              fontVariant: ['tabular-nums'],
            }}
          >
            {left}
          </Text>
          <Text style={type.meta}>seconds until the reveal</Text>
        </View>
        <ProgressLine share={pct} height={6} style={{ alignSelf: 'stretch' }} />
        <Text style={[type.body, { textAlign: 'center' }]}>
          Your new sneaker is breathing its first 108 seconds. Its class, rarity and stats are
          revealed when Oxygen ends.
        </Text>
        <Text style={[type.meta, { textAlign: 'center' }]}>
          You can leave this page: the sneaker hatches on its own and waits in My sneakers.
        </Text>
      </View>
    </FrostPage>
  );
}

/** Projenation: combine two sneakers and $FTC into a new one. */
export default function ProjenationScreen() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ a?: string }>();
  const sneakers = useSneakers();
  const vault = useVault();
  const [picked, setPicked] = useState<string[]>(params.a ? [params.a] : []);
  const [post, setPost] = useState(true);
  const [childId, setChildId] = useState<string | null>(null);
  const projenate = useProjenate();
  const [a, b] = picked;
  const quote = useProjenationQuote(a ?? null, b ?? null);

  if (childId) {
    return (
      <Oxygen
        childId={childId}
        onDone={() => {
          setChildId(null);
          setPicked([]);
        }}
      />
    );
  }

  const eligible = (s: Sneaker) => s.hatched && !s.listing && s.projenations < MAX_PROJENATIONS;
  const list = sneakers.data ?? [];
  const toggle = (id: string) =>
    setPicked((p) =>
      p.includes(id) ? p.filter((x) => x !== id) : p.length >= 2 ? [p[1]!, id] : [...p, id],
    );
  const bal = vault.data?.balances;
  const short =
    quote.data && bal ? bal.FTC < quote.data.costFtc || bal.PROFIT < quote.data.costProfit : false;
  const cell = Math.floor((width - 40 - GAP) / 2);
  const enough = !sneakers.isLoading && !sneakers.isError && list.filter(eligible).length >= 2;
  const why = (s: Sneaker) =>
    !s.hatched ? 'Still hatching' : s.listing ? 'Listed for sale' : 'No Projenations left';

  return (
    <FrostPage
      scene="market"
      title="Projenation"
      titleIcon="sparkle"
      fallback="/vault"
      contentStyle={{ gap: 34 }}
      footerSpace={enough ? 30 : 0}
      footer={
        enough ? (
          <View style={{ gap: 8 }}>
            <NeuButton
              label={
                projenate.isPending
                  ? 'Starting…'
                  : short
                    ? 'Not enough tokens'
                    : !a || !b
                      ? `Choose ${2 - picked.length} more`
                      : 'Begin Projenation'
              }
              icon="sparkle"
              wellIcon
              height={56}
              disabled={!a || !b || !quote.data || short || projenate.isPending}
              onPress={() =>
                projenate.mutate(
                  { parentA: a!, parentB: b!, postToFeed: post },
                  {
                    onSuccess: (child) => {
                      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                      setChildId(child.id);
                    },
                    onError: (e) => Alert.alert("Couldn't start Projenation", errorMessage(e)),
                  },
                )
              }
            />
            <Text style={[type.meta, { textAlign: 'center' }]}>
              Cost rises with each parent's Projenation count.
            </Text>
          </View>
        ) : undefined
      }
    >
      <Enter>
        <GlassCard tone="reward" radius={32} style={{ padding: 22, gap: 12 }}>
          <CardHeader icon="sparkle" tone="reward" title="The sneaker minting ritual" />
          <Text accessibilityRole="header" style={type.pageTitle}>
            Two sneakers and $FTC make a new sneaker
          </Text>
          <View style={{ gap: 10 }}>
            {[
              { icon: 'trend' as const, text: 'The child inherits its parents\u2019 classes and rarity, with a chance to rise higher.' },
              { icon: 'timer' as const, text: 'It spends 108 seconds in Oxygen before it is revealed.' },
              { icon: 'refresh' as const, text: `Each sneaker can Projenate ${MAX_PROJENATIONS} times.` },
            ].map((x) => (
              <View key={x.icon} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                <View style={{ paddingTop: 3 }}>
                  <Icon name={x.icon} size={16} color={TONE.reward.ink} />
                </View>
                <Text style={[type.body, { flex: 1 }]}>{x.text}</Text>
              </View>
            ))}
          </View>
          <View style={{ paddingTop: 12, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
            <DemoChainNote text="Paid in demo tokens. No real money." />
          </View>
        </GlassCard>
      </Enter>

      {sneakers.isLoading ? (
        <SkeletonOut style={{ flexDirection: 'row', gap: GAP }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading your sneakers">
          <Skeleton height={250} radius={24} style={{ flex: 1 }} />
          <Skeleton height={250} radius={24} style={{ flex: 1 }} />
        </SkeletonOut>
      ) : sneakers.isError ? (
        <ErrorState
          error={sneakers.error}
          onRetry={() => void sneakers.refetch()}
          title="Couldn't load your sneakers"
        />
      ) : !enough ? (
        <View style={{ alignItems: 'center', gap: 12, paddingVertical: 28 }}>
          <Well icon="sneaker" size={64} />
          <Text style={[type.pageTitle, { fontSize: 22, lineHeight: 28 }]}>
            You need two sneakers
          </Text>
          <Text style={[type.body, { textAlign: 'center', maxWidth: 300 }]}>
            Buy one on the marketplace to pair with your starter sneaker.
          </Text>
          <NeuButton
            label="Open the marketplace"
            icon="swap"
            wellIcon
            height={54}
            onPress={() => router.push('/vault/market')}
            style={{ alignSelf: 'stretch', marginTop: 6 }}
          />
        </View>
      ) : (
        <>
          <View style={{ gap: 14 }}>
            <SectionLabel
              title="Choose two parents"
              style={{ marginHorizontal: 2 }}
              right={
                <View accessibilityLiveRegion="polite">
                  <Tag icon={picked.length === 2 ? 'check' : undefined} tone={picked.length === 2 ? 'reward' : undefined} label={`${picked.length} of 2 chosen`} />
                </View>
              }
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
              {list.map((s) => {
                const ok = eligible(s);
                return (
                  <View key={s.id} style={{ width: cell, gap: 6 }}>
                    <View style={ok ? null : { opacity: 0.45 }}>
                      <SneakerTile
                        s={s}
                        width={cell}
                        selected={picked.includes(s.id)}
                        onPress={ok ? () => toggle(s.id) : undefined}
                        right={
                          <Text
                            style={[type.meta, { fontSize: 13 }]}
                          >{`${s.projenations}/${MAX_PROJENATIONS}`}</Text>
                        }
                      />
                    </View>
                    {ok ? null : (
                      <Text style={[type.meta, { paddingHorizontal: 4 }]}>{why(s)}</Text>
                    )}
                  </View>
                );
              })}
            </View>
            <Text style={[type.meta, { marginHorizontal: 2 }]}>
              The small count on each tile is how many of its {MAX_PROJENATIONS} Projenations are
              used.
            </Text>
          </View>

          {a && b ? (
            <Enter>
              <Section title="Cost and odds" style={{ gap: 20 }}>
                {quote.data ? (
                  <>
                    <View style={{ flexDirection: 'row', gap: 20 }}>
                      <View
                        style={{ flex: 1, gap: 2 }}
                        accessible
                        accessibilityLabel={`Costs ${formatToken(quote.data.costFtc)} $FTC`}
                      >
                        <Text
                          style={{
                            fontFamily: t.font.family.dot,
                            fontSize: 28,
                            lineHeight: 34,
                            color: INK.title,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {formatToken(quote.data.costFtc)}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <Icon name="sparkleFour" size={14} color={TONE.reward.ink} filled />
                          <Text numberOfLines={1} style={[type.meta, { flexShrink: 1 }]}>
                            $FTC{bal ? ` · you have ${formatToken(bal.FTC)}` : ''}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={{ flex: 1, gap: 2 }}
                        accessible
                        accessibilityLabel={`Costs ${formatToken(quote.data.costProfit)} $ProFit`}
                      >
                        <Text
                          style={{
                            fontFamily: t.font.family.dot,
                            fontSize: 28,
                            lineHeight: 34,
                            color: INK.title,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {formatToken(quote.data.costProfit)}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <Icon name="zap" size={14} color={TONE.reward.ink} filled />
                          <Text numberOfLines={1} style={[type.meta, { flexShrink: 1 }]}>
                            $ProFit{bal ? ` · you have ${formatToken(bal.PROFIT)}` : ''}
                          </Text>
                        </View>
                      </View>
                    </View>
                    {short ? (
                      <Text style={[type.body, { color: t.colors.warning }]}>
                        You do not have enough tokens for this pair yet.
                      </Text>
                    ) : null}
                    <View style={{ gap: 16 }}>
                      <Text style={type.rowTitle}>Chance of each rarity</Text>
                      {quote.data.rarityOdds.map((o) => (
                        <Meter
                          key={o.rarity}
                          label={cap(o.rarity)}
                          amount={`${o.pct}%`}
                          share={o.pct / 100}
                          accessibilityLabel={`${cap(o.rarity)} ${o.pct} percent`}
                        />
                      ))}
                    </View>
                    <View style={{ gap: 6 }}>
                      <Text style={type.rowTitle}>Chance of each class</Text>
                      <Text style={type.body}>
                        {quote.data.classOdds.map((o) => `${cap(o.class)} ${o.pct}%`).join(' · ')}
                      </Text>
                    </View>
                    <ToggleRow label="Share the birth to my feed" value={post} onChange={setPost} />
                  </>
                ) : quote.isError ? (
                  <ErrorState
                    error={quote.error}
                    onRetry={() => void quote.refetch()}
                    title="Couldn't price this pair"
                  />
                ) : (
                  <View style={{ gap: 14 }}>
                    <Skeleton height={56} radius={14} />
                    <Skeleton height={120} radius={14} />
                  </View>
                )}
              </Section>
            </Enter>
          ) : null}
        </>
      )}
    </FrostPage>
  );
}
