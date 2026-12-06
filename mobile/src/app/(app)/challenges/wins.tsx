import type { Win } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { HAIRLINE, INK, IconWell, META } from '@/components/challenges/Parts';
import { ShareWinSheet } from '@/components/challenges/ShareWinSheet';
import { MARATHON_LOOK, TIER_TEXT, shortDate } from '@/components/challenges/look';
import { CardHeader, StatBlock } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, NeuSegment, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useMarathonHistory, useMyWins } from '@/features/challenges/queries';

/** Rows still loading: a round badge and two lines each. */
function RowsSkeleton() {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: 26, paddingVertical: 14 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Skeleton width={46} height={46} radius={23} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width={i % 2 ? '52%' : '66%'} height={15} radius={6} />
            <Skeleton width="42%" height={13} radius={6} />
          </View>
        </View>
      ))}
    </SkeletonOut>
  );
}

/**
 * My Wins keeps each Challenge Winner badge with its title, result and date;
 * Marathon History keeps every edition you finished, with your placement.
 */
export default function WinsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'wins' | 'history'>(params.tab === 'history' ? 'history' : 'wins');
  const wins = useMyWins();
  const history = useMarathonHistory();
  const [sharing, setSharing] = useState<Win | null>(null);
  const toChallenges = () => router.replace('/challenges');
  const badges = wins.data ?? [];
  const editions = history.data ?? [];
  const latest = badges[0];

  return (
    <FrostPage scene="challenges" title="My Wins" titleIcon="trophy" fallback="/challenges" contentStyle={{ gap: 24 }} onRefresh={() => Promise.all([wins.refetch(), history.refetch()])}>
      {wins.isLoading || history.isLoading ? (
        <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your wins">
          <Skeleton height={176} radius={32} />
        </SkeletonOut>
      ) : (
        <Enter>
          <GlassCard radius={32} tone="reward" level="hero" style={{ padding: 22, gap: 18 }}>
            {/* The trophy lifts and shines once as the page opens, when there is a win to show. */}
            <CardHeader icon="trophy" iconMotion={badges.length ? 'trophy' : undefined} tone="reward" header title="Everything you’ve won" meta={latest ? `Latest badge ${shortDate(latest.completedOn)}` : 'Your first badge lands here'} metaIcon="calendar" />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <StatBlock style={{ flex: 1 }} size={40} value={String(badges.length)} label={badges.length === 1 ? 'Badge earned' : 'Badges earned'} icon="award" tone="reward" />
              <StatBlock style={{ flex: 1 }} size={40} value={String(editions.filter((r) => r.completed).length)} unit={editions.length ? `of ${editions.length}` : undefined} label="Marathons done" icon="flag" tone="move" />
            </View>
          </GlassCard>
        </Enter>
      )}
      <Enter index={1}>
        <NeuSegment
          accessibilityLabel="Wins or marathon history"
          options={[
            { key: 'wins', label: 'My Wins' },
            { key: 'history', label: 'Marathon History' },
          ]}
          value={tab}
          onChange={setTab}
          height={46}
        />
      </Enter>

      {tab === 'wins' ? (
        wins.isLoading ? (
          <RowsSkeleton />
        ) : wins.isError ? (
          <ErrorState error={wins.error} onRetry={() => void wins.refetch()} title="Couldn't load your wins" />
        ) : !badges.length ? (
          <EmptyState icon="trophy" title="No wins yet" body="Finish a marathon or one of your own challenges, and its badge lands here." action={{ label: 'See challenges', onPress: toChallenges }} />
        ) : (
          <Enter key="wins" index={2}>
            {badges.map((w, i) => (
              <View key={w.id} style={[styles.row, i ? styles.rule : null]}>
                <IconWell icon="trophy" tone="reward" size={46} />
                <View style={{ flex: 1, gap: 3 }} accessible accessibilityLabel={`${w.title}. ${w.result} ${shortDate(w.completedOn)}${w.marathon?.rank ? `, rank ${w.marathon.rank}` : ''}${w.sharedPostId ? '. Shared to your feed' : ''}`}>
                  <Text numberOfLines={2} style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>
                    {w.title}
                  </Text>
                  <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>{w.result}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.meta}>
                      {shortDate(w.completedOn)}
                      {w.marathon?.rank ? ` · Rank ${w.marathon.rank}` : ''}
                      {w.sharedPostId ? ' ·' : ''}
                    </Text>
                    {w.sharedPostId ? (
                      <>
                        <Icon name="check" size={14} color={TONE.reward.ink} />
                        <Text style={styles.meta}>Shared</Text>
                      </>
                    ) : null}
                  </View>
                </View>
                {w.sharedPostId ? null : <NeuButton round={44} icon="share" accessibilityLabel={`Share my win: ${w.title}`} onPress={() => setSharing(w)} />}
              </View>
            ))}
          </Enter>
        )
      ) : history.isLoading ? (
        <RowsSkeleton />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} title="Couldn't load your marathon history" />
      ) : !editions.length ? (
        <EmptyState icon="flag" title="No marathons finished yet" body="TGIF runs every Friday; Mandala every 24 days. Your results appear here." action={{ label: 'See marathons', onPress: toChallenges }} />
      ) : (
        <Enter key="history" index={2}>
          {editions.map((r, i) => {
            const look = MARATHON_LOOK[r.format];
            return (
              <View key={r.marathonId} style={[styles.row, i ? styles.rule : null]} accessible accessibilityLabel={`${r.title}, ${r.edition}. ${r.result}. ${r.completed ? 'Target met' : 'Target not met'}${r.rank ? `. Rank ${r.rank} of ${r.entrants}` : ''}`}>
                <IconWell icon={r.completed ? 'trophy' : look.icon} tone={r.completed ? 'reward' : 'neutral'} size={46} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>
                    {look.label.replace(' Marathon', '')} {TIER_TEXT[r.tier].name}
                  </Text>
                  <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>
                    {r.edition} · {r.result}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    {r.completed ? <Icon name="check" size={14} color={TONE.reward.ink} /> : null}
                    <Text style={[styles.meta, r.completed ? { color: INK.body } : null]}>{r.completed ? 'Target met' : 'Not met'}</Text>
                  </View>
                  {r.rank ? (
                    <Text style={styles.meta}>
                      Rank {r.rank} of {r.entrants}
                    </Text>
                  ) : (
                    <Text style={styles.meta}>{shortDate(r.endedOn)}</Text>
                  )}
                </View>
              </View>
            );
          })}
        </Enter>
      )}

      {sharing ? <ShareWinSheet visible onClose={() => setSharing(null)} win={sharing} /> : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  meta: META,
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, paddingVertical: 14 },
  rule: { borderTopWidth: 1, borderTopColor: HAIRLINE },
});
