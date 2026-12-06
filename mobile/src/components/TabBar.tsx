import { materials } from '@fitcraft/ui-tokens';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { useUnreadCounts } from '@/features/share/queries';
import { useTheme } from '@/theme';

import { LiquidGlass } from './frost/Liquid';
import { ACCENT } from './frost/Matte';
import { Icon, type IconName } from './Icon';
import { Text } from './ui';

const META: Record<string, { label: string; icon: IconName }> = {
  index: { label: 'Home', icon: 'home' },
  challenges: { label: 'Challenges', icon: 'swords' },
  explore: { label: 'Explore', icon: 'compass' },
  clubs: { label: 'Clubs', icon: 'users' },
  share: { label: 'Share', icon: 'chat' },
};

/** The open tab's droplet: icons only, so every tab gets the same width. */
const CAPSULE = 60;

const SIDE = 14;
const HEIGHT = 68;
const PAD = 9;
const SPRING = { damping: 18, stiffness: 190, mass: 0.9 };

/** Animates a horizontal frame (left and width) towards a target with the dock spring. */
function useFrame(left: number, width: number, reduce: boolean) {
  const x = useSharedValue(left);
  const w = useSharedValue(width);
  useEffect(() => {
    x.set(reduce ? withTiming(left, { duration: 150 }) : withSpring(left, SPRING));
    w.set(reduce ? withTiming(width, { duration: 150 }) : withSpring(width, SPRING));
  }, [left, width, reduce, x, w]);
  return useAnimatedStyle(() => ({ left: x.get(), width: w.get() }));
}

/** The open tab: a clear droplet of lighter glass that glides between tabs. */
function Capsule({ left, width, reduce }: { left: number; width: number; reduce: boolean }) {
  const frame = useFrame(left, width, reduce);
  return (
    <Animated.View pointerEvents="none" style={[styles.capsule, frame]}>
      <LinearGradient
        colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0.06)']}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

function Tab({
  meta,
  focused,
  left,
  width,
  reduce,
  a11y,
  badge,
  onPress,
  onLongPress,
}: {
  meta: { label: string; icon: IconName };
  badge: number;
  focused: boolean;
  left: number;
  width: number;
  reduce: boolean;
  a11y: string;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const frame = useFrame(left, width, reduce);
  return (
    <Animated.View style={[styles.tab, frame]}>
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={a11y}
        onPress={onPress}
        onLongPress={onLongPress}
        style={styles.press}
      >
        <View>
          <Icon
            name={meta.icon}
            size={22}
            color={focused ? ACCENT.ink : 'rgba(205,215,230,0.62)'}
            filled={focused}
          />
          {badge > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

/**
 * The Frost dock in liquid glass: a floating clear slab with five icons, no
 * words (Apple's Liquid Glass on iOS 26+). The open section sits in a droplet
 * of lighter glass that glides to the next tab with a soft spring. Screen
 * readers still hear each tab's name. Share shows how many messages are unread.
 */
export function TabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const { width: screen } = useWindowDimensions();
  const dockWidth = Math.min(screen, 520) - SIDE * 2;
  const inner = dockWidth - 2 - PAD * 2;
  const count = state.routes.length;
  const slot = inner / Math.max(1, count);

  // Five equal slots; the droplet sits centred in the open one and glides between them.
  const frames = state.routes.map((_, i) => ({ left: PAD + i * slot, width: slot }));
  const active = { left: PAD + state.index * slot + (slot - CAPSULE) / 2, width: CAPSULE };
  const unread = useUnreadCounts().data;
  const shareBadge = (unread?.total ?? 0) + (unread?.requests ?? 0);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, t.space[3]) }]}
    >
      <LiquidGlass radius={HEIGHT / 2} style={{ width: dockWidth, height: HEIGHT }}>
        <View accessibilityRole="tablist" style={StyleSheet.absoluteFill}>
          <Capsule left={active.left} width={active.width} reduce={reduce} />
          {state.routes.map((route, i) => {
            const meta = META[route.name] ?? { label: route.name, icon: 'info' as IconName };
            const focused = i === state.index;
            const frame = frames[i]!;
            return (
              <Tab
                key={route.key}
                meta={meta}
                focused={focused}
                left={frame.left}
                width={frame.width}
                reduce={reduce}
                badge={route.name === 'share' && !focused ? shareBadge : 0}
                a11y={`${meta.label}, tab, ${i + 1} of ${count}${route.name === 'share' && shareBadge ? `, ${shareBadge} unread` : ''}`}
                onPress={() => {
                  const event = emitter.emit({
                    type: 'tabPress',
                    target: route.key,
                    canPreventDefault: true,
                  });
                  if (!focused) void Haptics.selectionAsync();
                  if (!focused && !event.defaultPrevented) navigateToTab(route.key);
                }}
                onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
              />
            );
          })}
        </View>
      </LiquidGlass>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  capsule: {
    position: 'absolute',
    top: PAD,
    height: HEIGHT - 2 - PAD * 2,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: materials.liquid.selected,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.30)',
    boxShadow:
      'inset 0 1px 0.5px rgba(255,255,255,0.6), inset 0 -2px 6px rgba(255,255,255,0.08), 0 4px 12px rgba(0,0,0,0.30)',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FF5C52',
    borderWidth: 1.5,
    borderColor: '#0B111B',
  },
  badgeText: { fontSize: 11, lineHeight: 13, fontFamily: 'Geist_600SemiBold', color: '#FFFFFF' },
  tab: { position: 'absolute', top: PAD, height: HEIGHT - 2 - PAD * 2 },
  press: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
