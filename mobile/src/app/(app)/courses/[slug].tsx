import { EQUIPMENT_LABEL, LANGUAGE_NAME, LEVEL_LABEL, type LessonRow } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Cover, FactPairs, INK, Pill, Section, StatGrid } from '@/components/activity/Parts';
import { PracticeShare } from '@/components/activity/PracticeShare';
import { minutesLine } from '@/components/activity/format';
import { PremiumSheet } from '@/components/clubs/PremiumSheet';
import { ProgressTrack } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { ACCENT, GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useCourse, useStartCourse } from '@/features/crafts/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** One lesson in order: done (a check), current (play), next, or locked. */
function LessonLine({ l, onPress }: { l: LessonRow; onPress: () => void }) {
  const t = useTheme();
  const done = l.state === 'done';
  const current = l.state === 'current';
  const locked = l.state === 'locked';
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`Lesson ${l.position}: ${l.title}, ${minutesLine(Math.round(l.durationSeconds / 60))}${done ? ', done' : current ? ', up next' : locked ? ', Premium' : ''}`}
      onPress={onPress}
      disabled={locked}
      scaleTo={0.985}
      haptic="light"
      style={{ minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 14 }}
    >
      <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: current ? ACCENT.ink : done ? 'transparent' : 'rgba(255,255,255,0.14)', backgroundColor: done ? TONE.reward.soft : 'transparent' }}>
        {done ? <Icon name="check" size={17} color={TONE.reward.ink} /> : current ? <Icon name="play" size={15} color={ACCENT.ink} filled /> : locked ? <Icon name="lock" size={15} color={INK.faint} /> : <Text style={{ fontSize: 14, fontFamily: t.font.family.metric, color: INK.muted }}>{l.position}</Text>}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: current ? t.font.family.semibold : t.font.family.medium, color: locked ? INK.muted : INK.title }}>
          {l.title}
        </Text>
        <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>
          {minutesLine(Math.round(l.durationSeconds / 60))}
          {l.kind === 'guided' ? ' · Sets and reps' : ' · Video'}
          {done ? ' · Done' : current ? ' · Up next' : ''}
        </Text>
      </View>
    </PressableScale>
  );
}

/** A course: the outcome, who teaches it, what you need, the lessons in order, and Start or Resume. */
export default function CourseScreen() {
  const t = useTheme();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const q = useCourse(slug);
  const start = useStartCourse(slug);
  const [premium, setPremium] = useState(false);
  const [share, setShare] = useState(false);
  const c = q.data;

  const open = (lessonId: string, kind: LessonRow['kind']) => router.push(kind === 'guided' ? `/workout/${lessonId}` : `/lessons/${lessonId}`);
  const go = () => {
    if (!c) return;
    if (c.locked) return setPremium(true);
    const next = c.lessonList.find((l) => l.id === c.nextLessonId) ?? c.lessonList[0];
    if (!next) return;
    if (c.progress) return open(next.id, next.kind);
    start.mutate(undefined, {
      onSuccess: (d) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        const first = d.lessonList.find((l) => l.id === d.nextLessonId) ?? d.lessonList[0];
        if (first) open(first.id, first.kind);
      },
      onError: (e) => Alert.alert("Couldn't start the course", errorMessage(e)),
    });
  };
  const tone = c?.craft === 'gym' ? 'move' : 'calm';
  const cta = !c ? '' : c.locked ? 'Start Premium (demo)' : !c.progress ? `Start ${c.title}` : c.progress.finished ? 'Repeat the course' : `Resume lesson ${c.progress.current}`;

  return (
    <FrostPage
      scene="activity"
      title={c?.craft === 'gym' ? 'GymCraft' : 'YogaCraft'}
      right={c ? <LiquidButton size={44} icon="share" accessibilityLabel={c.craft === 'gym' ? 'Share this routine' : 'Share this practice'} onPress={() => setShare(true)} /> : null}
      footer={c ? <NeuButton label={start.isPending ? 'Starting…' : cta} icon={c.locked ? 'lock' : 'play'} wellIcon height={56} disabled={start.isPending} onPress={go} /> : null}
      footerSpace={70}
      fallback="/"
      onRefresh={() => q.refetch()}
      contentStyle={{ gap: 34 }}
    >
      {q.isError && !c ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !c ? (
        <SkeletonOut style={{ gap: 34 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this course">
          <Skeleton height={270} radius={30} />
          <View style={{ gap: 12 }}>
            <Skeleton width="55%" height={20} />
            <Skeleton height={16} />
            <Skeleton width="80%" height={16} />
          </View>
          <View style={{ gap: 20 }}>
            {Array.from({ length: 4 }, (_, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Skeleton width={40} height={40} radius={20} />
                <Skeleton width="65%" height={18} />
              </View>
            ))}
          </View>
        </SkeletonOut>
      ) : (
        <>
          <Enter style={{ gap: 20 }}>
            <Cover uri={c.coverUrl} height={270} radius={30}>
              <View style={{ position: 'absolute', left: 18, top: 16, flexDirection: 'row', gap: 6 }}>
                <Pill onPhoto label={c.access === 'free' ? 'Free' : 'Premium'} icon={c.locked ? 'lock' : undefined} />
                {c.sample ? <Pill onPhoto label="Sample" /> : null}
              </View>
              <View style={{ position: 'absolute', left: 18, right: 18, bottom: 16, gap: 6 }}>
                <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 33, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
                  {c.title}
                </Text>
                <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>{c.goal ?? c.outcome}</Text>
              </View>
            </Cover>

            <View style={{ gap: 12, paddingHorizontal: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Avatar name={c.teacher.user.displayName} url={c.teacher.user.avatarUrl} size={46} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>
                    {c.teacher.user.displayName}
                  </Text>
                  <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>
                    {c.teacher.title}
                  </Text>
                </View>
              </View>
              <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>{c.summary}</Text>
              <StatGrid
                style={{ marginTop: 6 }}
                size={22}
                items={[
                  { value: String(c.lessons), label: c.lessons === 1 ? 'Lesson' : 'Lessons', icon: 'list', tone },
                  { value: String(c.lessonMinutes), unit: 'min', label: 'Each lesson', icon: 'clock', tone },
                ]}
              />
              <FactPairs
                items={[
                  { label: 'Level', value: LEVEL_LABEL[c.level] },
                  { label: 'Language', value: LANGUAGE_NAME[c.language] },
                  { label: 'You need', value: c.equipment.length ? c.equipment.map((e) => EQUIPMENT_LABEL[e]).join(', ') : EQUIPMENT_LABEL.none },
                ]}
              />
            </View>
          </Enter>

          {c.progress ? (
            <Enter index={1}>
              <GlassCard radius={28} tone={tone} style={{ padding: 20, gap: 14 }}>
                <Text style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>{c.progress.finished ? 'Course finished' : `You are on lesson ${c.progress.current}`}</Text>
                <ProgressTrack value={c.progress.done / Math.max(1, c.progress.total)} tone={tone} label="Lessons done" valueText={`${c.progress.done} of ${c.progress.total}`} />
              </GlassCard>
            </Enter>
          ) : null}

          <Enter index={2}>
            <Section title="Lessons" style={{ gap: 6 }}>
              <View>
                {c.lessonList.length ? (
                  c.lessonList.map((l, i) => (
                    <View key={l.id}>
                      {i ? <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', marginLeft: 54 }} /> : null}
                      <LessonLine l={l} onPress={() => (l.state === 'locked' ? setPremium(true) : open(l.id, l.kind))} />
                    </View>
                  ))
                ) : (
                  <Text style={{ paddingVertical: 12, fontSize: 15, lineHeight: 21, color: INK.muted }}>Lessons for this course are on their way.</Text>
                )}
              </View>
            </Section>
          </Enter>

          {c.challengeHint ? (
            <PressableScale accessibilityRole="button" accessibilityLabel={`Track a target in Challenges: ${c.challengeHint.goalLabel}`} onPress={() => router.push('/challenges/new')} haptic="light" scaleTo={0.985}>
              <GlassCard radius={24} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft }}>
                  <Icon name="target" size={19} color={TONE.reward.ink} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>Track the target in Challenges</Text>
                  <Text style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>GymCraft teaches the skill. A challenge tracks “{c.challengeHint.goalLabel}”.</Text>
                </View>
                <Icon name="chevronRight" size={16} color={INK.faint} />
              </GlassCard>
            </PressableScale>
          ) : null}

          <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 19, fontFamily: t.font.family.meta, color: INK.meta }}>{c.accessLine}. Your workout logs stay private unless you share them.</Text>

          <PremiumSheet visible={premium} onClose={() => setPremium(false)} reason="This course is part of Premium." onActive={() => setPremium(false)} />
          <PracticeShare visible={share} onClose={() => setShare(false)} type="course" id={c.id} title={c.title} />
        </>
      )}
    </FrostPage>
  );
}
