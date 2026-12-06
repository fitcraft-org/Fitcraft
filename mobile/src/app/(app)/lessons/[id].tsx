import { LESSON_DONE_SHARE, type LessonDetail } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { Anim } from '@/components/Anim';
import { Cover, INK, Pill, Section } from '@/components/activity/Parts';
import { PracticeShare } from '@/components/activity/PracticeShare';
import { minutesLine } from '@/components/activity/format';
import { PremiumSheet } from '@/components/clubs/PremiumSheet';
import { FrostPage } from '@/components/frost/FrostPage';
import { ClockPlayer, mmss } from '@/components/media/ClockPlayer';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useCompleteLesson, useLesson, useLessonPositionSaver } from '@/features/crafts/queries';
import { errorMessage } from '@/lib/api';
import { newIdempotencyKey } from '@/lib/idempotency';
import { deviceTimeZone } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';


/** The finish moment: confetti, a success buzz, and what next. */
function Finished({ lesson, adjusted, onRepeat, onNext, onShare, onDone }: { lesson: LessonDetail; adjusted: boolean; onRepeat: () => void; onNext: () => void; onShare: () => void; onDone: () => void }) {
  const t = useTheme();
  return (
    <Animated.View entering={FadeIn.duration(260).reduceMotion(ReduceMotion.System)}>
      <GlassCard radius={32} tone="reward" style={{ padding: 24, gap: 16, alignItems: 'center' }}>
        <Anim name="celebrate" width={120} loop={false} />
        <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 33, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: INK.title, textAlign: 'center' }}>
          Practice saved
        </Text>
        <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body, textAlign: 'center' }}>
          {adjusted ? 'A shorter practice: your course stays where it was.' : `Lesson ${lesson.position} of ${lesson.total} of ${lesson.course.title} is done.`} Only you see it unless you share it.
        </Text>
        <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 4 }}>
          {lesson.nextLesson && !adjusted ? <NeuButton label={`Next lesson: ${lesson.nextLesson.title}`} icon="play" wellIcon height={54} onPress={onNext} /> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NeuButton label="Repeat practice" icon="refresh" height={48} onPress={onRepeat} style={{ flex: 1 }} />
            <NeuButton label="Share" icon="share" height={48} onPress={onShare} style={{ flex: 1 }} />
          </View>
          <NeuButton label="Done" height={48} onPress={onDone} />
        </View>
      </GlassCard>
    </Animated.View>
  );
}

/**
 * A YogaCraft lesson: the teacher's video, resuming where you left off,
 * chapters to jump between, and a finish moment. An adjusted (shorter)
 * practice is saved but never moves your course position.
 */
export default function LessonScreen() {
  const t = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; adjusted?: string; from?: string }>();
  const adjusted = params.adjusted === '1';
  const q = useLesson(params.id);
  const save = useLessonPositionSaver(adjusted ? '' : params.id);
  const complete = useCompleteLesson(params.id);
  const [premium, setPremium] = useState(false);
  const [share, setShare] = useState(false);
  const [done, setDone] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  const [begun, setBegun] = useState(false);
  const openedAt = useNow();
  const started = useRef<Date | null>(null);
  const watched = useRef({ secs: 0, last: 0 });
  // One key per finish, reused on a retry so the practice is never saved twice.
  const key = useRef<string | null>(null);
  const l = q.data;

  // Keep the last known position so leaving the screen saves it.
  const lastTime = useRef(0);
  useEffect(() => () => save(lastTime.current, true), [save]);

  if (l?.kind === 'guided') return <Redirect href={{ pathname: '/workout/[lessonId]', params: { lessonId: l.id, ...(adjusted ? { adjusted: '1' } : {}) } }} />;

  const startAt = !l || adjusted || params.from === 'start' ? 0 : l.resumeAtSeconds;

  const onTime = (s: number) => {
    lastTime.current = s;
    if (!started.current) {
      started.current = new Date();
      setBegun(true);
    }
    if (s > watched.current.last && s - watched.current.last < 3) watched.current.secs += s - watched.current.last;
    watched.current.last = s;
    if (l && s >= l.durationSeconds * LESSON_DONE_SHARE) setAtEnd(true);
    save(s);
  };

  const finish = () => {
    if (!l) return;
    const since = started.current?.getTime() ?? openedAt;
    const elapsed = Math.max(30, Math.round(watched.current.secs || (Date.now() - since) / 1000));
    key.current ??= newIdempotencyKey();
    complete.mutate(
      {
        idempotencyKey: key.current,
        startedAt: new Date(since).toISOString(),
        timeZone: deviceTimeZone(),
        elapsedSeconds: Math.min(elapsed, 6 * 3600),
        adjusted,
        sets: [],
        visibility: 'only_me',
      },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
          setDone(true);
        },
        onError: (e) => Alert.alert("Couldn't save the practice", errorMessage(e)),
      },
    );
  };

  return (
    <FrostPage
      scene="activity"
      title={l ? `Lesson ${l.position} of ${l.total}` : 'Lesson'}
      fallback="/"
      footer={
        l && !l.locked && !done ? (
          <NeuButton
            label={complete.isPending ? 'Saving…' : atEnd ? 'Finish practice' : 'Finish now'}
            icon="check"
            wellIcon
            height={54}
            disabled={complete.isPending || (!begun && !!l.videoUrl)}
            onPress={finish}
          />
        ) : null
      }
      footerSpace={70}
    >
      {q.isError && !l ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !l ? (
        <SkeletonOut style={{ gap: 20 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this lesson">
          <View style={{ gap: 10, paddingHorizontal: 2 }}>
            <Skeleton width="70%" height={28} />
            <Skeleton width="50%" height={16} />
          </View>
          <Skeleton height={220} radius={26} />
          <Skeleton height={16} />
          <Skeleton width="80%" height={16} />
        </SkeletonOut>
      ) : done ? (
        <Finished
          lesson={l}
          adjusted={adjusted}
          onRepeat={() => router.replace({ pathname: '/lessons/[id]', params: { id: l.id, from: 'start' } })}
          onNext={() => l.nextLesson && router.replace({ pathname: '/lessons/[id]', params: { id: l.nextLesson.id } })}
          onShare={() => setShare(true)}
          onDone={() => router.back()}
        />
      ) : (
        <>
          <Enter style={{ gap: 8, paddingHorizontal: 2 }}>
            <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 33, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
              {l.title}
            </Text>
            <Text style={{ fontSize: 14, lineHeight: 19, color: INK.meta }}>
              {l.course.title} · {l.course.teacher.user.displayName} · {minutesLine(Math.round(l.durationSeconds / 60))}
            </Text>
            {l.summary ? <Text style={{ marginTop: 2, fontSize: 15, lineHeight: 22, color: INK.body }}>{l.summary}</Text> : null}
            {adjusted ? <Pill label="Adjusted practice · your course stays put" icon="sparkle" /> : null}
            {!adjusted && startAt > 0 && l.videoUrl ? <Pill label={`Resuming at ${mmss(startAt)}`} icon="play" /> : null}
          </Enter>

          {l.locked ? (
            <Cover uri={l.posterUrl} height={220} radius={26}>
              <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', gap: 12 }]}>
                <Icon name="lock" size={26} color={INK.title} />
                <NeuButton label="Start Premium (demo)" icon="diamond" height={48} onPress={() => setPremium(true)} />
              </View>
            </Cover>
          ) : l.videoUrl ? (
            <ClockPlayer videoUrl={l.videoUrl} durationSeconds={l.durationSeconds} chapters={l.chapters} startAt={startAt} posterUrl={l.posterUrl} onTime={onTime} onPlayingChange={(p, at) => (p ? undefined : save(at, true))} onEnd={() => setAtEnd(true)} />
          ) : (
            <>
              <Cover uri={l.posterUrl} height={220} radius={26}>
                <View style={{ position: 'absolute', left: 16, right: 16, bottom: 14 }}>
                  <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>The video for this lesson is on its way. Follow the steps below at your own pace, then finish.</Text>
                </View>
              </Cover>
              {l.chapters.length ? (
                <Section title="Steps" style={{ marginTop: 14, gap: 6 }}>
                  <View>
                    {l.chapters.map((c, i) => (
                      <View key={c.atSeconds} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderTopColor: 'rgba(255,255,255,0.06)' }}>
                        <Text style={{ width: 26, fontSize: 15, fontFamily: t.font.family.metric, color: INK.meta }}>{i + 1}</Text>
                        <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: INK.body }}>{c.title}</Text>
                      </View>
                    ))}
                  </View>
                </Section>
              ) : null}
            </>
          )}

          <PremiumSheet visible={premium} onClose={() => setPremium(false)} reason="This lesson is part of Premium." onActive={() => setPremium(false)} />
        </>
      )}
      {l ? <PracticeShare visible={share} onClose={() => setShare(false)} type="lesson" id={l.id} title={l.title} /> : null}
    </FrostPage>
  );
}
