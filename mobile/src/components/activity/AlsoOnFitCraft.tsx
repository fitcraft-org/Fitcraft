import { CRAFT_LABEL, type Craft, type CraftHome, type Units } from '@fitcraft/shared';
import { View } from 'react-native';

import { CARD_HAIRLINE, CardWell } from '@/components/frost/CardParts';
import { GlassCard, type Tone } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { PressableScale, Skeleton, Text } from '@/components/ui';
import { useCraftHome } from '@/features/crafts/queries';
import { useUnits } from '@/features/me/queries';
import { formatWeight } from '@/lib/format';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

import { startsLine } from './format';
import { INK, LiveMark, ProgressLine } from './Parts';

const LOOK: Record<Craft, { icon: 'lotus' | 'dumbbell'; tone: Tone }> = {
  yoga: { icon: 'lotus', tone: 'calm' },
  gym: { icon: 'dumbbell', tone: 'move' },
};

/** What a craft has for you right now: your next step and where it sits, how far through the course you are, and the next live class. */
export interface CraftSummary {
  /** "Continue Standing poses", "Next: Dumbbell row", "Start Yoga Foundations". */
  next: string | null;
  /** The facts under it: "Yoga Foundations · Lesson 2 of 5", "Last time 8 kg × 10 reps · Lesson 2 of 5". */
  step: string | null;
  /** Share of the course done, 0 to 1, with the words for it. */
  course: { share: number; spoken: string } | null;
  live: { on: boolean; text: string } | null;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const lessonsLine = (c: { lessons: number; lessonMinutes: number }) => `${c.lessons} lessons of ${c.lessonMinutes}\u00A0min`;
/** "Lesson 2 of 5", kept on one line when the facts wrap. */
const lessonOf = (position: number, total: number) => `Lesson\u00A0${position}\u00A0of\u00A0${total}`;

export function craftSummary(h: CraftHome, now: number, units: Units): CraftSummary {
  let next: string | null = null;
  let step: string | null = null;
  let progress: { done: number; total: number; title: string } | null = null;

  if (h.craft === 'yoga' && h.continue) {
    const { kind, course, lesson, nextLesson } = h.continue;
    if (kind === 'resume') {
      next = `Continue ${lesson.title}`;
      step = `${course.title} · ${lessonOf(lesson.position, lesson.total)}`;
    } else if (kind === 'finished') {
      next = nextLesson ? `Up next: ${nextLesson.title}` : `You finished ${course.title}`;
      step = nextLesson ? `${course.title} · ${lessonOf(Math.min(lesson.total, lesson.position + 1), lesson.total)}` : `All ${lesson.total} lessons done`;
    } else {
      next = `Start ${course.title}`;
      step = lessonsLine(course);
    }
    if (course.progress) progress = { ...course.progress, title: course.title };
  } else if (h.craft === 'gym' && h.nextWorkout) {
    const { kind, course, lesson, exercise, lastSet: last } = h.nextWorkout;
    if (kind === 'start') {
      next = `Start ${course.title}`;
      step = lessonsLine(course);
    } else {
      const set = last ? [last.weightKg != null ? formatWeight(last.weightKg, units) : null, last.reps != null ? `${last.reps} reps` : null, last.durationSeconds != null ? `${last.durationSeconds} s` : null].filter(Boolean).join(' × ') : '';
      next = `Next: ${exercise.name}`;
      step = [set ? `Last time ${set}` : null, lessonOf(lesson.position, lesson.total)].filter(Boolean).join(' · ');
    }
    if (course.progress) progress = { ...course.progress, title: course.title };
  } else {
    // No practice yet: the course you're part-way through, else the first one to start.
    const going = h.courses.find((c) => c.progress && !c.progress.finished && c.progress.done > 0);
    const first = h.courses.find((c) => !c.locked) ?? h.courses[0];
    if (going?.progress) {
      next = `Continue ${going.title}`;
      step = `${going.progress.done} of ${going.progress.total} lessons done`;
      progress = { ...going.progress, title: going.title };
    } else if (first) {
      next = `Start ${first.title}`;
      step = lessonsLine(first);
    }
  }

  let live: CraftSummary['live'] = null;
  const l = h.live;
  if (l && l.state === 'live') live = { on: true, text: l.title };
  else if (l && l.state === 'open') live = { on: false, text: `Join opens now · ${l.title}` };
  else if (l && l.state === 'upcoming') live = { on: false, text: `Next class ${lowerFirst(startsLine(l.startsAt, now))} · ${l.title}` };

  const course = progress && progress.total > 0 && progress.done > 0 ? { share: progress.done / progress.total, spoken: `${progress.title}: ${progress.done} of ${progress.total} lessons done` } : null;
  return { next, step, course, live };
}

/** One craft as a row: its mark and name, then what's next for you, your course progress and the next live class. */
function CraftRow({ craft, onOpen }: { craft: Craft; onOpen: (c: Craft) => void }) {
  const t = useTheme();
  const units = useUnits();
  const now = useNow(60_000);
  const home = useCraftHome(craft);
  const look = LOOK[craft];
  const s = home.data ? craftSummary(home.data, now, units) : null;
  const spoken = s ? [s.next, s.step, s.course?.spoken, s.live ? (s.live.on ? `Live now: ${s.live.text}` : s.live.text) : null].filter(Boolean).join('. ') : home.isError ? "Couldn't load right now" : 'Loading';
  const meta = { fontSize: 13, lineHeight: 18, fontFamily: t.font.family.meta } as const;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${CRAFT_LABEL[craft]}. ${spoken}`}
      accessibilityHint={`Opens ${CRAFT_LABEL[craft]}`}
      onPress={() => onOpen(craft)}
      scaleTo={0.985}
      haptic="light"
      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingVertical: 16 }}
    >
      <CardWell icon={look.icon} tone={look.tone} size={44} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>{CRAFT_LABEL[craft]}</Text>
        {home.isLoading ? (
          <View style={{ gap: 8, paddingTop: 4 }}>
            <Skeleton height={13} width="86%" radius={6} />
            <Skeleton height={13} width="60%" radius={6} />
          </View>
        ) : !s ? (
          <Text style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted }}>Couldn&apos;t load right now. Open it to try again.</Text>
        ) : (
          <>
            {s.next ? (
              <Text numberOfLines={2} style={{ fontSize: 14.5, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.body }}>
                {s.next}
              </Text>
            ) : null}
            {s.step ? (
              <Text numberOfLines={2} style={{ ...meta, color: INK.meta, fontVariant: ['tabular-nums'] }}>
                {s.step}
              </Text>
            ) : null}
            {s.course ? <ProgressLine share={s.course.share} height={4} tone={look.tone} style={{ marginTop: 8, marginBottom: 6, marginRight: 8 }} /> : null}
            {s.live ? (
              s.live.on ? (
                <View style={{ gap: 2, marginTop: s.course ? 0 : 4 }}>
                  <LiveMark label="Live now" />
                  <Text numberOfLines={2} style={{ ...meta, color: INK.muted }}>
                    {s.live.text}
                  </Text>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: s.course ? 0 : 4 }}>
                  <View style={{ height: 18, justifyContent: 'center' }}>
                    <Icon name="calendar" size={13} color={INK.faint} />
                  </View>
                  <Text numberOfLines={2} style={{ ...meta, flex: 1, color: INK.meta }}>
                    {s.live.text}
                  </Text>
                </View>
              )
            ) : null}
            {!s.next && !s.live ? <Text style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted }}>Courses and live classes, when you want them.</Text> : null}
          </>
        )}
      </View>
      <View style={{ height: 21, justifyContent: 'center' }}>
        <Icon name="chevronRight" size={16} color={INK.faint} />
      </View>
    </PressableScale>
  );
}

/**
 * YogaCraft and GymCraft in one compact card: each row says what's next for
 * you there (the lesson to continue, the next exercise and your last set),
 * how far through the course you are, and the next live class.
 */
export function AlsoOnFitCraft({ onOpen }: { onOpen: (c: Craft) => void }) {
  return (
    <GlassCard radius={26} style={{ paddingHorizontal: 18, paddingVertical: 2 }}>
      <CraftRow craft="yoga" onOpen={onOpen} />
      <View style={{ height: 1, backgroundColor: CARD_HAIRLINE, marginLeft: 58 }} />
      <CraftRow craft="gym" onOpen={onOpen} />
    </GlassCard>
  );
}
