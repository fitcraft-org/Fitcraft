import type { Reel, ReelInsights } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { BigNumber, INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, TONE, type Tone } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { CollectionCover } from '@/components/reels/Collections';
import { EmptyState, Enter, ErrorState, InlineMessage, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { ScrubBars } from '@/components/viz/ScrubBars';
import { dayName, exploreStateText, reelLength, weekdayLetter } from '@/features/reels/format';
import { useReel, useReelInsights } from '@/features/reels/queries';
import { ApiError } from '@/lib/api';
import { useTheme } from '@/theme';

const pct = (share: number) => Math.round(Math.max(0, Math.min(1, share)) * 100);

/** When the server has no insights route yet: the totals the reel itself carries, without the chart. */
function fallbackInsights(r: Reel): ReelInsights {
  const i = r.insights ?? { views: 0, finishedShare: 0, triedNextStep: 0 };
  return {
    views: i.views,
    finishedShare: i.finishedShare,
    avgWatchSeconds: 0,
    cheers: r.cheerCount ?? 0,
    comments: r.commentCount,
    saves: 0,
    triedNextStep: i.triedNextStep,
    viewsByDay: [],
    summary: i.views
      ? `${i.views.toLocaleString()} ${i.views === 1 ? 'person' : 'people'} watched your reel and ${pct(i.finishedShare)}% watched to the end.`
      : 'No views yet. Views count after about three seconds of watching.',
  };
}

/** One number with what it means under it; the small glyph beside the label takes the tone of what was counted. */
function Figure({ value, unit, label, icon, tone }: { value: string; unit?: string; label: string; icon: IconName; tone: Tone }) {
  return (
    <View style={{ flex: 1, gap: 4, paddingVertical: 14 }} accessible accessibilityLabel={`${label}: ${value}${unit ? ` ${unit}` : ''}`}>
      <BigNumber value={value} unit={unit} size={30} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name={icon} size={15} color={TONE[tone].ink} />
        <Text numberOfLines={2} style={{ flex: 1, fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>
          {label}
        </Text>
      </View>
    </View>
  );
}

/**
 * Insights for your own reel: views as the hero with one plain sentence, the
 * last 14 days of views in apricot (touch a bar to read its day), then what
 * people did: watched to the end, average watch, cheers, comments, saves and
 * your next step. Only you see these numbers.
 */
export default function ReelInsightsScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const reel = useReel(id);
  const r = reel.data;
  const q = useReelInsights(r?.isMine ? id : '');

  const removed = reel.error instanceof ApiError && reel.error.status === 404;
  const missingRoute = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 501);
  const data: ReelInsights | null = q.data ?? (r && missingRoute ? fallbackInsights(r) : null);
  const offline = (q.error ?? reel.error) instanceof ApiError && ((q.error ?? reel.error) as ApiError).isNetwork;

  let body: React.ReactNode;
  if (removed) {
    body = <EmptyState icon="reel" title="This reel was removed" body="Its insights went with it." />;
  } else if (!r && reel.isError) {
    body = <ErrorState error={reel.error} onRetry={() => void reel.refetch()} title={offline ? 'Insights need a connection' : 'Couldn’t load this reel'} />;
  } else if (!r || (q.isLoading && !data)) {
    body = (
      <SkeletonOut style={{ gap: 28 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading insights">
        <Skeleton height={64} radius={16} />
        <Skeleton height={180} radius={28} />
        <Skeleton height={150} radius={18} />
      </SkeletonOut>
    );
  } else if (!r.isMine) {
    body = <EmptyState icon="lock" title="Only the creator sees insights" body="Insights are private to the person who posted the reel." />;
  } else if (!data) {
    body = <ErrorState error={q.error} onRetry={() => void q.refetch()} title={offline ? 'Insights need a connection' : 'Couldn’t load insights'} />;
  } else {
    const days = data.viewsByDay.slice(-14);
    const anyViews = days.some((d) => d.n > 0);
    const state = exploreStateText(r);
    const shown = r.video.durationSeconds;
    body = (
      <>
        {/* The reel these numbers are about. */}
        <Enter>
          <PressableScale accessibilityRole="button" accessibilityLabel={`Your reel${r.caption ? `: ${r.caption}` : ''}. Plays it`} onPress={() => router.push(`/reels/${r.id}`)} haptic="light" scaleTo={0.985} style={styles.reelRow}>
            <CollectionCover uri={r.video.posterUrl} icon="reel" size={48} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text numberOfLines={2} style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.title }}>
                {r.caption || 'Your reel'}
              </Text>
              <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 18, color: INK.meta, fontVariant: ['tabular-nums'] }}>
                {new Date(r.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · {reelLength(shown)}
              </Text>
            </View>
          </PressableScale>
        </Enter>

        {state ? (
          <Enter index={1}>
            <InlineMessage tone={state.held ? 'warning' : 'info'} icon={state.held ? 'eyeOff' : 'clock'} text={[state.title, state.body].filter(Boolean).join(' ')} />
          </Enter>
        ) : null}

        <Enter index={2}>
          <GlassCard radius={28} tone="move" style={{ padding: 22, gap: 12 }}>
            <View accessible accessibilityLabel={`${data.views.toLocaleString()} views`}>
              <BigNumber value={data.views.toLocaleString()} unit={data.views === 1 ? 'view' : 'views'} size={56} />
            </View>
            <Text style={{ fontFamily: font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>{data.summary}</Text>
          </GlassCard>
        </Enter>

        {days.length ? (
          <Enter index={3} style={{ gap: 14 }}>
            <SectionLabel title="Views, last 14 days" style={{ marginHorizontal: 2 }} />
            {anyViews ? (
              <ScrubBars
                values={days.map((d) => d.n)}
                labels={days.map((d) => weekdayLetter(d.date))}
                format={(v) => v.toLocaleString()}
                a11yUnit="views"
                height={140}
                barColor={TONE.move.ink}
                dimColor={TONE.move.glow}
                labelColor={t.colors.textMuted}
                tipColor={t.colors.inverse}
                tipTextColor={t.colors.onInverse}
              />
            ) : (
              <Text style={{ marginHorizontal: 2, fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.muted }}>No views in the last 14 days.</Text>
            )}
            {anyViews ? (
              <Text style={{ marginHorizontal: 2, fontFamily: font.family.meta, fontSize: 13, lineHeight: 18, color: INK.meta }}>
                {dayName(days[0]!.date)} to {dayName(days[days.length - 1]!.date)}. Touch a bar to read its day.
              </Text>
            ) : null}
          </Enter>
        ) : null}

        <Enter index={4} style={{ gap: 6 }}>
          <SectionLabel title="What people did" style={{ marginHorizontal: 2 }} />
          <View style={styles.pair}>
            <Figure value={String(pct(data.finishedShare))} unit="%" label="Watched to the end" icon="check" tone="move" />
            <Figure value={data.avgWatchSeconds > 0 ? reelLength(data.avgWatchSeconds) : '–'} label="Average watch" icon="timer" tone="move" />
          </View>
          <View style={[styles.pair, styles.hair]}>
            <Figure value={data.cheers.toLocaleString()} label={data.cheers === 1 ? 'Cheer' : 'Cheers'} icon="confetti" tone="move" />
            <Figure value={data.comments.toLocaleString()} label={data.comments === 1 ? 'Comment' : 'Comments'} icon="comment" tone="social" />
          </View>
          <View style={[styles.pair, styles.hair]}>
            <Figure value={data.saves.toLocaleString()} label={data.saves === 1 ? 'Save' : 'Saves'} icon="bookmark" tone="social" />
            <Figure value={data.triedNextStep.toLocaleString()} label={r.nextStep ? 'Tried your next step' : 'Next steps tried'} icon="target" tone="move" />
          </View>
        </Enter>

        {missingRoute ? <InlineMessage tone="info" text="Day-by-day views, saves and average watch time aren’t available yet." /> : null}
        <Enter index={5}>
          <Text style={{ marginHorizontal: 2, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>
            A view counts after about three seconds of watching. Only you can see these numbers.
          </Text>
        </Enter>
      </>
    );
  }

  return (
    <FrostPage scene="explore" title="Insights" titleIcon="trend" fallback="/explore" contentStyle={{ gap: 32 }} onRefresh={() => Promise.all([reel.refetch(), r?.isMine ? q.refetch() : null])}>
      {body}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  reelRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
  pair: { flexDirection: 'row', gap: 16, paddingHorizontal: 2 },
  hair: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
});
