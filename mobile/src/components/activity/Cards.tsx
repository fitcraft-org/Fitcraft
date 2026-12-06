import { LEVEL_LABEL, type ContinuePractice, type CourseCard, type NextWorkout } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { PressableScale, Text } from '@/components/ui';
import { useUnits } from '@/features/me/queries';
import { formatWeight } from '@/lib/format';
import { useTheme } from '@/theme';

import { Cover, Facts, INK, Pill, PressCard, ProgressLine } from './Parts';
import { minutesLine } from './format';

/** "42:10". */
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** A course in the two-column grid: cover, title, level, lessons and access. */
export function CourseTile({ c }: { c: CourseCard }) {
  const t = useTheme();
  const router = useRouter();
  const share = c.progress ? c.progress.done / Math.max(1, c.progress.total) : 0;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${c.title}. ${LEVEL_LABEL[c.level]}, ${c.lessons} lessons, ${c.access === 'free' ? 'free' : 'Premium'}${c.progress ? `, ${c.progress.done} of ${c.progress.total} done` : ''}`}
      onPress={() => router.push(`/courses/${c.slug}`)}
      scaleTo={0.97}
      haptic="light"
      style={{ flex: 1 }}
    >
      <Cover uri={c.coverUrl} height={176} radius={22}>
        <View style={{ position: 'absolute', left: 12, right: 12, top: 12, flexDirection: 'row', justifyContent: 'space-between' }}>
          <Pill onPhoto label={c.access === 'free' ? 'Free' : 'Premium'} icon={c.locked ? 'lock' : undefined} />
        </View>
        <View style={{ position: 'absolute', left: 12, right: 12, bottom: 12, gap: 4 }}>
          <Text numberOfLines={2} style={{ fontSize: 15, lineHeight: 19, fontFamily: t.font.family.semibold, color: INK.title }}>
            {c.title}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.body }}>
            {c.progress ? (c.progress.finished ? 'Finished' : `Lesson ${c.progress.current} of ${c.progress.total}`) : `${c.lessons} lessons · ${LEVEL_LABEL[c.level]}`}
          </Text>
          {c.progress && !c.progress.finished ? <ProgressLine share={share} height={3} tone={c.craft === 'yoga' ? 'calm' : 'move'} style={{ marginTop: 4 }} /> : null}
        </View>
      </Cover>
    </PressableScale>
  );
}

/** Courses two by two. */
export function CourseGrid({ courses }: { courses: CourseCard[] }) {
  const rows: CourseCard[][] = [];
  for (let i = 0; i < courses.length; i += 2) rows.push(courses.slice(i, i + 2));
  return (
    <View style={{ gap: 12 }}>
      {rows.map((r) => (
        <View key={r[0]!.id} style={{ flexDirection: 'row', gap: 12 }}>
          {r.map((c) => (
            <CourseTile key={c.id} c={c} />
          ))}
          {r.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ))}
    </View>
  );
}

/** YogaCraft "Continue your practice": start, resume at the saved moment, or repeat / next after finishing. */
export function ContinueCard({ p }: { p: ContinuePractice }) {
  const t = useTheme();
  const router = useRouter();
  const { course, lesson } = p;
  const resumeShare = lesson.durationSeconds ? lesson.resumeAtSeconds / lesson.durationSeconds : 0;
  const open = (id: string, from?: 'start') => router.push({ pathname: '/lessons/[id]', params: from ? { id, from } : { id } });
  return (
    <PressCard onPress={() => open(lesson.id)} label={`${lesson.title}, ${course.title}, lesson ${lesson.position} of ${lesson.total}`} hint="Opens the lesson" style={{ padding: 8, gap: 0 }} radius={30} tone="calm">
      <Cover uri={lesson.posterUrl ?? course.coverUrl} height={190} radius={22}>
        <View style={{ position: 'absolute', left: 16, right: 16, bottom: 14, gap: 4 }}>
          <Text numberOfLines={1} style={{ fontSize: 22, lineHeight: 27, fontFamily: t.font.family.semibold, color: INK.title }}>
            {lesson.title}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.body }}>
            {course.title} · Lesson {lesson.position} of {lesson.total} · {minutesLine(Math.round(lesson.durationSeconds / 60))}
          </Text>
          {p.kind === 'resume' && lesson.resumeAtSeconds > 0 ? <ProgressLine share={resumeShare} height={3} tone="calm" style={{ marginTop: 6 }} /> : null}
        </View>
      </Cover>
      <View style={{ padding: 8, paddingTop: 12, gap: 10 }}>
        {p.kind === 'finished' ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NeuButton label="Repeat practice" icon="refresh" height={48} onPress={() => open(lesson.id, 'start')} style={{ flex: 1 }} />
            {p.nextLesson ? <NeuButton label="Next lesson" icon="play" wellIcon height={48} onPress={() => open(p.nextLesson!.id)} style={{ flex: 1 }} /> : null}
          </View>
        ) : (
          <NeuButton
            label={p.kind === 'start' ? `Start ${course.title}` : lesson.resumeAtSeconds > 0 ? `Resume at ${mmss(lesson.resumeAtSeconds)}` : 'Start lesson'}
            icon="play"
            wellIcon
            height={52}
            onPress={() => open(lesson.id)}
          />
        )}
      </View>
    </PressCard>
  );
}

/** GymCraft "Your next workout": the next exercise and the last set you logged for it. */
export function NextWorkoutCard({ w }: { w: NextWorkout }) {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const last = w.lastSet;
  const lastLine = last
    ? `Last session · ${[last.weightKg != null ? formatWeight(last.weightKg, units) : null, last.reps != null ? `${last.reps} reps` : null, last.durationSeconds != null ? `${last.durationSeconds} s` : null].filter(Boolean).join(' × ')}`
    : w.kind === 'start'
      ? `${w.course.title} · Lesson 1 of ${w.lesson.total}`
      : 'First time on this one: start light';
  return (
    <PressCard onPress={() => router.push(`/workout/${w.lesson.id}`)} label={`${w.exercise.name}. ${lastLine}`} hint="Opens the workout" style={{ padding: 8 }} radius={30} tone="move">
      <Cover uri={w.exercise.posterUrl ?? w.course.coverUrl} height={190} radius={22}>
        <View style={{ position: 'absolute', left: 16, right: 16, bottom: 14, gap: 4 }}>
          <Text numberOfLines={1} style={{ fontSize: 22, lineHeight: 27, fontFamily: t.font.family.semibold, color: INK.title }}>
            {w.exercise.name}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.body, fontVariant: ['tabular-nums'] }}>
            {lastLine}
          </Text>
        </View>
      </Cover>
      <View style={{ padding: 8, paddingTop: 12, flexDirection: 'row', gap: 10 }}>
        <NeuButton label="Start" icon="play" wellIcon height={52} onPress={() => router.push(`/workout/${w.lesson.id}`)} style={{ flex: 1 }} />
        <NeuButton label="Watch form" icon="play" height={52} onPress={() => router.push({ pathname: '/exercises/[slug]', params: { slug: w.exercise.slug, lessonId: w.lesson.id } })} style={{ flex: 1 }} />
      </View>
    </PressCard>
  );
}

/** YogaCraft "Adjust today's practice": opens the matcher. */
export function AdjustCard({ summary, onPress }: { summary: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressCard onPress={onPress} label="Adjust today's practice" hint="FitCraft Intelligence finds a teacher-made session that fits your time, place, equipment and language" style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.calm.soft }}>
        <Icon name="sparkle" size={19} color={TONE.calm.ink} filled />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>Adjust today&apos;s practice</Text>
        <Facts items={[summary]} />
      </View>
      <Icon name="chevronRight" size={18} color={INK.faint} />
    </PressCard>
  );
}

/** What Free and Premium each include, as two short labelled lines instead of a paragraph. */
export function AccessNote({ free, premium }: { free: string; premium: string }) {
  const t = useTheme();
  const rows = [
    { label: 'Free', text: free, icon: undefined },
    { label: 'Premium', text: premium, icon: 'lock' as const },
  ];
  return (
    <View style={{ gap: 10, marginHorizontal: 2 }}>
      {rows.map((r) => (
        <View key={r.label} accessible accessibilityLabel={`${r.label}: ${r.text}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <View style={{ width: 92 }}>
            <Pill label={r.label} icon={r.icon} />
          </View>
          <Text style={{ flex: 1, paddingTop: 3, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted }}>{r.text}</Text>
        </View>
      ))}
    </View>
  );
}

/** First visit to a craft with no courses yet loaded: one quiet line. */
export function QuietLine({ text }: { text: string }) {
  const t = useTheme();
  return <Text style={{ marginHorizontal: 2, fontSize: 15, lineHeight: 21, fontFamily: t.font.family.regular, color: INK.muted }}>{text}</Text>;
}
