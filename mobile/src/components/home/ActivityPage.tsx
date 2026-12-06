import { CRAFT_LABEL, type ActivityTab, type Craft } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, RefreshControl, ScrollView, View, type ScrollViewInstance } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { CraftTab } from '@/components/activity/CraftTab';
import { SportsTab } from '@/components/activity/SportsTab';
import { TabSwitch } from '@/components/activity/TabSwitch';
import { LiquidButton } from '@/components/frost/Liquid';
import { craftKeys } from '@/features/crafts/queries';
import { qk } from '@/lib/queryClient';
import { useTheme } from '@/theme';

const CRAFT_OPTIONS: { key: Craft; label: string }[] = [
  { key: 'yoga', label: CRAFT_LABEL.yoga },
  { key: 'gym', label: CRAFT_LABEL.gym },
];

/**
 * Activity (Home → second dot). Sports is the page and always where it
 * opens: all 41 sports, your activities and every metric. YogaCraft and
 * GymCraft are secondary: opened from Sports, they show here in place with
 * their own switch (YogaCraft left, GymCraft right) and a way back, so Home
 * and the second dot stay active. Each view keeps its own scroll.
 */
export function ActivityPage({ width, topInset, topTick }: { width: number; topInset: number; topTick: number }) {
  const t = useTheme();
  const qc = useQueryClient();
  const [view, setView] = useState<ActivityTab>('sports');
  const [seen, setSeen] = useState<ActivityTab[]>(['sports']);
  const [refreshing, setRefreshing] = useState(false);
  const scrolls = useRef<Partial<Record<ActivityTab, ScrollViewInstance | null>>>({});

  const open = useCallback((next: ActivityTab) => {
    setView(next);
    setSeen((s) => (s.includes(next) ? s : [...s, next]));
  }, []);
  const back = useCallback(() => {
    void Haptics.selectionAsync().catch(() => undefined);
    setView('sports');
  }, []);

  // Tapping Home again scrolls the open view to the top.
  useEffect(() => {
    if (topTick) scrolls.current[view]?.scrollTo({ y: 0, animated: true });
    // Only on a new tick, not when the view changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topTick]);

  // Android back from a craft returns to Sports before leaving Home.
  useFocusEffect(
    useCallback(() => {
      if (view === 'sports' || Platform.OS === 'web') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        back();
        return true;
      });
      return () => sub.remove();
    }, [view, back]),
  );

  const refresh = async () => {
    setRefreshing(true);
    const keys = view === 'sports' ? [qk.journey, ['day'], ['activities'], ['health'], craftKeys.all] : [craftKeys.home(view)];
    await Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
    setRefreshing(false);
  };

  return (
    <View style={{ width, flex: 1 }}>
      {view !== 'sports' ? (
        <Animated.View entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)} style={{ paddingTop: topInset + 12, paddingHorizontal: 20, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <LiquidButton size={44} icon="chevronLeft" accessibilityLabel="Back to Sports" onPress={back} />
          <View style={{ flex: 1 }}>
            <TabSwitch
              options={CRAFT_OPTIONS}
              value={view}
              onChange={(c) => {
                open(c);
              }}
              height={44}
            />
          </View>
        </Animated.View>
      ) : null}
      {seen.map((k) => (
        <View key={k} style={{ flex: 1, display: k === view ? 'flex' : 'none' }}>
          <ScrollView
            ref={(r) => {
              scrolls.current[k] = r;
            }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: k === 'sports' ? topInset + 14 : 14, paddingHorizontal: 20, paddingBottom: 150 }}
            refreshControl={<RefreshControl refreshing={refreshing && k === view} onRefresh={() => void refresh()} tintColor={t.colors.primaryText} progressViewOffset={k === 'sports' ? topInset : 0} />}
          >
            <Animated.View entering={FadeIn.duration(220).reduceMotion(ReduceMotion.System)}>
              {k === 'sports' ? <SportsTab width={width} onOpenCraft={open} /> : <CraftTab craft={k} />}
            </Animated.View>
          </ScrollView>
        </View>
      ))}
    </View>
  );
}
