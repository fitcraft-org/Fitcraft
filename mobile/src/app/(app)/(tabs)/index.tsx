import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation, useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Extrapolation, interpolate, runOnJS, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canvasFade, HomeCanvas, type Scene } from '@/components/frost/Canvas';
import { HOME_PAGES, PAGE_BAR_HEIGHT, PageDots, pageBarMetrics } from '@/components/frost/PageDots';
import { SoftRaised } from '@/components/frost/Soft';
import { ActivityPage } from '@/components/home/ActivityPage';
import { AwarenessPage } from '@/components/home/AwarenessPage';
import { FeedPage } from '@/components/home/FeedPage';
import { MarketPage } from '@/components/home/MarketPage';
import { Icon } from '@/components/Icon';
import { ActionMenu } from '@/components/ui';
import { useOnboardingFlow } from '@/features/onboarding/flowStore';
import { flattenPages, useNotifications } from '@/features/social/queries';

const PAGES = [memo(FeedPage), memo(ActivityPage), memo(MarketPage), memo(AwarenessPage)] as const;
/** One canvas, a small change per page: Carbon for the Feed, Graphite with a faint light for the rest. */
const SCENES: readonly Scene[] = ['feed', 'activity', 'market', 'news'];
const HEADER = PAGE_BAR_HEIGHT;

/** A small round raised button at the side of the top bar (Create, notifications). */
function SideButton({ size, label, onPress, children }: { size: number; label: string; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={{ top: (HEADER - size) / 2 + 2, bottom: (HEADER - size) / 2 + 2 }}
      style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.93 : 1 }] })}
    >
      <SoftRaised radius={size / 2} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        {children}
      </SoftRaised>
    </Pressable>
  );
}

/**
 * Home: four pages you swipe between (Feed, Activity, Market, Awareness). Their
 * four vivid discs sit in the centre of the top bar, with Create on the left
 * and notifications on the right. Your photo sits centred under the discs at
 * the top of the Feed. Search lives in Explore, with the stories.
 */
export default function HomeScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const bar = pageBarMetrics(width);
  const notifications = useNotifications();
  const unread = flattenPages(notifications.data).filter((n) => !n.read).length;
  const consumeNext = useOnboardingFlow((s) => s.consumeNext);

  const pager = useAnimatedRef<Animated.ScrollView>();
  const progress = useSharedValue(0);
  const settled = useSharedValue(0);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  // Pages mount the first time you come near them, so Home opens fast.
  const [mounted, setMounted] = useState([true, true, false, false]);
  const [topTicks, setTopTicks] = useState([0, 0, 0, 0]);
  const [creating, setCreating] = useState(false);
  // Each page is as tall as the pager, so its list scrolls inside it (the web lays out a horizontal pager's pages by their content).
  const [pagerHeight, setPagerHeight] = useState(0);
  const topInset = insets.top + 10 + HEADER + 8;
  // The header fade melts into whichever canvas is behind it.
  const feedFade = useAnimatedStyle(() => ({ opacity: interpolate(progress.get(), [0, 1], [1, 0], Extrapolation.CLAMP) }));


  // A starter session chosen during onboarding opens once Home is shown.
  useEffect(() => {
    const next = consumeNext();
    if (next) router.push(next);
  }, [consumeNext, router]);

  const onSettle = useCallback((i: number) => {
    indexRef.current = i;
    setIndex(i);
    setMounted((m) => (m[i] && m[Math.min(3, i + 1)] ? m : m.map((v, k) => v || Math.abs(k - i) <= 1)));
    void Haptics.selectionAsync();
  }, []);

  const onScroll = useAnimatedScrollHandler(
    (e) => {
      const p = e.contentOffset.x / width;
      progress.set(p);
      const i = Math.min(HOME_PAGES.length - 1, Math.max(0, Math.round(p)));
      if (i !== settled.get()) {
        settled.set(i);
        runOnJS(onSettle)(i);
      }
    },
    [width, onSettle],
  );

  const scrollToTop = useCallback((i: number) => setTopTicks((ticks) => ticks.map((v, k) => (k === i ? v + 1 : v))), []);
  const select = useCallback(
    (i: number) => {
      if (i === indexRef.current) scrollToTop(i);
      else pager.current?.scrollTo({ x: i * width, animated: true });
    },
    [pager, scrollToTop, width],
  );

  // Keep the current page in place when the window is resized or rotated.
  useEffect(() => {
    pager.current?.scrollTo({ x: indexRef.current * width, animated: false });
  }, [pager, width]);

  // Tapping Home in the dock while on Home: back to the Feed, or to its top.
  useEffect(() => {
    const nav = navigation as unknown as { addListener: (e: 'tabPress', cb: () => void) => () => void; isFocused: () => boolean };
    return nav.addListener('tabPress', () => {
      if (!nav.isFocused()) return;
      if (indexRef.current === 0) scrollToTop(0);
      else pager.current?.scrollTo({ x: 0, animated: true });
    });
  }, [navigation, pager, scrollToTop]);

  return (
    <View style={{ flex: 1, backgroundColor: canvasFade('feed', 1) }}>
      <HomeCanvas progress={progress} scenes={SCENES} />

      <Animated.ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        directionalLockEnabled
        style={{ flex: 1 }}
        onLayout={(e) => setPagerHeight(Math.round(e.nativeEvent.layout.height))}
      >
        {PAGES.map((Page, i) => (
          <View key={HOME_PAGES[i]!.key} style={[{ width }, pagerHeight ? { height: pagerHeight } : null]} accessibilityElementsHidden={i !== index} importantForAccessibility={i === index ? 'auto' : 'no-hide-descendants'}>
            {mounted[i] ? <Page width={width} topInset={topInset} topTick={topTicks[i]!} /> : null}
          </View>
        ))}
      </Animated.ScrollView>

      {/* Header: content scrolls under a soft fade, the controls float on glass. */}
      <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0.94), canvasFade('base', 0.62), canvasFade('base', 0)]} locations={[0, 0.55, 1]} style={[styles.fade, { height: topInset + 24 }]} />
      <Animated.View pointerEvents="none" style={[styles.fade, { height: topInset + 24 }, feedFade]}>
        <LinearGradient colors={[canvasFade('feed', 0.94), canvasFade('feed', 0.62), canvasFade('feed', 0)]} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <View style={[styles.header, { paddingTop: insets.top + 10, paddingHorizontal: bar.pad }]}>
        <SideButton size={bar.side} label="Create: post, story, reel, record or log food" onPress={() => setCreating(true)}>
          <Icon name="plus" size={bar.sideIcon + 1} color="#DCE3EC" />
        </SideButton>

        <SideButton size={bar.side} label={unread ? `Notifications, ${unread} unread` : 'Notifications'} onPress={() => router.push('/notifications')}>
          <Icon name="bell" size={bar.sideIcon} color={unread > 0 ? '#E6ECF4' : '#C9D2DE'} filled={unread > 0} />
          {unread ? <View style={styles.badge} /> : null}
        </SideButton>

        {/* The four page circles, in the exact centre of the screen. */}
        <View pointerEvents="box-none" style={[styles.centre, { top: insets.top + 10 }]}>
          <PageDots progress={progress} index={index} onSelect={select} disc={bar.disc} gap={bar.gap} icon={bar.icon} />
        </View>
      </View>

      <ActionMenu
        visible={creating}
        onClose={() => setCreating(false)}
        actions={[
          { label: 'Post', icon: 'edit', onPress: () => router.push('/post/compose') },
          { label: 'Story', icon: 'camera', onPress: () => router.push('/stories/new') },
          { label: 'Reel', icon: 'reel', onPress: () => router.push('/reels/new') },
          { label: 'Record a session', icon: 'record', onPress: () => router.push('/record') },
          { label: 'Log food', icon: 'food', onPress: () => router.push('/track') },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', top: 0, left: 0, right: 0 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  centre: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  badge: { position: 'absolute', top: 6, right: 7, width: 7, height: 7, borderRadius: 4, backgroundColor: '#FF5C52', borderWidth: 1.5, borderColor: '#181A1F' },
});
