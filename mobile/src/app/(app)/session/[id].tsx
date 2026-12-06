import type { SessionStep } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { FactPairs, INK, Pill, StatGrid } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { usePlayer } from '@/features/move/playerStore';
import { useSession } from '@/features/move/queries';
import { formatDuration, humanize } from '@/lib/format';
import { sessionPhoto } from '@/lib/photos';
import { useTheme } from '@/theme';

const HAIRLINE = 'rgba(255,255,255,0.06)';

function stepMeta(step: SessionStep) {
  return [
    step.sets ? `${step.sets} sets` : null,
    step.reps ? `${step.reps} reps` : null,
    step.durationSeconds ? formatDuration(step.durationSeconds) : null,
    step.restSeconds ? `rest ${formatDuration(step.restSeconds)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** One step on the session timeline: a numbered dot, a connecting line and the instructions. */
function StepItem({ step, index, last, tone }: { step: SessionStep; index: number; last: boolean; tone: 'calm' | 'move' }) {
  const t = useTheme();
  const meta = stepMeta(step);
  const first = index === 0;
  return (
    <View style={{ flexDirection: 'row', gap: 14 }}>
      <View style={{ alignItems: 'center' }}>
        <View style={[styles.dot, { backgroundColor: first ? TONE[tone].soft : 'rgba(255,255,255,0.05)' }]}>
          <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: t.font.family.metric, color: first ? TONE[tone].ink : INK.body, fontVariant: ['tabular-nums'] }}>{index + 1}</Text>
        </View>
        {!last ? <View style={{ width: 2, flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', marginVertical: 4, borderRadius: 1 }} /> : null}
      </View>
      <View style={{ flex: 1, gap: 4, paddingTop: 5, paddingBottom: last ? 0 : 24 }}>
        <Text style={{ fontSize: 16, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>{step.title}</Text>
        {meta ? <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.body, fontVariant: ['tabular-nums'] }}>{meta}</Text> : null}
        <Text style={{ fontSize: 15, lineHeight: 22, color: INK.muted }}>{step.instructions}</Text>
        {step.modification ? (
          <Text style={{ marginTop: 2, fontSize: 14, lineHeight: 20, color: INK.meta }}>
            <Text style={{ fontFamily: t.font.family.semibold, color: INK.muted }}>Easier option: </Text>
            {step.modification}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** A guided session: what it is, who leads it, what you need, the steps in order, and Start. */
export default function SessionDetailScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useSession(id);
  const start = usePlayer((s) => s.start);
  const inProgress = usePlayer((s) => s.sessionId === id && !s.completedActivityId);
  const s = q.data;

  if (!s) {
    return (
      <FrostPage scene="activity" title="Session" fallback="/">
        {q.isLoading ? (
          <SkeletonOut style={{ gap: 20 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this session">
            <Skeleton height={270} radius={30} />
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Skeleton height={44} style={{ flex: 1 }} />
              <Skeleton height={44} style={{ flex: 1 }} />
              <Skeleton height={44} style={{ flex: 1 }} />
            </View>
            <Skeleton width={110} height={22} style={{ marginTop: 14 }} />
            {Array.from({ length: 3 }, (_, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 14 }}>
                <Skeleton width={32} height={32} radius={16} />
                <View style={{ flex: 1, gap: 8 }}>
                  <Skeleton width="55%" height={18} />
                  <Skeleton height={14} />
                </View>
              </View>
            ))}
          </SkeletonOut>
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        )}
      </FrostPage>
    );
  }

  const yoga = s.kind === 'yoga';
  const tone = yoga ? 'calm' : 'move';
  const brand = yoga ? 'YogaCraft' : 'GymCraft';
  const equipment = s.equipment.length === 0 ? 'No equipment' : s.equipment.map(humanize).join(', ');
  const noSteps = s.steps.length === 0;

  return (
    <FrostPage
      scene="activity"
      title={brand}
      fallback="/"
      onRefresh={() => q.refetch()}
      contentStyle={{ gap: 34 }}
      footerSpace={70}
      footer={
        <NeuButton
          label={noSteps ? 'No steps yet' : inProgress ? 'Continue session' : 'Start session'}
          icon="play"
          wellIcon
          height={56}
          disabled={noSteps}
          onPress={() => {
            start(s);
            router.push('/move/player');
          }}
        />
      }
    >
      <Enter>
        <View style={{ gap: 22 }}>
          <View style={styles.cover}>
            <Image source={s.coverUrl ? { uri: s.coverUrl } : sessionPhoto(s.kind, s.focus, s.id)} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} accessible={false} />
            <LinearGradient colors={['rgba(14,15,18,0.1)', 'rgba(14,15,18,0.25)', 'rgba(14,15,18,0.9)']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 16 }}>
              {s.focus.slice(0, 3).map((f) => (
                <Pill key={f} onPhoto label={humanize(f)} />
              ))}
              {s.isDemo ? <Pill onPhoto label="Sample" /> : null}
            </View>
            <View style={{ flex: 1 }} />
            <View style={{ padding: 18, gap: 6 }}>
              <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 33, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
                {s.title}
              </Text>
              <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>{s.summary}</Text>
            </View>
          </View>

          <View style={{ gap: 12, paddingHorizontal: 2 }}>
            <StatGrid
              size={22}
              items={[
                { value: String(s.durationMinutes), unit: 'min', label: 'Time', icon: 'clock', tone },
                { value: String(s.steps.length), label: s.steps.length === 1 ? 'Step' : 'Steps', icon: 'list', tone },
              ]}
            />
            <FactPairs
              items={[
                { label: 'Level', value: humanize(s.level) },
                { label: 'You need', value: equipment },
              ]}
            />
          </View>

          {s.instructor ? (
            <PressableScale
              accessibilityRole="button"
              onPress={() => router.push(`/users/${s.instructor!.handle}`)}
              accessibilityLabel={`Instructor ${s.instructor.displayName}${s.instructor.isVerifiedExpert ? ', verified expert' : ''}`}
              accessibilityHint="Opens their profile"
              scaleTo={0.985}
              haptic="light"
              style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 2, borderTopWidth: 1, borderTopColor: HAIRLINE }}
            >
              <Avatar name={s.instructor.displayName} url={s.instructor.avatarUrl} size={46} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>
                    {s.instructor.displayName}
                  </Text>
                  {s.instructor.isVerifiedExpert ? <Icon name="shield" size={14} color={TONE.social.ink} filled /> : null}
                </View>
                <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>{s.instructor.isVerifiedExpert ? 'Instructor · Verified expert' : 'Instructor'}</Text>
              </View>
              <Icon name="chevronRight" size={18} color={INK.faint} />
            </PressableScale>
          ) : null}
        </View>
      </Enter>

      {s.goal || s.prerequisites ? (
        <Enter index={1}>
          <View style={{ gap: 18, paddingHorizontal: 2 }}>
            {s.goal ? (
              <View style={{ gap: 6 }}>
                <SectionLabel title="Goal" />
                <Text style={{ fontSize: 16, lineHeight: 23, color: INK.body }}>{s.goal}</Text>
              </View>
            ) : null}
            {s.prerequisites ? (
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Icon name="alert" size={18} color={t.colors.warning} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>Before you start</Text>
                  <Text style={{ fontSize: 15, lineHeight: 22, color: INK.muted }}>{s.prerequisites}</Text>
                </View>
              </View>
            ) : null}
          </View>
        </Enter>
      ) : null}

      <Enter index={2}>
        <View style={{ gap: 16, paddingHorizontal: 2 }}>
          <SectionLabel title="Steps" right={noSteps ? undefined : String(s.steps.length)} />
          {noSteps ? (
            <Text style={{ fontSize: 15, lineHeight: 21, color: INK.muted }}>This session has no steps yet, so it can&apos;t be started.</Text>
          ) : (
            <View>
              {s.steps.map((step, i) => (
                <StepItem key={`${i}-${step.title}`} step={step} index={i} last={i === s.steps.length - 1} tone={tone} />
              ))}
            </View>
          )}
        </View>
      </Enter>
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  cover: { height: 270, borderRadius: 30, overflow: 'hidden', backgroundColor: '#1C1E23' },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
