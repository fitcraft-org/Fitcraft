import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { HAIRLINE, INK, IconWell, META, PageSkeleton } from '@/components/challenges/Parts';
import { BoardView } from '@/components/clubs/Board';
import { CARD_HAIRLINE, CardChip, StatBlock } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { activitySourceLabel } from '@/components/Provenance';
import { AnimatedNumber, EmptyState, Enter, ErrorState, Rings, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useChallenge, useJoinChallenge } from '@/features/community/queries';
import { useChallengeBoard } from '@/features/social/network';
import { errorMessage } from '@/lib/api';
import { sportLabel } from '@/lib/format';
import { photoFor } from '@/lib/photos';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

const DAY = 86_400_000;

function Rule({ icon, title, body, first }: { icon: IconName; title: string; body: string; first?: boolean }) {
  return (
    <View style={[styles.row, { alignItems: 'flex-start' }, first ? null : styles.rule]}>
      <IconWell icon={icon} tone="neutral" size={44} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowBody}>{body}</Text>
      </View>
    </View>
  );
}

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/**
 * A community challenge: what it is and when, your qualifying days against
 * the goal, the rules in plain words, and the consistency board.
 */
export default function ChallengeDetail() {
  const now = useNow();
  const t = useTheme();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const q = useChallenge(slug);
  const join = useJoinChallenge();
  const board = useChallengeBoard(slug, !!q.data);

  if (!q.data) {
    return (
      <FrostPage scene="challenges" title="Challenge" titleIcon="swords" fallback="/challenges">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <PageSkeleton hero={300} />}
      </FrostPage>
    );
  }
  const c = q.data;
  const ends = new Date(c.endsAt).getTime();
  const starts = new Date(c.startsAt).getTime();
  const ended = ends < now;
  const upcoming = starts > now;
  const daysLeft = Math.max(0, Math.ceil((ends - now) / DAY));
  const totalDays = Math.max(1, Math.round((ends - starts) / DAY));
  const progress = c.joined ? c.progress : null;
  const toGo = progress ? Math.max(0, progress.targetDays - progress.qualifyingDays) : 0;
  const sports = c.rules.qualifyingSports.map(sportLabel).join(', ') || 'Any sport';
  const sources = c.rules.qualifyingSources.map(activitySourceLabel).join('; ') || 'Any source';
  const canJoin = !c.joined && !ended;
  const when = ended ? 'Ended' : upcoming ? `Starts ${shortDate(c.startsAt)}` : `${daysLeft} days left`;

  return (
    <FrostPage
      scene="challenges"
      title="Challenge"
      titleIcon="swords"
      fallback="/challenges"
      contentStyle={{ gap: 32 }}
      onRefresh={() => Promise.all([q.refetch(), board.refetch()])}
      footer={
        canJoin ? (
          <NeuButton label={join.isPending ? 'Joining…' : "I've read the rules — join"} icon="check" wellIcon height={56} disabled={join.isPending} onPress={() => join.mutate(c.slug)} />
        ) : undefined
      }
      footerSpace={canJoin ? 72 : 0}
    >
      <Enter>
        <GlassCard radius={32} tone="move" level="hero" blur={false} style={{ overflow: 'hidden' }}>
          <View style={{ height: 150 }}>
            <Image source={photoFor(c.slug, ['track', 'run', 'trail', 'walk'])} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
            <LinearGradient colors={['rgba(21,27,41,0)', 'rgba(21,27,41,0.62)', 'rgba(21,27,41,1)']} locations={[0.3, 0.8, 1]} style={StyleSheet.absoluteFill} />
          </View>
          <View style={{ paddingHorizontal: 22, paddingBottom: 22, paddingTop: 6, gap: 14 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {c.joined ? <CardChip label="You’re in" icon="check" tone="reward" /> : null}
              <CardChip label={when} icon="clock" tone={ended || upcoming ? undefined : 'move'} />
            </View>
            <View style={{ gap: 8 }}>
              <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: INK.hi }}>
                {c.title}
              </Text>
              {c.description ? <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>{c.description}</Text> : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 14, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
              <Icon name="calendar" size={15} color={INK.muted} />
              <Text numberOfLines={1} style={[styles.meta, { flex: 1, color: INK.muted }]}>
                {shortDate(c.startsAt)} – {shortDate(c.endsAt)} · run by {c.organiser}
              </Text>
            </View>
          </View>
        </GlassCard>
      </Enter>

      {progress ? (
        <Enter index={1}>
          <View style={{ gap: 14 }}>
            <SectionLabel title="Your progress" right={!ended ? `${daysLeft} of ${totalDays} days left` : undefined} style={{ marginHorizontal: 2 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20 }}>
              <Rings size={132} stroke={12} rings={[{ progress: progress.qualifyingDays / Math.max(1, progress.targetDays), color: TONE.move.ink }]} accessibilityLabel={`${progress.qualifyingDays} of ${progress.targetDays} qualifying days`}>
                <View style={{ alignItems: 'center' }}>
                  <AnimatedNumber value={progress.qualifyingDays} style={{ fontFamily: font.family.dot, fontSize: 40, lineHeight: 44, color: INK.hi, fontVariant: ['tabular-nums'] }} />
                  <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>of {progress.targetDays} days</Text>
                </View>
              </Rings>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={{ fontFamily: font.family.semibold, fontSize: 20, lineHeight: 26, color: INK.hi }}>{toGo === 0 ? 'Goal reached' : `${toGo} ${toGo === 1 ? 'day' : 'days'} to go`}</Text>
                <Text style={styles.rowBody}>A day counts once you have {c.rules.minMinutes}+ minutes of activity. Extra effort doesn&apos;t earn more.</Text>
              </View>
            </View>
          </View>
        </Enter>
      ) : (
        <Enter index={1}>
          <View style={{ gap: 14 }}>
            <SectionLabel title="The goal" style={{ marginHorizontal: 2 }} />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <StatBlock style={{ flex: 1 }} size={34} value={String(c.rules.targetDays)} unit="days" label="To qualify" icon="target" tone="move" />
              <StatBlock style={{ flex: 1 }} size={34} value={`${c.rules.minMinutes}+`} unit="min" label="Each day" icon="clock" tone="move" />
              <StatBlock style={{ flex: 1 }} size={34} value={String(ended ? 0 : upcoming ? totalDays : daysLeft)} unit="days" label={ended ? 'Ended' : upcoming ? 'In all' : 'Left to join'} icon="calendar" />
            </View>
          </View>
        </Enter>
      )}

      {join.isError ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }} accessibilityLiveRegion="polite">
          <Icon name="alert" size={16} color={t.colors.danger} />
          <Text style={[styles.rowBody, { flex: 1, color: INK.body }]}>{errorMessage(join.error)}</Text>
        </View>
      ) : null}

      {progress && progress.qualifyingActivityIds.length ? (
        <Enter index={2}>
          <View style={{ gap: 6 }}>
            <SectionLabel title="Counted so far" style={{ marginHorizontal: 2 }} />
            <View>
              {progress.qualifyingActivityIds.slice(-5).map((id, i, arr) => {
                const n = progress.qualifyingActivityIds.length - arr.length + i + 1;
                return (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    accessibilityLabel={`View qualifying activity for day ${n}`}
                    onPress={() => router.push(`/activity/${id}`)}
                    style={({ pressed }) => [styles.row, i ? styles.rule : null, { opacity: pressed ? 0.7 : 1 }]}
                  >
                    <IconWell icon="check" tone="reward" size={44} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.rowTitle}>Qualifying day {n}</Text>
                      <Text style={styles.rowBody}>View the activity that counted</Text>
                    </View>
                    <Icon name="chevronRight" size={16} color={INK.subtle} />
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Enter>
      ) : null}

      <Enter index={3}>
        <View style={{ gap: 6 }}>
          <SectionLabel title="Rules" style={{ marginHorizontal: 2 }} />
          <View>
            <Rule first icon="target" title={`Goal: ${c.rules.targetDays} qualifying days`} body={`Within ${totalDays} days, ${shortDate(c.startsAt)} to ${shortDate(c.endsAt)}.`} />
            <Rule icon="clock" title={`At least ${c.rules.minMinutes} minutes`} body={`A day qualifies with ${c.rules.minMinutes} minutes of activity, counted up to ${c.rules.dailyCap} ${c.rules.dailyCap === 1 ? 'activity' : 'activities'} a day.`} />
            <Rule icon="move" title="Sports" body={sports} />
            <Rule icon="check" title="What counts" body={sources} />
          </View>
          <Text style={styles.note}>Challenges reward consistency, not extreme effort.</Text>
        </View>
      </Enter>

      <Enter index={4}>
        <View style={{ gap: 6 }}>
          <SectionLabel title="Consistency board" style={{ marginHorizontal: 2 }} />
          {board.isLoading ? (
            <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading the board" style={{ gap: 22, paddingVertical: 14 }}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <Skeleton width={24} height={15} radius={6} />
                  <Skeleton width={38} height={38} radius={19} />
                  <Skeleton width={i % 2 ? '38%' : '50%'} height={15} radius={6} />
                </View>
              ))}
            </SkeletonOut>
          ) : board.isError || !board.data ? (
            <ErrorState error={board.error} onRetry={() => void board.refetch()} title="Couldn't load the board" />
          ) : board.data.entries.length === 0 ? (
            <EmptyState
              icon="trophy"
              title="No qualifying days yet"
              body={c.joined ? 'Your first qualifying day will put you on the board.' : 'Join and be the first on the board.'}
              // The pinned button under the page already joins; the board doesn't repeat it.
              action={c.joined ? { label: 'Record an activity', onPress: () => router.push('/record') } : undefined}
            />
          ) : (
            <Enter>
              <BoardView board={board.data} />
            </Enter>
          )}
        </View>
      </Enter>

      {!ended ? (
        // Shares the challenge to the feed; people can take it straight from the post.
        <Enter index={5}>
          <NeuButton label="Post this challenge" icon="swords" height={52} onPress={() => router.push({ pathname: '/post/compose', params: { linkedType: 'challenge', linkedId: c.id, linkedTitle: c.title } })} />
        </Enter>
      ) : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  meta: META,
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 14 },
  rule: { borderTopWidth: 1, borderTopColor: HAIRLINE },
  rowTitle: { fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi },
  rowBody: { fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted },
  note: { paddingHorizontal: 2, paddingTop: 8, fontFamily: font.family.regular, fontSize: 13, lineHeight: 19, color: '#8B97A8' },
});
