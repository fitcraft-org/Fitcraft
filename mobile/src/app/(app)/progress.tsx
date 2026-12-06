import type { ProgressRange, Sport } from '@fitcraft/shared';
import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuSegment } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { ExplainSheet } from '@/components/profile/Explain';
import { BodyTab, GoalsTab, OverviewTab, PerformanceTab, SimpleProgress } from '@/components/progress/ProgressTabs';
import { ActionMenu, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useChallenges } from '@/features/community/queries';
import { useJourney, useMeData } from '@/features/me/queries';
import { usePacts } from '@/features/pacts/queries';
import { detailChosen, notePeek, prefersLargeText, setDetailLevel, useDetailLevel, type DetailLevel } from '@/features/profile/detail';
import { useProfileInsights } from '@/features/profile/insights';
import { useMyProgress } from '@/features/progress/queries';
import { sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

type Tab = 'overview' | 'performance' | 'goals' | 'body';
const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'performance', label: 'Trends' },
  { key: 'goals', label: 'Goals' },
  { key: 'body', label: 'Body' },
];
const LEVELS: { key: DetailLevel; label: string }[] = [
  { key: 'simple', label: 'Simple' },
  { key: 'detailed', label: 'Detailed' },
];
const SPORT_CHOICES: Sport[] = ['run', 'walk', 'ride', 'yoga', 'hike', 'gym'];

/** Asked once: how much detail this person likes. Skipping keeps Simple. */
function LevelChooser({ visible, onChoose }: { visible: boolean; onChoose: (l: DetailLevel) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const option = (level: DetailLevel, title: string, body: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${body}`} onPress={() => onChoose(level)} style={({ pressed }) => [styles.option, { opacity: pressed ? 0.7 : 1 }]}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontSize: 18, lineHeight: 24, fontFamily: t.font.family.semibold, color: INK.title }}>{title}</Text>
        <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.body }}>{body}</Text>
      </View>
      <Icon name="chevronRight" size={18} color={INK.meta} />
    </Pressable>
  );
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => onChoose('simple')}>
      <View style={styles.scrim} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
        <GlassCard radius={32} style={{ padding: 22 }}>
          <Text accessibilityRole="header" style={{ fontSize: 24, lineHeight: 30, letterSpacing: -0.3, fontFamily: t.font.family.semibold, color: INK.title }}>
            How much detail do you like?
          </Text>
          <Text style={{ marginTop: 6, marginBottom: 8, fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.muted }}>You can change this any time at the top of this page.</Text>
          {option('simple', 'Just the basics', 'Your week in plain words, your best and one next step. Bigger text.')}
          {option('detailed', 'Show me everything', 'Charts for pace, heart rate and load, every record and estimate.')}
          <Pressable accessibilityRole="button" onPress={() => onChoose('simple')} style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, marginTop: 4 }}>
            <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.muted }}>Decide later</Text>
          </Pressable>
        </GlassCard>
      </View>
    </Modal>
  );
}

/** The page while it loads: a hero card and a few rows, in the shape of what follows. */
function ProgressSkeleton() {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your progress" style={{ gap: 14 }}>
      <Skeleton height={250} radius={30} />
      <Skeleton height={132} radius={28} />
      <View style={{ gap: 12, marginTop: 16 }}>
        <Skeleton width="42%" height={20} />
        <Skeleton height={60} radius={18} />
        <Skeleton height={60} radius={18} />
      </View>
    </SkeletonOut>
  );
}

/** Your progress: how you've changed since you started. Private to you. */
export default function ProgressScreen() {
  const t = useTheme();
  const { width: screenW } = useWindowDimensions();
  const width = Math.min(screenW, 520);
  const me = useMeData();
  const level = useDetailLevel();
  const [peek, setPeek] = useState(false);
  const [ask, setAsk] = useState(() => !detailChosen() && !prefersLargeText());
  const [explain, setExplain] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [range, setRange] = useState<ProgressRange>('3m');
  const [sport, setSport] = useState<Sport | null>(null);
  const [picking, setPicking] = useState(false);
  const shown: DetailLevel = peek ? 'detailed' : level;
  const simple = shown === 'simple';

  const progress = useMyProgress(range, sport);
  const insights = useProfileInsights(me.id, true);
  const journey = useJourney();
  const challenges = useChallenges();
  const pacts = usePacts();

  const pickLevel = (l: DetailLevel) => {
    setPeek(false);
    setDetailLevel(l);
  };
  const seeDetails = () => {
    setPeek(true);
    if (notePeek())
      Alert.alert('Always show details?', 'You often open the details. Show them first from now on?', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Yes, always', onPress: () => pickLevel('detailed') },
      ]);
  };

  const failed = <ErrorState error={progress.error} onRetry={() => void progress.refetch()} title="Couldn't load your progress" />;

  const detailed = () => {
    if (tab === 'goals') return <GoalsTab journey={journey.data} challenges={challenges.data ?? []} pacts={pacts.data ?? []} insights={insights.data} />;
    if (progress.isLoading && !progress.data) return <ProgressSkeleton />;
    if (!progress.data) return failed;
    if (tab === 'overview') return <OverviewTab progress={progress.data} onExplain={setExplain} />;
    if (tab === 'performance')
      return <PerformanceTab progress={progress.data} insights={insights.data} width={width} range={range} onRange={setRange} sport={sport} onPickSport={() => setPicking(true)} onExplain={setExplain} />;
    return <BodyTab body={progress.data.body} width={width} />;
  };

  const plain = () => {
    if (progress.isLoading && !progress.data) return <ProgressSkeleton />;
    if (progress.isError && !progress.data) return failed;
    return <SimpleProgress progress={progress.data} insights={insights.data} onExplain={setExplain} onDetails={seeDetails} />;
  };

  return (
    <>
      <FrostPage
        scene="profile"
        fallback="/you"
        contentStyle={{ gap: 0, width, alignSelf: 'center' }}
        onRefresh={() => Promise.all([progress.refetch(), insights.refetch(), journey.refetch(), challenges.refetch(), pacts.refetch()])}
        right={
          <View style={{ width: 188 }}>
            <NeuSegment options={LEVELS} value={shown} onChange={pickLevel} height={44} accessibilityLabel="How much detail" />
          </View>
        }
      >
        <Enter>
          <View style={{ paddingHorizontal: 2, gap: 6 }}>
            <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.6, fontFamily: t.font.family.semibold, color: INK.title }}>
              Your progress
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="lock" size={14} color={INK.meta} />
              <Text style={{ fontSize: simple ? 15 : 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta }}>Only you can see this page.</Text>
            </View>
          </View>
        </Enter>

        {/* Each view fades in as it opens (keyed), over the skeleton fading out while it loads. */}
        {simple ? (
          <View style={{ marginTop: 28 }}>
            {progress.isLoading && !progress.data ? plain() : <Enter key="simple" index={1}>{plain()}</Enter>}
          </View>
        ) : (
          <>
            <Enter index={1} style={{ marginTop: 24 }}>
              <NeuSegment options={TABS} value={tab} onChange={setTab} height={46} accessibilityLabel="Progress sections" />
            </Enter>
            <View style={{ marginTop: 24 }}>
              {tab !== 'goals' && progress.isLoading && !progress.data ? detailed() : <Enter key={tab} index={2}>{detailed()}</Enter>}
            </View>
          </>
        )}
      </FrostPage>

      <ExplainSheet topic={explain} onClose={() => setExplain(null)} />
      <LevelChooser
        visible={ask}
        onChoose={(l) => {
          setAsk(false);
          pickLevel(l);
        }}
      />
      <ActionMenu
        visible={picking}
        onClose={() => setPicking(false)}
        title="Show sessions for"
        actions={[
          { label: 'All sports', icon: 'grid', onPress: () => setSport(null) },
          ...SPORT_CHOICES.map((s) => ({ label: sportLabel(s), icon: 'move' as const, onPress: () => setSport(s) })),
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(3,6,10,0.66)' },
  sheet: { position: 'absolute', left: 14, right: 14, bottom: 0 },
  option: { minHeight: 72, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
});
