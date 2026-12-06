import { EXPLORE_SECTIONS, type ExploreSection } from '@fitcraft/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useNavigation, useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { ReelsTab } from '@/components/explore/ReelsTab';
import { StoriesTab } from '@/components/explore/StoriesTab';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton } from '@/components/frost/Liquid';
import { NeuSegment, type Tone } from '@/components/frost/Matte';
import { SoftWell } from '@/components/frost/Soft';
import { StoriesRow } from '@/components/home/FeedParts';
import { Icon, type IconName } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { PressableScale, Text } from '@/components/ui';
import { Well } from '@/components/vault/VaultUi';
import { setExplorePref, useExplorePrefs } from '@/features/explore/prefs';

/*
 * Explore is a shell: this header (title, search, the stories row) and a Reels | Real stories switch. Each
 * section is its own component and owns its list, refresh and states.
 *
 * Contract with the sections (`components/explore/ReelsTab.tsx`, `StoriesTab.tsx`):
 *   ReelsTab({ header, scrollToTopKey }: { header: ReactElement; scrollToTopKey: number })
 *   StoriesTab({ header, scrollToTopKey }: { header: ReactElement; scrollToTopKey: number })
 * - `header` (this title, its buttons and the switch) is rendered first inside the section's own
 *   scroll container, so it scrolls with the page like Challenges and Clubs; 32 between it and the content.
 * - `scrollToTopKey` goes up by one when the Explore tab is tapped again: scroll to the top when it changes (not 0).
 * - Frame: `paddingTop: insets.top + 18`, `paddingHorizontal: 20`, `paddingBottom: 150` (clears the dock);
 *   RefreshControl `tintColor={ACCENT.ink}`, `progressViewOffset={insets.top}`. The background stays
 *   transparent: the `explore` canvas and the fade under the status bar are drawn here.
 */

/** Links from before the rebuild (`/explore?section=people`) open where that content lives now. */
const MOVED: Record<string, Href> = {
  people: '/people',
  clubs: '/clubs',
  challenges: '/challenges',
  experts: '/experts',
};
const TAB_ROOTS = new Set(['clubs', 'challenges']);

const isSection = (v: string | undefined): v is ExploreSection => !!v && (EXPLORE_SECTIONS as readonly string[]).includes(v);

/** One way to share on Explore: icon well, what it is, one line on what it takes. */
function CreateRow({ icon, tone, title, line, onPress }: { icon: IconName; tone: Tone; title: string; line: string; onPress: () => void }) {
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={`${title}: ${line}`} onPress={onPress} scaleTo={0.985} haptic="light" style={styles.createRow}>
      <Well icon={icon} tone={tone} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ fontFamily: font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.title }}>{title}</Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>{line}</Text>
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/**
 * Explore: discovery beyond your circle. Reels are short videos of real
 * movement with checked stats; Real stories are how FitCraft changed
 * someone's life. The last section you looked at opens first.
 */
export default function Explore() {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { section } = useExplorePrefs();
  const params = useLocalSearchParams<{ section?: string }>();
  const [creating, setCreating] = useState(false);
  const [scrollToTopKey, setScrollToTopKey] = useState(0);

  // `/explore?section=…` switches the section even when Explore is already open; old sections open their new homes.
  const asked = params.section;
  useEffect(() => {
    if (!asked) return;
    router.setParams({ section: undefined });
    if (isSection(asked)) {
      setExplorePref('section', asked);
      return;
    }
    const moved = MOVED[asked];
    if (moved) {
      if (TAB_ROOTS.has(asked)) router.navigate(moved);
      else router.push(moved);
    }
  }, [asked, router]);

  // Tapping Explore in the dock while on Explore: back to the top.
  useEffect(() => {
    const nav = navigation as unknown as { addListener: (e: 'tabPress', cb: () => void) => () => void; isFocused: () => boolean };
    return nav.addListener('tabPress', () => {
      if (nav.isFocused()) setScrollToTopKey((k) => k + 1);
    });
  }, [navigation]);

  const create = (href: Href) => {
    setCreating(false);
    router.push(href);
  };

  const header = (
    <View style={{ gap: 20 }}>
      <View style={styles.header}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text accessibilityRole="header" style={{ fontFamily: font.family.serif, fontSize: 32, lineHeight: 38, letterSpacing: -0.6, color: INK.title }}>
            Explore
          </Text>
          <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 21, color: INK.muted }}>Real people, real progress</Text>
        </View>
        <LiquidButton size={44} icon="plus" accessibilityLabel="Share a reel or your story" onPress={() => setCreating(true)} />
      </View>
      {/* Search for everything on FitCraft lives here, with the stories. */}
      <PressableScale accessibilityRole="search" accessibilityLabel="Search people, reels and real stories" onPress={() => router.push('/search')} scaleTo={0.985} haptic="light">
        <SoftWell radius={24} style={styles.search}>
          <Icon name="search" size={19} color="#9AA6B6" />
          <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 16, lineHeight: 21, color: '#7D8A9C' }} numberOfLines={1}>
            Search people, reels and stories
          </Text>
        </SoftWell>
      </PressableScale>
      <StoriesRow gutter={20} />
      <NeuSegment
        accessibilityLabel="Reels or Real stories"
        options={[
          { key: 'reels', label: 'Reels' },
          { key: 'stories', label: 'Real stories' },
        ]}
        value={section}
        onChange={(v) => setExplorePref('section', v)}
        height={46}
      />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('explore') }}>
      <Canvas scene="explore" />
      {section === 'stories' ? <StoriesTab header={header} scrollToTopKey={scrollToTopKey} /> : <ReelsTab header={header} scrollToTopKey={scrollToTopKey} />}
      <LinearGradient pointerEvents="none" colors={[canvasFade('explore', 0.9), canvasFade('explore', 0)]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 16 }} />

      <FrostSheet visible={creating} onClose={() => setCreating(false)} title="Share on Explore">
        <View style={{ paddingHorizontal: 6 }}>
          <CreateRow icon="reel" tone="move" title="Reel" line="A short video, up to 60 seconds" onPress={() => create('/reels/new')} />
          <View style={styles.rule} />
          <CreateRow icon="book" tone="social" title="Real story" line="How FitCraft changed your life" onPress={() => create('/real-stories/write')} />
        </View>
      </FrostSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 2 },
  search: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18 },
  createRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 },
  rule: { height: 1, marginLeft: 60, backgroundColor: 'rgba(255,255,255,0.06)' },
});
