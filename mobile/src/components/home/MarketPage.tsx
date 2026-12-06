import { MARKET_TAB_LABEL, MARKET_TABS, type MarketTab } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View, type ScrollViewInstance } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { INK } from '@/components/activity/Parts';
import { DemoNote, UnderlineTabs } from '@/components/market/Parts';
import { FtcTab, NftsTab, ShopTab, WinnersTab } from '@/components/market/Tabs';
import { Text } from '@/components/ui';
import { marketKeys } from '@/features/market/queries';
import { useTheme } from '@/theme';

/** The one demo notice of each tab, said once and quietly at the foot of the page. Winners carries its own privacy line instead. */
const DEMO_NOTE: Partial<Record<MarketTab, string>> = {
  nfts: 'On the FitCraft Demo Chain: prices are in demo $FTC. No real money changes hands.',
  ftc: 'Demo: packs charge nothing. They add demo $FTC on the FitCraft Demo Chain.',
  shop: 'Demo shop: orders are not charged or shipped.',
};

/**
 * Marketplace (Home → third dot): NFTs (opens first) · Buy $FTC · Winners &
 * Earners · Fitness Shop. Home and the third dot stay active; each tab keeps
 * its own scroll. Everything runs on the demo chain. Your wallet and sneakers
 * live in the Vault, on your profile, so the Market only sells.
 */
export function MarketPage({ width, topInset, topTick }: { width: number; topInset: number; topTick: number }) {
  const t = useTheme();
  const qc = useQueryClient();
  const [tab, setTab] = useState<MarketTab>('nfts');
  const [seen, setSeen] = useState<MarketTab[]>(['nfts']);
  const [refreshing, setRefreshing] = useState(false);
  const scrolls = useRef<Partial<Record<MarketTab, ScrollViewInstance | null>>>({});

  useEffect(() => {
    if (topTick) scrolls.current[tab]?.scrollTo({ y: 0, animated: true });
    // Only on a new tick, not when the tab changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topTick]);

  const choose = (next: MarketTab) => {
    setTab(next);
    setSeen((s) => (s.includes(next) ? s : [...s, next]));
  };
  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([qc.invalidateQueries({ queryKey: marketKeys.all }), qc.invalidateQueries({ queryKey: ['vault'] })]);
    setRefreshing(false);
  };

  return (
    <View style={{ width, flex: 1 }}>
      <View style={{ paddingTop: topInset + 12, paddingHorizontal: 20, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 46, paddingLeft: 2 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1, fontSize: 30, lineHeight: 36, letterSpacing: -0.5, fontFamily: t.font.family.serif, color: INK.title }}>
            Marketplace
          </Text>
        </View>
        <UnderlineTabs options={MARKET_TABS.map((k) => ({ key: k, label: MARKET_TAB_LABEL[k] }))} value={tab} onChange={choose} />
      </View>
      {seen.map((k) => (
        <View key={k} style={{ flex: 1, display: k === tab ? 'flex' : 'none' }}>
          <ScrollView
            ref={(r) => {
              scrolls.current[k] = r;
            }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: 26, paddingHorizontal: 20, paddingBottom: 160 }}
            refreshControl={<RefreshControl refreshing={refreshing && k === tab} onRefresh={() => void refresh()} tintColor={t.colors.primaryText} />}
          >
            <Animated.View entering={FadeIn.duration(220).reduceMotion(ReduceMotion.System)}>
              {k === 'nfts' ? <NftsTab /> : k === 'ftc' ? <FtcTab /> : k === 'winners' ? <WinnersTab /> : <ShopTab />}
              {DEMO_NOTE[k] ? <DemoNote text={DEMO_NOTE[k]} style={{ marginTop: 40 }} /> : null}
            </Animated.View>
          </ScrollView>
        </View>
      ))}
    </View>
  );
}
