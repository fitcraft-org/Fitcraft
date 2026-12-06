import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Anim } from '@/components/Anim';
import { lastDates, minutesByDate, weekdayOf } from '@/components/home/HomeSections';
import { Icon } from '@/components/Icon';
import { BloomRings } from '@/components/skia/BloomRings';
import { Heatmap } from '@/components/viz/Heatmap';
import { WhatIf } from '@/components/viz/WhatIf';
import { ScrubBars } from '@/components/viz/ScrubBars';
import { Card, EmptyState, Enter, ErrorState, ListRow, PressableScale, SectionHeader, SkeletonList, Text } from '@/components/ui';
import { useMyActivities } from '@/features/activities/queries';
import { useJourney, useMeData, useToday } from '@/features/me/queries';
import { useFollowRequests } from '@/features/social/network';
import { flattenPages } from '@/features/social/queries';
import { pluralize } from '@/lib/format';
import { useTheme } from '@/theme';

/** Your own progress: moving minutes, streak, the year so far, what-if and clubs. */
export function ProfileOverview({ ownTab }: { ownTab?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const { today } = useToday();
  const journey = useJourney();
  const activities = useMyActivities();
  const requests = useFollowRequests();
  const pending = flattenPages(requests.data).length;
  const [range, setRange] = useState<7 | 14>(7);
  const dates = useMemo(() => lastDates(today, range), [today, range]);
  const mins = useMemo(() => minutesByDate(flattenPages(activities.data), dates), [activities.data, dates]);
  const total = mins.reduce((a, b) => a + b, 0);
  const ink = t.colors.onPrimary;

  if (journey.isLoading) return <SkeletonList count={3} />;
  if (journey.isError || !journey.data) return <ErrorState error={journey.error} onRetry={() => void journey.refetch()} title="Couldn't load your progress" />;
  const j = journey.data;

  return (
    <View style={{ gap: t.space[4] }}>
      {me.isPrivate && pending > 0 ? (
        <Card onPress={() => router.push('/follow-requests')} accessibilityLabel={`${pending} follow requests`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <View style={[styles.dot, { backgroundColor: t.colors.accent }]}>
            <Text variant="smallStrong" style={{ color: ink }}>
              {pending}
            </Text>
          </View>
          <Text variant="bodyStrong" style={{ flex: 1 }}>
            Follow {pending === 1 ? 'request' : 'requests'}
          </Text>
          <Icon name="chevronRight" size={18} color={t.colors.textSubtle} />
        </Card>
      ) : null}

      <Enter>
        <Card style={{ gap: t.space[4] }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text variant="overline" tone="muted">
                Moving minutes
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                <Text variant="hero" style={{ fontSize: 56, lineHeight: 60 }}>
                  {total}
                </Text>
                <Text variant="bodyStrong" tone="subtle">
                  min
                </Text>
              </View>
            </View>
            <View style={[styles.range, { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }]}>
              {([7, 14] as const).map((r) => (
                <PressableScale
                  key={r}
                  accessibilityRole="button"
                  accessibilityState={{ selected: range === r }}
                  accessibilityLabel={`Last ${r} days`}
                  haptic="selection"
                  onPress={() => setRange(r)}
                  style={[styles.rangeItem, range === r ? { backgroundColor: t.colors.inverse } : null]}
                >
                  <Text variant="caption" style={{ color: range === r ? t.colors.onInverse : t.colors.textMuted, fontFamily: t.font.family.semibold }}>
                    {r}D
                  </Text>
                </PressableScale>
              ))}
            </View>
          </View>
          <ScrubBars
            key={range}
            values={mins}
            labels={dates.map((d) => weekdayOf(d).slice(0, 1))}
            format={(v) => `${v} min`}
            a11yUnit="moving"
            height={150}
            barColor={t.colors.accent}
            dimColor="rgba(255,255,255,0.12)"
            labelColor={t.colors.textMuted}
            tipColor={t.colors.inverse}
            tipTextColor={t.colors.onInverse}
          />
        </Card>
      </Enter>

      <Enter index={1}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[4] }}>
          <View style={{ width: 88, height: 88, alignItems: 'center', justifyContent: 'center' }}>
            <BloomRings size={88} stroke={8} rings={[{ progress: j.streak.current / Math.max(7, j.streak.best), colors: [t.colors.accent, t.colors.accent] }]} />
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
              <Anim name="flame" width={30} height={38} />
            </View>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="overline" tone="subtle">
              Current streak
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
              <Text variant="metric" style={{ fontSize: 36, lineHeight: 40 }}>
                {j.streak.current}
              </Text>
              <Text variant="smallStrong" tone="subtle">
                {j.streak.current === 1 ? 'day' : 'days'} · best {j.streak.best}
              </Text>
            </View>
            <Text variant="caption" tone="subtle">
              {pluralize(j.streak.graceDaysLeft, 'grace day')} left. One missed day uses grace instead of resetting.
            </Text>
          </View>
        </Card>
      </Enter>

      {j.days?.length ? (
        <Enter index={2}>
          <Card>
            <Heatmap days={j.days} />
          </Card>
        </Enter>
      ) : null}

      {j.days?.length ? (
        <Enter index={2}>
          <Card>
            <WhatIf days={j.days} minutesGoal={me.health.minutesPerDay ?? 20} />
          </Card>
        </Enter>
      ) : null}

      <SectionHeader title="Clubs" action={{ label: 'Browse', onPress: () => router.push('/clubs') }} />
      {j.enrolments.length === 0 ? (
        <EmptyState icon="users" title="No active clubs" body="A free 40-day club helps you build consistency." action={{ label: 'Find a club', onPress: () => router.push('/clubs') }} />
      ) : (
        j.enrolments.map((e) => (
          <Card key={e.enrolmentId} onPress={() => router.push(`/enrolment/${e.enrolmentId}`)} accessibilityLabel={`${e.clubName}, day ${e.dayIndex} of 40`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[4] }}>
            <View style={{ width: 60, height: 60, alignItems: 'center', justifyContent: 'center' }}>
              <BloomRings size={60} stroke={6} rings={[{ progress: e.dayIndex / 40, colors: [t.colors.accent, t.colors.accent] }]} />
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
                <Text variant="metric" style={{ fontSize: 16, lineHeight: 18 }}>
                  {e.dayIndex}
                </Text>
              </View>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="bodyStrong">{e.clubName}</Text>
              <Text variant="caption" tone="subtle">
                Day {e.dayIndex} of 40{e.nextMilestone ? ` · next milestone day ${e.nextMilestone}` : ''}
              </Text>
            </View>
            <Icon name="chevronRight" size={18} color={t.colors.textSubtle} />
          </Card>
        ))
      )}

      {ownTab ? (
        <Card padded={false} style={{ paddingHorizontal: t.space[4], gap: 0 }}>
          <ListRow title="Settings" subtitle="Privacy, consents, body metrics" left={<Icon name="settings" size={20} color={t.colors.textMuted} />} onPress={() => router.push('/settings')} />
          <ListRow title="Expert requests" subtitle="Sessions you've asked experts for" left={<Icon name="shield" size={20} color={t.colors.textMuted} />} onPress={() => router.push('/experts/requests')} />
          <ListRow title="Proof of Movement" subtitle="How verified activities work" left={<Icon name="award" size={20} color={t.colors.textMuted} />} onPress={() => router.push('/settings/proof-of-movement')} />
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  range: { flexDirection: 'row', borderRadius: 18, padding: 3, gap: 2, borderWidth: StyleSheet.hairlineWidth },
  rangeItem: { height: 30, minWidth: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
});
