import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { useEnrolmentToday } from '@/features/community/queries';
import { useJourney, useMeData, useToday } from '@/features/me/queries';
import { useDay } from '@/features/track/queries';
import { errorMessage } from '@/lib/api';
import { formatKcal, pluralize } from '@/lib/format';
import { useTheme } from '@/theme';

import { ACCENT } from './frost/Matte';
import { Icon, type IconName } from './Icon';
import { AnimatedNumber, Badge, Button, Card, PressableScale, ProgressBar, Rings, Skeleton, Text } from './ui';

/** Default daily water goal when the member has not set one. Shown as "default". */
const DEFAULT_WATER_ML = 2000;

/** The three rings in one colour family: the accent, a deeper accent and a soft white. The bars beside each row are their legend. */
const RING = { move: ACCENT.ink, water: '#5C80B8', club: 'rgba(238,243,249,0.55)' } as const;

function Metric({
  color,
  label,
  value,
  goal,
  unit,
  onPress,
  decimals = 0,
}: {
  color: string;
  label: string;
  value: number;
  goal: string;
  unit: string;
  onPress: () => void;
  decimals?: number;
}) {
  const t = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value.toFixed(decimals)} ${unit}, ${goal}`}
      onPress={onPress}
      haptic="light"
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: 44 }}
    >
      <View style={{ width: 8, height: 30, borderRadius: 4, backgroundColor: color }} />
      <View style={{ flex: 1 }}>
        <Text variant="overline" tone="subtle">
          {label}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
          <AnimatedNumber value={value} format={(n) => n.toFixed(decimals)} variant="metric" style={{ fontSize: 22, lineHeight: 25 }} />
          <Text variant="caption" tone="subtle">
            {unit} · {goal}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}

function Line({ icon, text, onPress }: { icon: IconName; text: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={text}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: 44 }}
    >
      <Icon name={icon} size={18} color={t.colors.textMuted} />
      <Text variant="smallStrong" style={{ flex: 1 }}>
        {text}
      </Text>
      <Icon name="chevronRight" size={16} color={t.colors.textSubtle} />
    </PressableScale>
  );
}

/** The Home hero: today's rings, streak and club progress. */
export function TodayCard() {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const { today } = useToday();
  const journey = useJourney();
  const enrolmentId = journey.data?.enrolments[0]?.enrolmentId;
  const enrolment = useEnrolmentToday(enrolmentId);
  const day = useDay(today);

  if (journey.isLoading || day.isLoading) {
    return (
      <Card variant="hero">
        <View style={{ flexDirection: 'row', gap: t.space[4], alignItems: 'center' }}>
          <Skeleton width={132} height={132} radius={66} />
          <View style={{ flex: 1, gap: t.space[3] }}>
            <Skeleton width="70%" height={26} />
            <Skeleton width="60%" height={26} />
            <Skeleton width="50%" height={26} />
          </View>
        </View>
      </Card>
    );
  }

  if (day.isError) {
    return (
      <Card variant="hero">
        <Text variant="smallStrong" tone="danger">
          {errorMessage(day.error)}
        </Text>
        <Button label="Try again" size="sm" variant="outline" onPress={() => void day.refetch()} />
      </Card>
    );
  }

  const moveGoal = me.health.minutesPerDay ?? 20;
  const moved = day.data?.activity.movingMinutes ?? 0;
  const waterTarget = day.data?.targets.find((x) => x.metric === 'water_ml');
  const waterGoal = waterTarget?.value ?? DEFAULT_WATER_ML;
  const water = day.data?.water.totalMl ?? 0;
  const tasks = enrolment.data?.tasks ?? [];
  const tasksDone = tasks.filter((x) => x.done).length;
  const streak = journey.data?.streak;

  return (
    <Card variant="hero" style={{ gap: t.space[4] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text variant="overline" style={{ color: '#A3AEBD' }}>
            Today
          </Text>
          <Text variant="heading" accessibilityRole="header">
            {moved >= moveGoal ? 'Goal reached. Nice work.' : moved > 0 ? 'Keep it moving' : 'Your first move awaits'}
          </Text>
        </View>
        {streak && streak.current > 0 ? (
          <View
            accessible
            accessibilityLabel={`Streak ${streak.current} days, ${streak.graceDaysLeft} grace days left`}
            style={{ alignItems: 'center', backgroundColor: t.colors.surfaceRaised, borderRadius: t.radius.md, paddingHorizontal: t.space[3], paddingVertical: t.space[1] }}
          >
            <Icon name="flame" size={18} color="#FF7A45" filled />
            <Text variant="metric" style={{ fontSize: 19, lineHeight: 21 }}>
              {streak.current}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[4] }}>
        <Rings
          size={132}
          stroke={11}
          accessibilityLabel={`Moved ${moved} of ${moveGoal} minutes. Water ${water} of ${waterGoal} millilitres.${enrolment.data ? ` Club tasks ${tasksDone} of ${tasks.length}.` : ''}`}
          rings={[
            { progress: moved / moveGoal, color: RING.move },
            { progress: water / waterGoal, color: RING.water },
            ...(enrolment.data ? [{ progress: tasks.length ? tasksDone / tasks.length : 0, color: RING.club }] : []),
          ]}
        >
          <Icon name="zap" size={26} color={ACCENT.ink} filled />
        </Rings>
        <View style={{ flex: 1, gap: t.space[1] }}>
          <Metric color={RING.move} label="Move" value={moved} unit="min" goal={`goal ${moveGoal}`} onPress={() => router.push('/record')} />
          <Metric
            color={RING.water}
            label="Water"
            value={water / 1000}
            decimals={1}
            unit="L"
            goal={waterTarget ? `goal ${waterGoal / 1000}` : `default ${waterGoal / 1000}`}
            onPress={() => router.push('/track')}
          />
          {enrolment.data ? (
            <Metric
              color={RING.club}
              label="Club tasks"
              value={tasksDone}
              unit={`of ${tasks.length}`}
              goal={`day ${enrolment.data.dayIndex}`}
              onPress={() => router.push(`/enrolment/${enrolment.data.enrolmentId}`)}
            />
          ) : null}
        </View>
      </View>

      {enrolment.data ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`${enrolment.data.club.name}, day ${enrolment.data.dayIndex} of ${enrolment.data.durationDays}`}
          onPress={() => router.push(`/enrolment/${enrolment.data.enrolmentId}`)}
          style={{ gap: t.space[2] }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text variant="smallStrong" style={{ flex: 1 }} numberOfLines={1}>
              {enrolment.data.club.name}
            </Text>
            <Text variant="smallStrong" tone="muted">
              Day {enrolment.data.dayIndex}/{enrolment.data.durationDays}
            </Text>
          </View>
          <ProgressBar value={enrolment.data.dayIndex} max={enrolment.data.durationDays} label="Club progress" height={6} />
        </PressableScale>
      ) : enrolment.isError ? (
        <Text variant="small" tone="danger">
          Club: {errorMessage(enrolment.error)}
        </Text>
      ) : !enrolmentId ? (
        <Line icon="users" text="Join a free 40-day club" onPress={() => router.push('/clubs')} />
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <Badge label={day.data?.food.isEmpty ? 'Food: nothing logged yet' : `Food ${formatKcal(day.data?.food.totals.kcal ?? 0)}`} icon="track" />
        {day.data && day.data.activity.items.length > 0 ? <Badge label={pluralize(day.data.activity.items.length, 'activity', 'activities')} icon="move" /> : null}
      </View>
    </Card>
  );
}
