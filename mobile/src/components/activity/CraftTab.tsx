import { CRAFT_ACCESS_LINE, type Craft } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Enter, ErrorState, Skeleton } from '@/components/ui';
import { useCraftHome, type MatchChoice } from '@/features/crafts/queries';

import { AdjustSheet, choiceSummary } from './AdjustSheet';
import { AccessNote, AdjustCard, ContinueCard, CourseGrid, NextWorkoutCard, QuietLine } from './Cards';
import { LiveClassCard } from './Live';
import { Section } from './Parts';

const COPY = {
  yoga: { live: 'Live yoga today', next: 'Continue your practice', courses: 'Yoga courses', none: 'No live yoga left today. The schedule has the whole week.' },
  gym: { live: 'Live gym today', next: 'Your next workout', courses: 'Gym courses', none: 'No live gym classes left today. The schedule has the whole week.' },
} as const;

/** Loading: the same shapes as the page, in quiet grey. */
function CraftSkeleton() {
  return (
    <View style={{ gap: 34 }}>
      <Skeleton height={150} radius={26} />
      <Skeleton height={280} radius={30} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Skeleton height={176} radius={22} style={{ flex: 1 }} />
        <Skeleton height={176} radius={22} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

/**
 * YogaCraft (left tab) and GymCraft (right tab), in the order of the handoff:
 * live today → continue your practice / your next workout → courses. Each
 * craft saves its own progress.
 */
export function CraftTab({ craft }: { craft: Craft }) {
  const router = useRouter();
  const home = useCraftHome(craft);
  const [adjust, setAdjust] = useState(false);
  const [choice, setChoice] = useState<MatchChoice>({ minutes: 15, place: 'home', equipment: ['none'] });
  const copy = COPY[craft];
  const schedule = () => router.push({ pathname: '/crafts/[craft]/schedule', params: { craft } });

  if (home.isLoading) return <CraftSkeleton />;
  if (home.isError || !home.data) {
    return <ErrorState title={`Couldn't load ${craft === 'yoga' ? 'YogaCraft' : 'GymCraft'}`} error={home.error} onRetry={() => void home.refetch()} />;
  }
  const h = home.data;

  return (
    <View style={{ gap: 34 }}>
      <Enter index={0}>
        <Section title={copy.live} action="View schedule" onAction={schedule}>
          {h.live ? (
            <LiveClassCard c={h.live} laterToday={h.laterToday} onSchedule={schedule} />
          ) : (
            <QuietLine text={copy.none} />
          )}
        </Section>
      </Enter>

      <Enter index={1}>
        <Section title={copy.next}>
          {craft === 'yoga' && h.continue ? <ContinueCard p={h.continue} /> : null}
          {craft === 'gym' && h.nextWorkout ? <NextWorkoutCard w={h.nextWorkout} /> : null}
          {craft === 'yoga' ? <AdjustCard summary={choiceSummary(choice)} onPress={() => setAdjust(true)} /> : null}
          {craft === 'gym' && !h.nextWorkout ? <QuietLine text="Your next workout shows here once you start a gym course below." /> : null}
        </Section>
      </Enter>

      <Enter index={2}>
        <Section title={copy.courses}>
          {h.courses.length ? <CourseGrid courses={h.courses} /> : <QuietLine text="No courses here yet. Pull down to check again." />}
          <AccessNote free={CRAFT_ACCESS_LINE.free} premium={CRAFT_ACCESS_LINE.premium} />
        </Section>
      </Enter>

      {craft === 'yoga' ? <AdjustSheet craft={craft} visible={adjust} onClose={() => setAdjust(false)} choice={choice} onChoice={setChoice} /> : null}
    </View>
  );
}
