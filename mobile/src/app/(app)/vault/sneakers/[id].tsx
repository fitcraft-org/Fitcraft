import { MAX_PROJENATIONS, MAX_SNEAKER_LEVEL, SNEAKER_CLASS_INFO } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, View, useWindowDimensions } from 'react-native';

import { Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, type Tone } from '@/components/frost/Matte';
import type { IconName } from '@/components/Icon';
import { Enter, ErrorState, Sheet, Skeleton, SkeletonOut, Text, TextField } from '@/components/ui';
import { SneakerArt } from '@/components/vault/SneakerArt';
import {
  DemoChainPill,
  DemoNote,
  Meter,
  NavRow,
  OpenList,
  RarityBadge,
  StatBar,
  Tag,
  Well,
  formatToken,
  shortHash,
  sneakerName,
  useVaultType,
} from '@/components/vault/VaultUi';
import { useMeData } from '@/features/me/queries';
import {
  useCancelListing,
  useEquip,
  useLevelUp,
  useListSneaker,
  useRepair,
  useSneaker,
  useUseItem,
  useVault,
} from '@/features/vault/queries';
import { errorMessage } from '@/lib/api';

/** Level-up and repair costs, mirrored from the API's economy rules for display. */
function levelUpCost(level: number) {
  const next = level + 1;
  return { profit: 10 * next, ftc: next % 5 === 0 ? 25 * (next / 5) : 0 };
}
const REPAIR_RARITY = { common: 1, uncommon: 1.5, rare: 2, epic: 3, legendary: 4 } as const;

/** Seconds left until a sneaker hatches; ticks once a second. */
function useCountdown(until: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  return until ? Math.max(0, Math.ceil((new Date(until).getTime() - now) / 1000)) : 0;
}

/** One thing you can do to the sneaker: what it is, what it costs in words, and its action. */
function CareRow({
  icon,
  tone,
  title,
  body,
  children,
}: {
  icon: IconName;
  tone?: Tone;
  title: string;
  body: string;
  children: ReactNode;
}) {
  const type = useVaultType();
  return (
    <View
      style={{
        minHeight: 72,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 12,
      }}
    >
      <Well icon={icon} tone={tone} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={type.rowTitle}>{title}</Text>
        <Text style={type.meta}>{body}</Text>
      </View>
      {children}
    </View>
  );
}

export default function SneakerScreen() {
  const type = useVaultType();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMeData();
  const q = useSneaker(id);
  const vault = useVault();
  const equip = useEquip();
  const levelUp = useLevelUp();
  const repair = useRepair();
  const list = useListSneaker();
  const cancel = useCancelListing();
  const useItem = useUseItem();
  const [selling, setSelling] = useState(false);
  const [price, setPrice] = useState('');
  const left = useCountdown(q.data && !q.data.hatched ? q.data.hatchAt : null);
  const refetch = q.refetch;
  useEffect(() => {
    if (q.data && !q.data.hatched && left === 0) void refetch();
  }, [left, q.data, refetch]);

  if (q.isLoading) {
    return (
      <FrostPage
        scene="market"
        title="Sneaker"
        titleIcon="sneaker"
        fallback="/vault/sneakers"
        contentStyle={{ gap: 34 }}
      >
        <SkeletonOut style={{ gap: 34 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this sneaker">
          <Skeleton height={340} radius={32} />
          <Skeleton height={56} radius={16} />
          <Skeleton height={56} radius={16} />
          <Skeleton height={56} radius={16} />
        </SkeletonOut>
      </FrostPage>
    );
  }
  if (q.isError || !q.data) {
    return (
      <FrostPage scene="market" title="Sneaker" titleIcon="sneaker" fallback="/vault/sneakers">
        <ErrorState
          error={q.error}
          onRetry={() => void q.refetch()}
          title="Couldn't load this sneaker"
        />
      </FrostPage>
    );
  }
  const s = q.data;
  const mine = s.ownerId === me.id;
  const fail = (title: string) => (e: unknown) => Alert.alert(title, errorMessage(e));
  const lvl = levelUpCost(s.level);
  const repairCost = s.rarity
    ? Math.round((100 - s.durability) * 0.2 * REPAIR_RARITY[s.rarity] * 100) / 100
    : 0;
  const kits = vault.data?.items.find((i) => i.kind === 'repair_kit')?.qty ?? 0;
  const canEquip = mine && s.hatched && !s.equipped && !s.listing;

  return (
    <>
      <FrostPage
        scene="market"
        title={`Sneaker #${s.tokenId}`}
        titleIcon="sneaker"
        fallback="/vault/sneakers"
        contentStyle={{ gap: 34 }}
        footer={
          canEquip ? (
            <NeuButton
              label={equip.isPending ? 'Equipping…' : 'Equip for earning'}
              icon="check"
              wellIcon
              height={56}
              disabled={equip.isPending}
              onPress={() =>
                equip.mutate(s.id, {
                  onSuccess: () =>
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                      () => undefined,
                    ),
                  onError: fail("Couldn't equip"),
                })
              }
            />
          ) : undefined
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
              hatched={s.hatched}
              width={Math.min(320, width - 84)}
            />
            <View
              style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}
            >
              <RarityBadge rarity={s.rarity} />
              {s.equipped ? <Tag icon="check" tone="reward" label="Equipped" /> : null}
              {s.soulbound ? <Tag icon="lock" label="Soulbound" /> : null}
              {s.listing ? (
                <Tag icon="trend" label={`Listed · ${formatToken(s.listing.priceFtc)} $FTC`} />
              ) : null}
            </View>
            <Text accessibilityRole="header" style={[type.pageTitle, { textAlign: 'center' }]}>
              {s.hatched ? sneakerName(s) : `Sneaker #${s.tokenId}`}
            </Text>
            <Text
              style={[type.body, { textAlign: 'center' }]}
              accessibilityLiveRegion={s.hatched ? 'none' : 'polite'}
            >
              {s.hatched
                ? `${s.class ? SNEAKER_CLASS_INFO[s.class].blurb : ''} · owned by ${mine ? 'you' : `@${s.owner.handle}`}`
                : `In Oxygen. Revealed in ${left} s`}
            </Text>
          </GlassCard>
        </Enter>

        {s.hatched && s.stats ? (
          <Enter index={1}>
            <Section title={`Level ${s.level}`} style={{ gap: 20 }}>
              <Meter
                label="Durability"
                amount={`${Math.round(s.durability)}%`}
                share={s.durability / 100}
                hint="Wears a little with every workout that earns. Repair brings it back to 100%."
                accessibilityLabel={`Durability ${Math.round(s.durability)}%`}
              />
              <StatBar
                label="Efficiency"
                hint="More $ProFit per minute"
                value={s.stats.efficiency}
              />
              <StatBar label="Luck" hint="Better odds of mystery drops" value={s.stats.luck} />
              <StatBar
                label="Comfort"
                hint="A bonus on the $ProFit you earn"
                value={s.stats.comfort}
              />
              <StatBar
                label="Resilience"
                hint="Slower wear on durability"
                value={s.stats.resilience}
              />
              <Meter
                label="Projenations used"
                amount={`${s.projenations} of ${MAX_PROJENATIONS}`}
                share={s.projenations / MAX_PROJENATIONS}
                hint={`How many new sneakers this one has bred${s.parents ? `. Born from #${s.parents[0]} + #${s.parents[1]}` : ''}`}
                accessibilityLabel={`${s.projenations} of ${MAX_PROJENATIONS} Projenations used`}
              />
            </Section>
          </Enter>
        ) : null}

        {mine && s.hatched ? (
          <Enter index={2}>
            <Section title="Care and upgrades">
              <OpenList>
                {s.level < MAX_SNEAKER_LEVEL ? (
                  <CareRow
                    icon="trend"
                    tone="reward"
                    title={`Level up to ${s.level + 1}`}
                    body={`Costs ${formatToken(lvl.profit)} $ProFit${lvl.ftc ? ` and ${formatToken(lvl.ftc)} $FTC` : ''}`}
                  >
                    <NeuButton
                      label={levelUp.isPending ? 'Levelling…' : 'Level up'}
                      height={44}
                      disabled={levelUp.isPending}
                      onPress={() => levelUp.mutate(s.id, { onError: fail("Couldn't level up") })}
                    />
                  </CareRow>
                ) : null}
                {s.durability < 100 ? (
                  <View>
                    <CareRow
                      icon="repair"
                      tone="move"
                      title="Repair to 100%"
                      body={`Costs ${formatToken(repairCost)} $ProFit${kits > 0 ? `, or one of your ${kits} repair kit${kits === 1 ? '' : 's'}` : ''}`}
                    >
                      <NeuButton
                        label={repair.isPending ? 'Repairing…' : 'Repair'}
                        height={44}
                        disabled={repair.isPending}
                        onPress={() =>
                          repair.mutate(
                            { id: s.id, useKit: false },
                            { onError: fail("Couldn't repair") },
                          )
                        }
                      />
                    </CareRow>
                    {kits > 0 ? (
                      <NeuButton
                        label={
                          useItem.isPending ? 'Using a kit…' : `Use a repair kit (${kits} left)`
                        }
                        icon="repair"
                        height={44}
                        disabled={useItem.isPending}
                        onPress={() =>
                          useItem.mutate(
                            { kind: 'repair_kit', sneakerId: s.id },
                            { onError: fail("Couldn't repair") },
                          )
                        }
                        style={{ marginLeft: 60, marginBottom: 14 }}
                      />
                    ) : null}
                  </View>
                ) : null}
                {s.soulbound ? null : s.listing ? (
                  <CareRow
                    icon="trend"
                    tone="action"
                    title="Listed for sale"
                    body={`${formatToken(s.listing.priceFtc)} $FTC on the marketplace`}
                  >
                    <NeuButton
                      label={cancel.isPending ? 'Cancelling…' : 'Cancel listing'}
                      height={44}
                      disabled={cancel.isPending}
                      onPress={() =>
                        cancel.mutate(s.listing!.id, { onError: fail("Couldn't cancel") })
                      }
                    />
                  </CareRow>
                ) : (
                  <NavRow
                    icon="trend"
                    tone="action"
                    title="Sell on the marketplace"
                    body="Set a price in demo $FTC"
                    onPress={() => setSelling(true)}
                  />
                )}
                <NavRow
                  icon="sparkle"
                  tone="action"
                  title="Projenate with this sneaker"
                  body="Breed a new sneaker from two of yours"
                  onPress={() =>
                    router.push({ pathname: '/vault/projenation', params: { a: s.id } })
                  }
                />
              </OpenList>
              {s.soulbound ? (
                <Text style={type.meta}>
                  Starter sneakers are soulbound: they can be levelled and used for Projenation, but
                  never sold.
                </Text>
              ) : null}
            </Section>
          </Enter>
        ) : null}

        <Enter index={3}>
          <Section title="On-chain history">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <DemoChainPill />
              <Text style={[type.meta, { flex: 1 }]}>Simulated: no real tokens or money.</Text>
            </View>
            {s.history.length ? (
              <OpenList inset={52}>
                {s.history.map((h) => (
                  <View
                    key={h.hash}
                    style={{
                      flexDirection: 'row',
                      gap: 14,
                      alignItems: 'center',
                      paddingVertical: 12,
                    }}
                  >
                    <Well icon="list" size={38} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[type.body, { lineHeight: 20 }]}>{h.summary}</Text>
                      <Text style={type.meta}>
                        Block {h.block} · {shortHash(h.hash)}
                      </Text>
                    </View>
                  </View>
                ))}
              </OpenList>
            ) : (
              <Text style={type.body}>Nothing recorded for this sneaker yet.</Text>
            )}
          </Section>
        </Enter>
      </FrostPage>

      <Sheet visible={selling} onClose={() => setSelling(false)} title="Sell this sneaker">
        <View style={{ gap: 16 }}>
          <TextField
            label="Price in $FTC"
            value={price}
            onChangeText={setPrice}
            keyboardType="decimal-pad"
            placeholder="e.g. 250"
          />
          <Text style={type.meta}>
            A 5% marketplace fee goes to the FitCraft treasury when it sells. The lowest price is 10
            $FTC.
          </Text>
          <DemoNote text="Demo $FTC on the FitCraft Demo Chain. No real money." />
          <NeuButton
            label={list.isPending ? 'Listing…' : 'List for sale'}
            icon="trend"
            wellIcon
            height={54}
            disabled={!(Number(price) >= 10) || list.isPending}
            onPress={() =>
              list.mutate(
                { id: s.id, priceFtc: Number(price) },
                { onSuccess: () => setSelling(false), onError: fail("Couldn't list") },
              )
            }
          />
        </View>
      </Sheet>
    </>
  );
}
