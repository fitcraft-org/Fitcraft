import {
  ASSET_LABELS,
  SNEAKER_CLASS_INFO,
  SNEAKER_CLASSES,
  TRANSFERABLE_ASSETS,
  type SneakerClass,
  type TransferableAsset,
  type VaultSummary,
  type Web3Asset,
} from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { INK, PressCard, Section } from '@/components/activity/Parts';
import { CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, NeuSegment, TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import {
  AnimatedNumber,
  Enter,
  ErrorState,
  PressableScale,
  Sheet,
  Skeleton,
  SkeletonOut,
  Text,
  TextField,
} from '@/components/ui';
import { SneakerArt } from '@/components/vault/SneakerArt';
import {
  ASSET_ICONS,
  ASSET_MEANING,
  DemoChainPill,
  DemoNote,
  Hairline,
  Meter,
  NavRow,
  OpenList,
  Tag,
  Well,
  cap,
  formatToken,
  sneakerName,
  useVaultType,
} from '@/components/vault/VaultUi';
import { useClaimStarter, useFaucet, useSend, useVault, refreshVault } from '@/features/vault/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** A sneaker that floats gently, like it is on display. */
function Floating({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (!reduce)
      y.set(
        withRepeat(withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }), -1, true),
      );
  }, [reduce, y]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: -8 * y.get() }, { rotate: `${-2 + 2 * y.get()}deg` }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const STEPS: { icon: IconName; tone: Tone; title: string; body: string }[] = [
  {
    icon: 'run',
    tone: 'move',
    title: 'Move, verified',
    body: 'GPS, device and in-app sessions earn. Self-reported entries never do.',
  },
  {
    icon: 'zap',
    tone: 'reward',
    title: 'Earn $ProFit and BurnCredits',
    body: 'Minutes × your sneaker. 1 BurnCredit = 100 verified active kcal, graded by evidence.',
  },
  {
    icon: 'award',
    tone: 'reward',
    title: 'Hold to grow FitPoints',
    body: 'Held $ProFit grows FitPoints, spent on boosters and repairs.',
  },
  {
    icon: 'trophy',
    tone: 'action',
    title: 'Upgrade, breed, race',
    body: 'Level up, Projenate new sneakers, trade, and enter marathons.',
  },
];

/** The four steps of the Vault, as an open list. */
function HowItWorks() {
  const type = useVaultType();
  return (
    <View style={{ gap: 18 }}>
      {STEPS.map((s) => (
        <View key={s.title} style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
          <Well icon={s.icon} tone={s.tone} size={42} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={type.rowTitle}>{s.title}</Text>
            <Text style={type.meta}>{s.body}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** First visit: pick a class and claim the free starter pack. */
function StarterClaim({ cls, onClass }: { cls: SneakerClass; onClass: (c: SneakerClass) => void }) {
  const type = useVaultType();
  const { width } = useWindowDimensions();
  return (
    <>
      <Enter>
        <GlassCard
          tone="reward"
          radius={32}
          level="hero"
          style={{ padding: 22, gap: 14, alignItems: 'center' }}
        >
          <CardHeader icon="sparkleFour" tone="reward" title="Free starter pack" meta="On the FitCraft Demo Chain" style={{ alignSelf: 'stretch' }} />
          <Floating>
            <SneakerArt
              seed={SNEAKER_CLASSES.indexOf(cls) * 7919 + 11}
              cls={cls}
              rarity="common"
              width={Math.min(280, width - 100)}
            />
          </Floating>
          <Text accessibilityRole="header" style={[type.pageTitle, { textAlign: 'center' }]}>
            Your first sneaker earns as you move
          </Text>
          <Text style={[type.body, { textAlign: 'center' }]}>
            A soulbound {SNEAKER_CLASS_INFO[cls].label} sneaker, 1,000 $FTC and 100 $ProFit to
            start. No wallet setup, no seed phrase.
          </Text>
        </GlassCard>
      </Enter>
      <Enter index={1}>
        <Section title="Choose your class">
          <NeuSegment
            accessibilityLabel="Sneaker class"
            options={SNEAKER_CLASSES.map((c) => ({ key: c, label: SNEAKER_CLASS_INFO[c].label }))}
            value={cls}
            onChange={onClass}
          />
          <Text style={type.body}>
            {SNEAKER_CLASS_INFO[cls].blurb}. Other sports still earn, at half rate.
          </Text>
        </Section>
      </Enter>
      <Enter index={2}>
        <Section title="How the Vault works">
          <HowItWorks />
          <DemoNote text="Everything runs on the FitCraft Demo Chain: a simulated ledger for this preview. No real tokens or money." />
        </Section>
      </Enter>
    </>
  );
}

/** The wallet: the $FTC balance as the one big number, the address, and the two wallet actions. */
function WalletHero({ v, onSend }: { v: VaultSummary; onSend: () => void }) {
  const t = useTheme();
  const type = useVaultType();
  const faucet = useFaucet();
  // Read once per mount: the server already says whether the top-up is available.
  const [now] = useState(() => Date.now());
  const waitHours = v.faucetAvailableAt
    ? Math.max(1, Math.ceil((new Date(v.faucetAvailableAt).getTime() - now) / 3600_000))
    : 0;
  return (
    <GlassCard tone="reward" radius={32} level="hero" style={{ padding: 22, gap: 18 }}>
      <CardHeader
        icon="wallet"
        tone="reward"
        title="$FTC balance"
        meta={`Wallet ${v.address.slice(0, 8)}…${v.address.slice(-6)}`}
        metaLabel={`Wallet address ${v.address}`}
        trailing={<DemoChainPill />}
      />
      <View style={{ gap: 6 }}>
        <AnimatedNumber
          value={v.balances.FTC}
          format={(n) => formatToken(n)}
          accessibilityLabel={`${formatToken(v.balances.FTC)} $FTC`}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{
            fontFamily: t.font.family.dot,
            fontSize: 56,
            lineHeight: 64,
            color: INK.title,
            fontVariant: ['tabular-nums'],
          }}
        />
        {v.balances.staked > 0 || v.isCraftian ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            {v.balances.staked > 0 ? (
              <Text style={type.body}>+ {formatToken(v.balances.staked)} staked</Text>
            ) : null}
            {v.isCraftian ? <Tag icon="shield" label="Craftian" /> : null}
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <NeuButton label="Send" icon="send" height={52} onPress={onSend} style={{ flex: 1 }} />
        <NeuButton
          label={
            faucet.isPending
              ? 'Topping up…'
              : waitHours
                ? `Wait ${waitHours} h`
                : 'Top up'
          }
          icon="plus"
          height={52}
          disabled={!!waitHours || faucet.isPending}
          accessibilityHint="Adds free demo tokens to this wallet"
          onPress={() =>
            faucet.mutate(undefined, {
              onSuccess: () =>
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                  () => undefined,
                ),
              onError: (e) => Alert.alert("Couldn't top up", errorMessage(e)),
            })
          }
          style={{ flex: 1 }}
        />
      </View>
    </GlassCard>
  );
}

const OTHER: Web3Asset[] = ['PROFIT', 'BURN', 'FP'];
/** Sage for what you earn and hold, apricot for the energy you burned. */
const OTHER_TONE: Partial<Record<Web3Asset, Tone>> = { PROFIT: 'reward', BURN: 'move', FP: 'reward' };

/** The other three balances: one quiet row, each with what it is for. */
function OtherBalances({ v }: { v: VaultSummary }) {
  const t = useTheme();
  const type = useVaultType();
  return (
    <View style={{ flexDirection: 'row', gap: 14, paddingHorizontal: 2 }}>
      {OTHER.map((a) => (
        <View
          key={a}
          style={{ flex: 1, gap: 3 }}
          accessible
          accessibilityLabel={`${formatToken(v.balances[a])} ${ASSET_LABELS[a]}. ${ASSET_MEANING[a]}`}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              fontFamily: t.font.family.dot,
              fontSize: 24,
              lineHeight: 30,
              color: INK.title,
              fontVariant: ['tabular-nums'],
            }}
          >
            {formatToken(v.balances[a])}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Icon name={ASSET_ICONS[a]} size={14} color={TONE[OTHER_TONE[a] ?? 'reward'].ink} filled />
            <Text numberOfLines={1} style={[type.label, { flexShrink: 1, color: INK.title }]}>
              {ASSET_LABELS[a]}
            </Text>
          </View>
          <Text numberOfLines={2} style={[type.meta, { fontSize: 13 }]}>
            {ASSET_MEANING[a]}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The sneaker you earn with, shown large; or what to do when none is equipped. */
function YourSneaker({ v }: { v: VaultSummary }) {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const s = v.equipped;
  if (!s) {
    return (
      <GlassCard radius={28} style={{ padding: 22, gap: 14, alignItems: 'center' }}>
        <Well icon="sneaker" size={56} />
        <View style={{ gap: 4, alignItems: 'center' }}>
          <Text
            style={{
              fontSize: 18,
              lineHeight: 24,
              fontFamily: t.font.family.semibold,
              color: INK.title,
            }}
          >
            No sneaker equipped
          </Text>
          <Text style={[type.body, { textAlign: 'center' }]}>
            Equip one to earn at its full rate.
          </Text>
        </View>
        <NeuButton
          label="My sneakers"
          icon="sneaker"
          height={52}
          onPress={() => router.push('/vault/sneakers')}
          style={{ alignSelf: 'stretch' }}
        />
      </GlassCard>
    );
  }
  return (
    <PressCard
      onPress={() => router.push(`/vault/sneakers/${s.id}`)}
      label={`Equipped: ${sneakerName(s)}, level ${s.level}, durability ${Math.round(s.durability)} percent. Open`}
      radius={28}
      style={{ padding: 22, gap: 16 }}
    >
      <View style={{ alignItems: 'center' }}>
        <Floating>
          <SneakerArt
            seed={s.seed}
            cls={s.class}
            rarity={s.rarity}
            width={Math.min(300, width - 100)}
          />
        </Floating>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text
            numberOfLines={1}
            style={{
              fontSize: 20,
              lineHeight: 26,
              fontFamily: t.font.family.semibold,
              color: INK.title,
            }}
          >
            {sneakerName(s)}
          </Text>
          <Text numberOfLines={1} style={type.meta}>
            {[
              s.class ? `${SNEAKER_CLASS_INFO[s.class].label} class` : null,
              `Level ${s.level}`,
              s.rarity ? cap(s.rarity) : null,
              s.soulbound ? 'Soulbound' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        <Icon name="chevronRight" size={18} color={INK.faint} />
      </View>
      <Meter
        label="Durability"
        amount={`${Math.round(s.durability)}%`}
        share={s.durability / 100}
        hint="Wears a little with every workout that earns. Repair it from the sneaker page."
        accessibilityLabel={`Durability ${Math.round(s.durability)}%`}
      />
    </PressCard>
  );
}

/** Today's progress toward the two daily limits, each saying what it means. */
function TodayEarnings({ v }: { v: VaultSummary }) {
  const router = useRouter();
  const boost = v.boosts[0];
  return (
    <View style={{ gap: 20 }}>
      {boost ? (
        <Tag icon="zap" label="×1.5 booster active" />
      ) : v.multiplier > 1 ? (
        <Tag icon="shield" label={`×${v.multiplier} stake bonus`} />
      ) : null}
      <Meter
        label="$ProFit earned today"
        icon="zap"
        // Something earned today: the bolt swells and shines once as the Vault opens.
        leading={v.today.profit > 0 ? <AnimatedIcon preset="token" size={15} filled color={TONE.reward.ink} /> : undefined}
        tone="reward"
        amount={`${formatToken(v.today.profit)} of ${v.today.profitCap}`}
        share={v.today.profit / Math.max(1, v.today.profitCap)}
        hint={`Daily energy: the most $ProFit you can earn in a day is ${v.today.profitCap}.`}
        accessibilityLabel={`$ProFit ${formatToken(v.today.profit)} of ${v.today.profitCap}`}
      />
      <Meter
        label="BurnCredits earned today"
        icon="flame"
        tone="move"
        amount={`${formatToken(v.today.burn)} of ${v.today.burnCap}`}
        share={v.today.burn / Math.max(1, v.today.burnCap)}
        hint={`Daily cap: ${v.today.burnCap} a day. 1 BurnCredit is 100 verified active kcal.`}
        accessibilityLabel={`BurnCredits ${v.today.burn} of ${v.today.burnCap}`}
      />
      <NeuButton
        label="Move to earn"
        icon="run"
        wellIcon
        height={56}
        accessibilityHint="Opens recording"
        onPress={() => router.navigate('/record')}
      />
    </View>
  );
}

const ROWS: { icon: IconName; tone: Tone; title: string; body: string; href: Href }[] = [
  {
    icon: 'sneaker',
    tone: 'move',
    title: 'My sneakers',
    body: 'Equip, level up, repair',
    href: '/vault/sneakers',
  },
  {
    // Paid in Vault tokens; not the Market's Fitness Shop, which sells kit.
    icon: 'zap',
    tone: 'reward',
    title: 'Vault shop',
    body: 'Boosters, repair kits and passes',
    href: '/vault/shop',
  },
  {
    icon: 'swap',
    tone: 'action',
    title: 'Trade sneakers',
    body: 'Buy from and sell to other members',
    href: '/vault/market',
  },
  {
    icon: 'clock',
    tone: 'action',
    title: 'History',
    body: 'Everything earned, spent and sent',
    href: '/vault/history',
  },
  {
    icon: 'shield',
    tone: 'action',
    title: 'Craftians',
    body: 'Stake, perks, governance',
    href: '/vault/craftians',
  },
  {
    icon: 'sparkle',
    tone: 'action',
    title: 'Projenation',
    body: 'Breed a new sneaker',
    href: '/vault/projenation',
  },
];

function SendSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const send = useSend();
  const [asset, setAsset] = useState<TransferableAsset>('FTC');
  const [amount, setAmount] = useState('');
  const [handle, setHandle] = useState('');
  const n = Number(amount);
  return (
    <Sheet visible={visible} onClose={onClose} title="Send tokens">
      <View style={{ gap: 16 }}>
        <NeuSegment
          accessibilityLabel="Token to send"
          options={TRANSFERABLE_ASSETS.map((a) => ({ key: a, label: ASSET_LABELS[a] }))}
          value={asset}
          onChange={setAsset}
        />
        <TextField
          label="Amount"
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          placeholder="0"
        />
        <TextField
          label="To (@handle)"
          value={handle}
          onChangeText={setHandle}
          autoCapitalize="none"
          placeholder="@priya"
        />
        <DemoNote text="Demo tokens only. Nothing of real value is sent." />
        <NeuButton
          label={send.isPending ? 'Sending…' : 'Send'}
          icon="send"
          wellIcon
          height={54}
          disabled={!(n > 0) || handle.trim().length < 2 || send.isPending}
          onPress={() =>
            send.mutate(
              { asset, amount: n, handle: handle.trim() },
              {
                onSuccess: () => {
                  setAmount('');
                  setHandle('');
                  onClose();
                },
                onError: (e) => Alert.alert("Couldn't send", errorMessage(e)),
              },
            )
          }
        />
      </View>
    </Sheet>
  );
}

function Loading() {
  return (
    <SkeletonOut style={{ gap: 34 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading your Vault">
      <Skeleton height={300} radius={32} />
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <Skeleton height={70} radius={16} style={{ flex: 1 }} />
        <Skeleton height={70} radius={16} style={{ flex: 1 }} />
        <Skeleton height={70} radius={16} style={{ flex: 1 }} />
      </View>
      <Skeleton height={260} radius={28} />
    </SkeletonOut>
  );
}

/** The Vault: the member's wallet on the FitCraft Demo Chain (simulated; no real tokens or money). */
export default function VaultTab() {
  const router = useRouter();
  const type = useVaultType();
  const vault = useVault();
  const claim = useClaimStarter();
  const [sending, setSending] = useState(false);
  const [cls, setCls] = useState<SneakerClass>('runner');
  const [how, setHow] = useState(false);
  const v = vault.data;
  const claiming = !!v && !v.starterClaimed;

  return (
    <>
      <FrostPage
        scene="market"
        title="Vault"
        // The Vault opens from your profile's Wallet card, so a fresh back lands there.
        fallback="/you"
        onRefresh={refreshVault}
        titleIcon="wallet"
        contentStyle={{ gap: 34 }}
        footer={
          claiming ? (
            <NeuButton
              label={claim.isPending ? 'Claiming…' : 'Claim starter pack'}
              icon="sparkleFour"
              wellIcon
              height={56}
              disabled={claim.isPending}
              onPress={() =>
                claim.mutate(cls, {
                  onSuccess: () =>
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                      () => undefined,
                    ),
                  onError: (e) => Alert.alert("Couldn't claim", errorMessage(e)),
                })
              }
            />
          ) : undefined
        }
      >
        {vault.isLoading ? (
          <Loading />
        ) : vault.isError || !v ? (
          <ErrorState
            error={vault.error}
            onRetry={() => void vault.refetch()}
            title="Couldn't open the Vault"
          />
        ) : claiming ? (
          <StarterClaim cls={cls} onClass={setCls} />
        ) : (
          <>
            <Enter>
              <View style={{ gap: 24 }}>
                <WalletHero v={v} onSend={() => setSending(true)} />
                <OtherBalances v={v} />
              </View>
            </Enter>
            <Enter index={1}>
              <Section
                title="Your sneaker"
                action={v.sneakerCount > 1 ? `All ${v.sneakerCount}` : undefined}
                onAction={() => router.push('/vault/sneakers')}
              >
                <YourSneaker v={v} />
              </Section>
            </Enter>
            <Enter index={2}>
              <Section title="Today's earnings">
                <TodayEarnings v={v} />
              </Section>
            </Enter>
            <Enter index={3}>
              <Section title="More in your Vault">
                <View>
                  <OpenList>
                    {ROWS.map((r) => (
                      <NavRow
                        key={r.title}
                        icon={r.icon}
                        tone={r.tone}
                        title={r.title}
                        body={r.body}
                        value={
                          r.title === 'My sneakers' && v.sneakerCount
                            ? String(v.sneakerCount)
                            : undefined
                        }
                        onPress={() => router.push(r.href)}
                      />
                    ))}
                  </OpenList>
                  <Hairline inset={60} />
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel="How the Vault works"
                    accessibilityState={{ expanded: how }}
                    onPress={() => setHow((h) => !h)}
                    haptic="selection"
                    style={{
                      minHeight: 72,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 14,
                      paddingVertical: 12,
                    }}
                  >
                    <Well icon="info" />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={type.rowTitle}>How the Vault works</Text>
                      <Text style={type.meta}>Move, earn, grow, upgrade</Text>
                    </View>
                    <Icon name={how ? 'minus' : 'plus'} size={16} color={INK.faint} />
                  </PressableScale>
                  {how ? (
                    <View style={{ paddingTop: 8, paddingBottom: 12 }}>
                      <HowItWorks />
                    </View>
                  ) : null}
                </View>
                <DemoNote text="Everything runs on the FitCraft Demo Chain: a simulated ledger for this preview. No real tokens or money." />
              </Section>
            </Enter>
          </>
        )}
      </FrostPage>
      <SendSheet visible={sending} onClose={() => setSending(false)} />
    </>
  );
}
