import {
  ASSET_LABELS,
  SNEAKER_CLASS_INFO,
  type Sneaker,
  type SneakerRarity,
  type Web3Asset,
} from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { INK, ProgressLine } from '@/components/activity/Parts';
import { ACCENT, GlassCard, TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme';

import { SneakerArt } from './SneakerArt';

/** Each coin is told apart by its glyph and name. */
export const ASSET_ICONS: Record<Web3Asset, IconName> = {
  FTC: 'sparkleFour',
  PROFIT: 'zap',
  BURN: 'flame',
  FP: 'award',
};

/** What each balance is for, in one short line. */
export const ASSET_MEANING: Record<Web3Asset, string> = {
  FTC: 'For sneakers, passes and staking',
  PROFIT: 'Earned by moving',
  BURN: '100 verified kcal each',
  FP: 'For boosters and repairs',
};

/** The hairline between rows of an open list. */
export const HAIRLINE = 'rgba(255,255,255,0.06)';

export function formatToken(n: number, digits = 2): string {
  const abs = Math.abs(n);
  if (abs >= 100_000) return `${(n / 1000).toFixed(0)}k`;
  if (abs >= 10_000) return `${(n / 1000).toFixed(1)}k`;
  return n.toLocaleString('en-IN', { maximumFractionDigits: abs >= 100 ? 0 : digits });
}

export function cap(w: string): string {
  return w.charAt(0).toUpperCase() + w.slice(1);
}

export function sneakerName(s: Pick<Sneaker, 'class' | 'rarity' | 'tokenId'>): string {
  return s.class && s.rarity
    ? `${cap(s.rarity)} ${SNEAKER_CLASS_INFO[s.class].label} #${s.tokenId}`
    : `Sneaker #${s.tokenId}`;
}

export function shortHash(h: string): string {
  return `${h.slice(0, 8)}…${h.slice(-6)}`;
}

/** The text styles of the Vault: Geist for words, Sora for numbers, nothing below 13. */
export function useVaultType() {
  const t = useTheme();
  const f = t.font.family;
  return {
    pageTitle: {
      fontSize: 26,
      lineHeight: 32,
      letterSpacing: -0.4,
      fontFamily: f.semibold,
      color: INK.title,
    },
    rowTitle: { fontSize: 16, lineHeight: 21, fontFamily: f.medium, color: INK.title },
    body: { fontSize: 15, lineHeight: 22, fontFamily: f.regular, color: INK.body },
    meta: { fontSize: 13.5, lineHeight: 18, fontFamily: f.regular, color: INK.meta },
    label: { fontSize: 14, lineHeight: 19, fontFamily: f.medium, color: INK.body },
    number: {
      fontSize: 17,
      lineHeight: 22,
      fontFamily: f.metric,
      color: INK.title,
      fontVariant: ['tabular-nums'],
    },
    link: { fontSize: 14, lineHeight: 19, fontFamily: f.medium, color: ACCENT.ink },
  } satisfies Record<string, TextStyle>;
}

/** A round icon well: the one place a row carries colour. Without a tone it stays neutral. */
export function Well({ icon, tone, size = 46 }: { icon: IconName; tone?: Tone; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: tone ? TONE[tone].soft : 'rgba(255,255,255,0.06)',
      }}
    >
      <Icon name={icon} size={Math.round(size * 0.44)} color={tone ? TONE[tone].ink : INK.muted} />
    </View>
  );
}

/** A hairline between rows; `inset` lines it up with the text after an icon well. */
export function Hairline({ inset = 0 }: { inset?: number }) {
  return <View style={{ height: 1, backgroundColor: HAIRLINE, marginLeft: inset }} />;
}

/** A token amount with its coin glyph, e.g. "12.4 $ProFit". The number is white; a spend reads from its minus sign. */
export function TokenAmount({
  asset,
  amount,
  size = 'md',
  signed,
  label = true,
}: {
  asset: Web3Asset;
  amount: number;
  size?: 'sm' | 'md' | 'lg';
  signed?: boolean;
  label?: boolean;
}) {
  const t = useTheme();
  const icon = size === 'lg' ? 18 : size === 'md' ? 15 : 13;
  const font = size === 'lg' ? 22 : size === 'md' ? 17 : 15;
  const text = `${signed && amount > 0 ? '+' : ''}${formatToken(amount)}`;
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
      accessible
      accessibilityLabel={`${text} ${ASSET_LABELS[asset]}`}
    >
      <Icon name={ASSET_ICONS[asset]} size={icon} color={TONE.reward.ink} filled />
      <Text
        style={{
          fontSize: font,
          lineHeight: Math.round(font * 1.3),
          fontFamily: t.font.family.metric,
          color: INK.title,
          fontVariant: ['tabular-nums'],
        }}
      >
        {text}
      </Text>
      {label ? (
        <Text
          style={{
            fontSize: 13.5,
            lineHeight: 18,
            fontFamily: t.font.family.regular,
            color: INK.meta,
          }}
        >
          {ASSET_LABELS[asset]}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * A small tag: "Equipped", "Soulbound", "Demo Chain". Words first; the icon only supports them.
 * Neutral unless it carries a state: pass a `tone` (sage for done or owned) and the fill and icon take it, the words stay neutral.
 */
export function Tag({
  icon,
  label,
  tone,
  accessibilityLabel,
}: {
  icon?: IconName;
  label: string;
  tone?: Tone;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const c = tone ? TONE[tone] : null;
  return (
    <View style={[styles.tag, c ? { backgroundColor: c.soft, borderColor: c.wash } : null]} accessible accessibilityLabel={accessibilityLabel ?? label}>
      {icon ? <Icon name={icon} size={13} color={c ? c.ink : INK.muted} /> : null}
      <Text
        numberOfLines={1}
        style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: c ? INK.title : INK.body }}
      >
        {label}
      </Text>
    </View>
  );
}

/** Rarity in words on the same neutral tag as everything else; the colour of a rarity lives only in the sneaker art. */
export function RarityBadge({ rarity }: { rarity: SneakerRarity | null }) {
  return <Tag label={rarity ? cap(rarity) : 'Hatching'} />;
}

/** The "FitCraft Demo Chain" tag shown wherever chain data appears. */
export function DemoChainPill() {
  return <Tag icon="info" label="Demo Chain" accessibilityLabel="FitCraft Demo Chain, simulated" />;
}

/** The Demo Chain tag with one short sentence beside it: the trust row at the foot of a card or the top of a list. */
export function DemoChainNote({ text, style }: { text: string; style?: StyleProp<ViewStyle> }) {
  const type = useVaultType();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, style]}>
      <DemoChainPill />
      <Text style={[type.meta, { flex: 1 }]}>{text}</Text>
    </View>
  );
}

/** The trust line of the Vault: this is a preview ledger, with no real tokens or money. */
export function DemoNote({
  text = 'FitCraft Demo Chain: a simulated ledger for this preview. Demo tokens only, no real money.',
  style,
}: {
  text?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const type = useVaultType();
  return (
    <View style={[{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }, style]}>
      <View style={{ paddingTop: 2 }}>
        <Icon name="info" size={14} color={INK.meta} />
      </View>
      <Text style={[type.meta, { flex: 1 }]}>{text}</Text>
    </View>
  );
}

/** A labelled progress line that says what it measures: label and amount above, the line, then one line of meaning. */
export function Meter({
  label,
  amount,
  share,
  hint,
  tone,
  icon,
  leading,
  accessibilityLabel,
}: {
  label: string;
  amount: string;
  share: number;
  hint?: string;
  /** In place of `icon`: e.g. an AnimatedIcon that moves once when something was just earned. */
  leading?: ReactNode;
  /** The colour of the line (and of `icon`): the tone of what it measures. Blue without one. */
  tone?: Tone;
  /** A small glyph before the label, in `tone`. */
  icon?: IconName;
  accessibilityLabel?: string;
}) {
  const type = useVaultType();
  return (
    <View
      style={{ gap: 8 }}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel ?? `${label} ${amount}`}
      accessibilityHint={hint}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <View style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {leading ?? (icon ? <Icon name={icon} size={15} color={tone ? TONE[tone].ink : INK.muted} filled /> : null)}
          <Text numberOfLines={1} style={[type.label, { flexShrink: 1 }]}>
            {label}
          </Text>
        </View>
        <Text style={[type.number, { fontSize: 15, lineHeight: 20 }]}>{amount}</Text>
      </View>
      <ProgressLine share={Number.isFinite(share) ? share : 0} height={6} tone={tone} />
      {hint ? <Text style={type.meta}>{hint}</Text> : null}
    </View>
  );
}

/** A sneaker stat as a labelled bar with what the stat does (`color` stays so older callers compile). */
export function StatBar({
  label,
  hint,
  value,
  max = 55,
}: {
  label: string;
  hint?: string;
  value: number;
  max?: number;
  color?: string;
}) {
  return (
    <Meter
      label={label}
      amount={value.toFixed(1)}
      share={value / max}
      hint={hint}
      accessibilityLabel={`${label} ${value.toFixed(1)}`}
    />
  );
}

/** One row of an open list that goes somewhere: icon well, title, one line of what it is, chevron. */
export function NavRow({
  icon,
  tone,
  title,
  body,
  value,
  onPress,
}: {
  icon: IconName;
  tone?: Tone;
  title: string;
  body?: string;
  value?: string;
  onPress: () => void;
}) {
  const type = useVaultType();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={[title, body, value].filter(Boolean).join('. ')}
      onPress={onPress}
      scaleTo={0.985}
      haptic="light"
      style={styles.navRow}
    >
      <Well icon={icon} tone={tone} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={type.rowTitle}>
          {title}
        </Text>
        {body ? (
          <Text numberOfLines={1} style={type.meta}>
            {body}
          </Text>
        ) : null}
      </View>
      {value ? <Text style={type.meta}>{value}</Text> : null}
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/** Rows of an open list with hairlines between them, lined up after the icon well. */
export function OpenList({ children, inset = 60 }: { children: ReactNode[]; inset?: number }) {
  const rows = children.filter(Boolean);
  return (
    <View>
      {rows.map((row, i) => (
        <View key={i}>
          {i ? <Hairline inset={inset} /> : null}
          {row}
        </View>
      ))}
    </View>
  );
}

/** A sneaker as a large tappable tile: art, name, level and durability in words. A chosen tile takes the accent edge and says "Chosen". */
export function SneakerTile({
  s,
  onPress,
  selected,
  right,
  style,
  width = 150,
}: {
  s: Sneaker;
  onPress?: () => void;
  selected?: boolean;
  right?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** The tile's outer width, so the art fills it. */ width?: number;
}) {
  const t = useTheme();
  const router = useRouter();
  const type = useVaultType();
  const status = selected
    ? 'Chosen'
    : s.equipped
      ? 'Equipped'
      : s.listing
        ? `Listed · ${formatToken(s.listing.priceFtc)} $FTC`
        : s.soulbound
          ? 'Soulbound'
          : null;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${sneakerName(s)}, level ${s.level}, durability ${Math.round(s.durability)} percent${s.equipped ? ', equipped' : ''}${s.soulbound ? ', soulbound' : ''}${s.listing ? ', listed for sale' : ''}`}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress ?? (() => router.push(`/vault/sneakers/${s.id}`))}
      scaleTo={0.98}
      haptic="light"
      style={style}
    >
      <GlassCard
        radius={24}
        blur={false}
        style={[
          { padding: 12, gap: 10 },
          selected ? { borderColor: ACCENT.ink, borderWidth: 2, padding: 11 } : null,
        ]}
      >
        <View style={{ alignItems: 'center' }}>
          <SneakerArt
            seed={s.seed}
            cls={s.class}
            rarity={s.rarity}
            hatched={s.hatched}
            width={Math.max(110, width - 26)}
          />
        </View>
        <View style={{ gap: 4 }}>
          <Text
            numberOfLines={1}
            style={{
              fontSize: 15,
              lineHeight: 20,
              fontFamily: t.font.family.semibold,
              color: INK.title,
            }}
          >
            {s.hatched && s.class
              ? `${SNEAKER_CLASS_INFO[s.class].label} #${s.tokenId}`
              : `Sneaker #${s.tokenId}`}
          </Text>
          <Text numberOfLines={1} style={type.meta}>
            {s.hatched
              ? `${s.rarity ? cap(s.rarity) : 'Sneaker'} · Level ${s.level}`
              : 'Still hatching'}
          </Text>
        </View>
        <View style={{ gap: 6 }}>
          <ProgressLine share={s.durability / 100} height={4} />
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Text numberOfLines={1} style={[type.meta, { fontSize: 13, flexShrink: 1 }]}>
              {Math.round(s.durability)}% durability
            </Text>
            {right}
          </View>
        </View>
        <View style={{ minHeight: 24, flexDirection: 'row' }}>
          {status ? (
            <Tag
              icon={selected || s.equipped ? 'check' : s.listing ? 'trend' : 'lock'}
              tone={selected ? 'action' : s.equipped ? 'reward' : undefined}
              label={status}
            />
          ) : null}
        </View>
      </GlassCard>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 24,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    alignSelf: 'flex-start',
    flexShrink: 1,
  },
  navRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
  },
});
