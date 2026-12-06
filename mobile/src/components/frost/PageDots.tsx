import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useDerivedValue, type SharedValue } from 'react-native-reanimated';

import { type Tone } from '@/components/frost/Matte';
import { SOFT } from '@/components/frost/Soft';
import { Icon, type IconName } from '@/components/Icon';

/**
 * The four Home pages, each in its own soft colour so you always know where
 * you are: the Feed in sky (people), Activity in apricot (movement), the
 * Market in sage (rewards) and Awareness in lavender (health info).
 */
export const HOME_PAGES: readonly { key: 'feed' | 'activity' | 'market' | 'news'; label: string; icon: IconName; tone: Tone; vivid: readonly [string, string] }[] = [
  { key: 'feed', label: 'Feed', icon: 'feed', tone: 'social', vivid: ['#8CDCFF', '#2F9FE0'] },
  { key: 'activity', label: 'Activity', icon: 'run', tone: 'move', vivid: ['#FFC9A3', '#FF8F4F'] },
  { key: 'market', label: 'Market', icon: 'diamond', tone: 'reward', vivid: ['#A8EBC0', '#38B26C'] },
  { key: 'news', label: 'Awareness', icon: 'heartbeat', tone: 'calm', vivid: ['#CFC4FF', '#7B62F4'] },
];

/** The height of the top bar's controls (a 44-pt target). */
export const PAGE_BAR_HEIGHT = 44;
/** "#rrggbb" at an alpha. */
function alpha(hex: string, a: number) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * Sizes for the top bar at a screen width. The four page discs sit in the
 * exact centre; Create on the left and notifications on the right are smaller
 * discs of the same size, so the bar is balanced. The page discs get the room
 * left between them, 38 to 46 pt.
 */
export function pageBarMetrics(width: number) {
  const pad = width < 380 ? 14 : 18;
  const side = width < 380 ? 34 : 36;
  const gap = width < 380 ? 12 : 16;
  const clear = 14;
  const half = width / 2 - pad - side - clear;
  const disc = Math.max(38, Math.min(46, Math.floor((half * 2 - gap * 3) / 4)));
  return { pad, side, gap, disc, icon: disc >= 44 ? 20 : 18, sideIcon: 16 };
}

/** How "on" page i is for a pager position: 1 when you're on it, 0 from 0.7 of a page away. */
function useNear(progress: SharedValue<number>, i: number) {
  return useDerivedValue(() => interpolate(Math.abs(progress.get() - i), [0, 0.7], [1, 0], Extrapolation.CLAMP));
}

/**
 * One page: a raised neumorphic disc holding a vivid face in the page's own
 * colour, with a white icon. At rest the disc stands out of the bar and the
 * face is a little smaller and softer; the page you're on presses into the
 * bar, its face grows to full strength and a thin ring of its colour wraps it.
 * Everything follows the pager position, so it changes with your finger.
 */
function Cell({
  i,
  page,
  progress,
  selected,
  onPress,
  disc,
  gap,
  icon,
}: {
  i: number;
  page: (typeof HOME_PAGES)[number];
  progress: SharedValue<number>;
  selected: boolean;
  onPress: () => void;
  disc: number;
  gap: number;
  icon: number;
}) {
  const near = useNear(progress, i);
  const raised = useAnimatedStyle(() => ({ opacity: 1 - near.get() }));
  const sunk = useAnimatedStyle(() => ({ opacity: near.get() }));
  const face = useAnimatedStyle(() => ({ opacity: 0.8 + 0.2 * near.get(), transform: [{ scale: 0.84 + 0.1 * near.get() }] }));
  const round = { width: disc, height: disc, borderRadius: disc / 2 };
  const inner = disc - 4;
  const [from, to] = page.vivid;
  const slop = Math.max(0, (PAGE_BAR_HEIGHT - disc) / 2) + 4;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={`${page.label}, page ${i + 1} of ${HOME_PAGES.length}`}
      accessibilityHint={selected ? 'Scrolls this page to the top' : 'Opens this page. You can also swipe left or right.'}
      onPress={onPress}
      hitSlop={{ top: slop, bottom: slop, left: gap / 2, right: gap / 2 }}
      style={({ pressed }) => [round, { transform: [{ scale: pressed ? 0.93 : 1 }] }]}
    >
      {/* The disc: raised out of the bar at rest, pressed into it when it's your page. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, round, styles.raised, raised]} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, round, styles.well, sunk]} />
      {/* A thin ring of the page's colour round your page. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, round, { borderWidth: 1.5, borderColor: alpha(to, 0.9) }, sunk]} />
      {/* The vivid face. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, face]}>
        <View style={{ width: inner, height: inner, borderRadius: inner / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          <LinearGradient colors={[from, to]} start={{ x: 0.15, y: 0.05 }} end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFill} />
          {/* A soft top-left sheen, as on a lit, rounded surface. */}
          <LinearGradient colors={['rgba(255,255,255,0.38)', 'rgba(255,255,255,0)']} start={{ x: 0.2, y: 0 }} end={{ x: 0.55, y: 0.6 }} style={StyleSheet.absoluteFill} />
          <Icon name={page.icon} size={icon} color="#FFFFFF" />
        </View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * The four Home pages (Feed, Activity, Market, Awareness) as four round
 * discs, each in its own colour. Tap one to go there, or swipe the pages
 * left and right.
 */
export function PageDots({
  progress,
  index,
  onSelect,
  disc = 36,
  gap = 12,
  icon = 18,
}: {
  /** Pager position from 0 to 3. */
  progress: SharedValue<number>;
  index: number;
  onSelect: (i: number) => void;
  /** Sizes from `pageBarMetrics`. */
  disc?: number;
  gap?: number;
  icon?: number;
}) {
  return (
    <View accessibilityRole="tablist" style={[styles.row, { gap, height: PAGE_BAR_HEIGHT }]}>
      {HOME_PAGES.map((p, i) => (
        <Cell key={p.key} i={i} page={p} progress={progress} selected={i === index} onPress={() => onSelect(i)} disc={disc} gap={gap} icon={icon} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  raised: { backgroundColor: SOFT.fill, boxShadow: SOFT.raised },
  well: { backgroundColor: SOFT.wellFill, boxShadow: SOFT.well },
  center: { alignItems: 'center', justifyContent: 'center' },
});
