import { SNEAKER_CLASS_INFO, SNEAKER_STAT_INFO, SNEAKER_STAT_MAX, type SneakerModel, type SneakerStats } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { springs } from '@fitcraft/ui-tokens';

import { INK, Pill } from '@/components/activity/Parts';
import { ACCENT, TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { PressableScale, Skeleton, Text } from '@/components/ui';
import { SneakerArt } from '@/components/vault/SneakerArt';
import { cap, formatToken } from '@/components/vault/VaultUi';
import { useTheme } from '@/theme';

/** The hairline between rows of an open list. */
export const HAIRLINE = 'rgba(255,255,255,0.06)';

/** The graphite behind a photo while it loads, or when there is none. */
export const TILE = '#16171B';

/**
 * Underline tabs: plain words in a row, the chosen one white with a thin
 * accent line that slides under it (a soft tick on change). The row runs to
 * the edges of the page and scrolls when the words don't fit.
 */
export function UnderlineTabs<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const [layouts, setLayouts] = useState<Partial<Record<T, { x: number; w: number }>>>({});
  const x = useSharedValue(0);
  const w = useSharedValue(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const at = layouts[value];

  useEffect(() => {
    if (!at) return;
    x.set(reduce ? at.x : withSpring(at.x, springs.snappy));
    w.set(reduce ? at.w : withSpring(at.w, springs.snappy));
    scroll.current?.scrollTo({ x: Math.max(0, at.x - 40), animated: !reduce });
  }, [at, reduce, x, w]);

  const line = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }], width: w.get() }));
  const onLayout = (k: T) => (e: LayoutChangeEvent) => {
    const { x: lx, width } = e.nativeEvent.layout;
    setLayouts((l) => (l[k]?.x === lx && l[k]?.w === width ? l : { ...l, [k]: { x: lx, w: width } }));
  };

  return (
    <View style={{ borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)', marginHorizontal: -20 }}>
      <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 22 }}>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 28 }}>
          {options.map((o) => {
            const on = o.key === value;
            return (
              <Pressable
                key={o.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onLayout={onLayout(o.key)}
                hitSlop={{ left: 12, right: 12 }}
                onPress={() => {
                  if (on) return;
                  void Haptics.selectionAsync().catch(() => undefined);
                  onChange(o.key);
                }}
                style={{ height: 48, justifyContent: 'center' }}
              >
                <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? INK.title : INK.meta }}>{o.label}</Text>
              </Pressable>
            );
          })}
          {at ? <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, bottom: 0, height: 2, borderRadius: 1, backgroundColor: ACCENT.ink }, line]} /> : null}
        </View>
      </ScrollView>
    </View>
  );
}

/** A round icon well in one tone: the only colour a quiet row carries. */
export function Well({ icon, tone = 'action', size = 44 }: { icon: IconName; tone?: Tone; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE[tone].soft }}>
      <Icon name={icon} size={Math.round(size * 0.44)} color={TONE[tone].ink} />
    </View>
  );
}

/** "120 $FTC" with the number in white and the mark quiet. */
export function Price({ value, unit = '$FTC', size = 17 }: { value: number; unit?: string; size?: number }) {
  const t = useTheme();
  return (
    <Text numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
      <Text style={{ fontSize: size, lineHeight: Math.round(size * 1.25), fontFamily: t.font.family.metric, color: INK.title }}>{formatToken(value)}</Text>
      <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.regular, color: INK.meta }}> {unit}</Text>
    </Text>
  );
}

/**
 * The demo notice: a small shield and plain words, in view wherever something
 * can be bought. Nothing here is charged, sold for real money or shipped.
 */
export function DemoNote({ text, center, style }: { text: string; center?: boolean; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={text} style={[{ flexDirection: 'row', gap: 8, marginHorizontal: 2, justifyContent: center ? 'center' : 'flex-start' }, style]}>
      <View style={{ marginTop: 1 }}>
        <Icon name="shield" size={15} color={INK.muted} />
      </View>
      <Text style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.muted }}>{text}</Text>
    </View>
  );
}

/** A filter chip: class on the collection page, category in the shop. The chosen one takes the accent and a tick. */
export function Chip({ label, on, onPress, hint }: { label: string; on: boolean; onPress: () => void; hint?: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      accessibilityHint={hint}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress();
      }}
      style={[styles.chip, on ? { backgroundColor: ACCENT.soft, borderColor: ACCENT.ink } : null]}
    >
      {on ? <Icon name="check" size={14} color={ACCENT.ink} /> : null}
      <Text style={{ fontSize: 14.5, lineHeight: 19, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? INK.title : INK.body }}>{label}</Text>
    </Pressable>
  );
}

/** Chips in one scrolling row that runs to the edges of the page. */
export function ChipRow({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={label} style={{ marginHorizontal: -20, flexGrow: 0 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}>
      {children}
    </ScrollView>
  );
}

/** A stable art seed for a model, so a model without a photo still has its own generated sneaker. */
export function modelSeed(slug: string) {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) h = Math.imul(h ^ slug.charCodeAt(i), 16777619);
  return Math.abs(h) % 100000;
}

/** The model's photo, or its generated sneaker when there is no photo yet. */
export function ModelImage({ m, width }: { m: Pick<SneakerModel, 'imageUrl' | 'slug' | 'class' | 'rarity'>; width: number }) {
  if (m.imageUrl) return <Image source={{ uri: m.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />;
  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      <SneakerArt seed={modelSeed(m.slug)} cls={m.class} rarity={m.rarity} width={width} background={false} />
    </View>
  );
}

/**
 * One item on the shelf: a large picture, then its name, a quiet line and the
 * price straight on the page. No box round the words; the picture is the card.
 */
export function ShelfCard({ label, onPress, image, badge, title, line, price, dimmed }: { label: string; onPress: () => void; image: ReactNode; badge?: ReactNode; title: string; line: string; price: ReactNode; dimmed?: boolean }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} onPress={onPress} haptic="light" scaleTo={0.97} style={{ gap: 12 }}>
      <View style={styles.shelf}>
        <View style={[StyleSheet.absoluteFill, dimmed ? { opacity: 0.45 } : null]}>{image}</View>
        {badge ? <View style={{ position: 'absolute', left: 10, top: 10 }}>{badge}</View> : null}
      </View>
      <View style={{ gap: 3, paddingHorizontal: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>
          {title}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.meta }}>
          {line}
        </Text>
        <View style={{ marginTop: 5 }}>{price}</View>
      </View>
    </PressableScale>
  );
}

/** A FitCraft sneaker model in the two-column grid: big picture, name, class and rarity in words, and the price. */
export function ModelCard({ m, onPress }: { m: SneakerModel; onPress: () => void }) {
  return (
    <ShelfCard
      label={`${m.name}, ${SNEAKER_CLASS_INFO[m.class].label}, ${cap(m.rarity)}, ${m.priceFtc} FTC${m.soldOut ? ', sold out' : ''}${m.owned ? `, you own ${m.owned}` : ''}`}
      onPress={onPress}
      image={<ModelImage m={m} width={150} />}
      dimmed={m.soldOut}
      badge={m.soldOut ? <Pill onPhoto label="Sold out" /> : m.owned ? <Pill onPhoto label="Owned" icon="check" /> : null}
      title={m.name}
      line={`${SNEAKER_CLASS_INFO[m.class].label} · ${cap(m.rarity)}`}
      price={<Price value={m.priceFtc} size={18} />}
    />
  );
}

/** Two by two, with room between the rows. */
export function Grid<T extends { id: string }>({ items, render }: { items: T[]; render: (x: T) => React.ReactNode }) {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return (
    <View style={{ gap: 26 }}>
      {rows.map((r) => (
        <View key={r[0]!.id} style={{ flexDirection: 'row', gap: 14 }}>
          {r.map((x) => (
            <View key={x.id} style={{ flex: 1 }}>
              {render(x)}
            </View>
          ))}
          {r.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ))}
    </View>
  );
}

/** The grid while it loads: picture tiles with two lines under each. */
export function GridSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <View style={{ gap: 26 }}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 14 }}>
          {[0, 1].map((k) => (
            <View key={k} style={{ flex: 1, gap: 12 }}>
              <Skeleton height={190} radius={24} />
              <Skeleton height={14} width="80%" />
              <Skeleton height={12} width="50%" />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** An open list while it loads: a round mark and two lines per row. */
export function RowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <View style={{ gap: 22, paddingVertical: 10 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Skeleton width={46} height={46} radius={23} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton height={14} width="60%" />
            <Skeleton height={12} width="40%" />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * The pictures of one item, large and swipeable, one at a time. A small
 * "2 of 3" says where you are (in words, not dots).
 */
export function Gallery({ slides, height, label }: { slides: { key: string; render: (width: number) => ReactNode }[]; height: number; label: string }) {
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const next = Math.max(0, Math.min(slides.length - 1, Math.round(e.nativeEvent.contentOffset.x / width)));
    setAt((n) => (n === next ? n : next));
  };
  return (
    <View
      accessible
      accessibilityLabel={slides.length > 1 ? `${label}. Picture ${at + 1} of ${slides.length}, swipe for more` : label}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      style={{ height, borderRadius: 30, overflow: 'hidden', backgroundColor: TILE, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}
    >
      {width ? (
        <ScrollView horizontal pagingEnabled scrollEnabled={slides.length > 1} showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={32}>
          {slides.map((s) => (
            <View key={s.key} style={{ width, height }}>
              {s.render(width)}
            </View>
          ))}
        </ScrollView>
      ) : null}
      {slides.length > 1 ? (
        <View pointerEvents="none" style={{ position: 'absolute', right: 12, bottom: 12 }}>
          <Pill onPhoto label={`${at + 1} of ${slides.length}`} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * One specification: its name, the share as a number, a bar that fills as it
 * appears, and one line saying what the stat does. The ⓘ gives the full note.
 */
export function StatBar({ stat, value, max = SNEAKER_STAT_MAX }: { stat: keyof SneakerStats | 'durability'; value: number; max?: number }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const share = Math.max(0, Math.min(1, value / max));
  const pct = Math.round(share * 100);
  const fill = useSharedValue(reduce ? share : 0);
  useEffect(() => {
    fill.set(reduce ? share : withTiming(share, { duration: 800, easing: Easing.out(Easing.cubic) }));
  }, [share, reduce, fill]);
  const bar = useAnimatedStyle(() => ({ width: `${fill.get() * 100}%` }));
  const info = SNEAKER_STAT_INFO[stat];
  const first = info.body.split('. ')[0] ?? info.body;
  const does = first.endsWith('.') ? first : `${first}.`;
  return (
    <View style={{ gap: 9, paddingVertical: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ flex: 1, fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>{info.label}</Text>
        <Text accessibilityLabel={`${pct} percent`} style={{ fontSize: 17, lineHeight: 21, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>
          {pct}%
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`What ${info.label.toLowerCase()} means`} hitSlop={14} onPress={() => Alert.alert(info.label, info.body)}>
          <Icon name="info" size={16} color={INK.faint} />
        </Pressable>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
        <Animated.View style={[{ height: 6, borderRadius: 3, backgroundColor: ACCENT.ink }, bar]} />
      </View>
      <Text style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.meta }}>{does}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { height: 40, paddingHorizontal: 16, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.03)' },
  shelf: { aspectRatio: 0.84, borderRadius: 24, overflow: 'hidden', backgroundColor: TILE, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
});
