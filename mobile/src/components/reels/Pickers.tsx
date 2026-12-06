import type { Activity, ReelNextStepType } from '@fitcraft/shared';
import { useQuery } from '@tanstack/react-query';
import { Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { Icon, type IconName } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { Skeleton, Text } from '@/components/ui';
import { useMyActivities } from '@/features/activities/queries';
import { useChallengesHub } from '@/features/challenges/queries';
import { useClubsDiscover } from '@/features/clubs/queries';
import { useChallenges } from '@/features/community/queries';
import { useCraftHome, useRoutines } from '@/features/crafts/queries';
import { useToday, useUnits } from '@/features/me/queries';
import { activityLine } from '@/features/reels/format';
import { flattenPages } from '@/features/social/queries';
import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';
import { SPORT_ICON } from '@/lib/sports';

/** A next step chosen in the composer: what the reel's one button will open. */
export interface PickedStep {
  type: ReelNextStepType;
  id: string;
  title: string;
  kindLabel: string;
}

export const STEP_KIND: Record<ReelNextStepType, { label: string; icon: IconName }> = {
  challenge: { label: 'Challenge', icon: 'swords' },
  personal_challenge: { label: 'Your challenge', icon: 'target' },
  club: { label: 'Club', icon: 'users' },
  course: { label: 'Course', icon: 'book' },
  lesson: { label: 'Lesson', icon: 'play' },
  live_class: { label: 'Live class', icon: 'live' },
  routine: { label: 'Routine', icon: 'dumbbell' },
};

function Row({ icon, title, sub, selected, onPress }: { icon: IconName; title: string; sub?: string | null; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: !!selected }}
      accessibilityLabel={`${title}${sub ? `, ${sub}` : ''}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? { backgroundColor: 'rgba(255,255,255,0.05)' } : null]}
    >
      <View style={styles.well}>
        <Icon name={icon} size={18} color={INK.body} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.title }}>
          {title}
        </Text>
        {sub ? (
          <Text numberOfLines={1} style={{ fontFamily: font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>
            {sub}
          </Text>
        ) : null}
      </View>
      {selected ? <Icon name="check" size={18} color={INK.title} /> : null}
    </Pressable>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 2, marginTop: 10 }}>
      <Text accessibilityRole="header" style={{ marginHorizontal: 8, marginBottom: 4, fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: INK.muted }}>
        {title}
      </Text>
      {children}
    </View>
  );
}

/**
 * "Add a next step": something FitCraft-made a viewer can start from your
 * reel. Lists what you're in or can join: your challenges, community
 * challenges, clubs, courses and lessons, live classes and saved routines.
 */
export function NextStepSheet({ value, onPick, onClose }: { value: PickedStep | null; onPick: (s: PickedStep | null) => void; onClose: () => void }) {
  const hub = useChallengesHub();
  const challenges = useChallenges();
  const clubs = useClubsDiscover();
  const yoga = useCraftHome('yoga');
  const gym = useCraftHome('gym');
  const routines = useRoutines();
  const { today } = useToday();
  const pick = (s: PickedStep) => {
    onPick(s);
    onClose();
  };
  const is = (type: ReelNextStepType, id: string) => value?.type === type && value.id === id;

  const personal = (hub.data?.personal ?? []).filter((r) => r.state === 'active');
  const community = (challenges.data ?? []).filter((c) => c.endsAt.slice(0, 10) >= today).slice(0, 6);
  const clubList = [...(clubs.data?.featured ? [clubs.data.featured] : []), ...(clubs.data?.clubs ?? [])].slice(0, 6);
  const homes = [yoga.data, gym.data].filter((h) => !!h);
  const courses = homes.flatMap((h) => h.courses).slice(0, 6);
  const lessons = homes.flatMap((h) => [h.continue?.lesson ? { ...h.continue.lesson, course: h.continue.course.title } : null, h.nextWorkout?.lesson ? { ...h.nextWorkout.lesson, course: h.nextWorkout.course.title } : null]).filter((l) => !!l);
  const live = homes.map((h) => h.live).filter((l) => !!l);
  const saved = (routines.data ?? []).slice(0, 6);
  const loading = hub.isLoading || challenges.isLoading || clubs.isLoading || yoga.isLoading;
  const nothing = !loading && !personal.length && !community.length && !clubList.length && !courses.length && !lessons.length && !live.length && !saved.length;

  return (
    <FrostSheet visible onClose={onClose} title="Add a next step">
      <Text style={{ marginHorizontal: 8, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>
        One button at the end of your reel, so someone watching can start too.
      </Text>
      {value ? <Row icon="close" title="No next step" sub="Remove the button" onPress={() => (onPick(null), onClose())} /> : null}
      {loading ? (
        <View style={{ gap: 14, padding: 8 }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={44} radius={14} />
          ))}
        </View>
      ) : null}
      {personal.length ? (
        <Group title="Your challenges">
          {personal.map((r) => (
            <Row key={r.id} icon="target" title={r.challenge.title} sub="Friends can take it on from your reel" selected={is('personal_challenge', r.challenge.id)} onPress={() => pick({ type: 'personal_challenge', id: r.challenge.id, title: r.challenge.title, kindLabel: STEP_KIND.personal_challenge.label })} />
          ))}
        </Group>
      ) : null}
      {community.length ? (
        <Group title="Challenges">
          {community.map((c) => (
            <Row key={c.id} icon="swords" title={c.title} sub={c.organiser} selected={is('challenge', c.id)} onPress={() => pick({ type: 'challenge', id: c.id, title: c.title, kindLabel: STEP_KIND.challenge.label })} />
          ))}
        </Group>
      ) : null}
      {clubList.length ? (
        <Group title="Clubs">
          {clubList.map((c) => (
            <Row key={c.id} icon="users" title={c.name} sub={c.goal} selected={is('club', c.id)} onPress={() => pick({ type: 'club', id: c.id, title: c.name, kindLabel: STEP_KIND.club.label })} />
          ))}
        </Group>
      ) : null}
      {courses.length || lessons.length ? (
        <Group title="Courses and lessons">
          {courses.map((c) => (
            <Row key={c.id} icon="book" title={c.title} sub={c.outcome} selected={is('course', c.id)} onPress={() => pick({ type: 'course', id: c.id, title: c.title, kindLabel: STEP_KIND.course.label })} />
          ))}
          {lessons.map((l) => (
            <Row key={l.id} icon="play" title={l.title} sub={`Lesson ${l.position} of ${l.total} · ${l.course}`} selected={is('lesson', l.id)} onPress={() => pick({ type: 'lesson', id: l.id, title: l.title, kindLabel: STEP_KIND.lesson.label })} />
          ))}
        </Group>
      ) : null}
      {live.length ? (
        <Group title="Live classes">
          {live.map((c) => (
            <Row key={c.id} icon="live" title={c.title} sub={`${c.teacher.user.displayName} · ${c.accessLine}`} selected={is('live_class', c.id)} onPress={() => pick({ type: 'live_class', id: c.id, title: c.title, kindLabel: STEP_KIND.live_class.label })} />
          ))}
        </Group>
      ) : null}
      {saved.length ? (
        <Group title="Your routines">
          {saved.map((r) => (
            <Row key={r.session.id} icon="dumbbell" title={r.session.title} sub={`${r.session.durationMinutes} min`} selected={is('routine', r.session.id)} onPress={() => pick({ type: 'routine', id: r.session.id, title: r.session.title, kindLabel: STEP_KIND.routine.label })} />
          ))}
        </Group>
      ) : null}
      {nothing ? (
        <Text style={{ padding: 12, textAlign: 'center', fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>
          Nothing to link yet. Join a club, a challenge or a course and it shows up here.
        </Text>
      ) : null}
    </FrostSheet>
  );
}

/** "Link an activity": your recent sessions, newest first. */
export function ActivitySheet({ value, onPick, onClose }: { value: string | null; onPick: (a: Activity | null) => void; onClose: () => void }) {
  const q = useMyActivities();
  const units = useUnits();
  const { today } = useToday();
  const list = flattenPages(q.data).slice(0, 20);
  return (
    <FrostSheet visible onClose={onClose} title="Link an activity">
      <Text style={{ marginHorizontal: 8, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>
        Its checked stats show on your reel: sport, distance and time. Never a map or a place.
      </Text>
      {value ? <Row icon="close" title="No activity" sub="Post without stats" onPress={() => (onPick(null), onClose())} /> : null}
      {q.isLoading ? (
        <View style={{ gap: 14, padding: 8 }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={44} radius={14} />
          ))}
        </View>
      ) : list.length ? (
        list.map((a) => (
          <Row
            key={a.id}
            icon={SPORT_ICON[a.sport] ?? 'move'}
            title={a.title}
            sub={activityLine({ title: a.title, distanceM: a.distanceM, movingSeconds: a.movingSeconds, localDate: a.localDate }, units, today).split(' · ').slice(1).join(' · ')}
            selected={value === a.id}
            onPress={() => (onPick(a), onClose())}
          />
        ))
      ) : (
        <Text style={{ padding: 12, textAlign: 'center', fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>No sessions yet. Record one and it shows up here.</Text>
      )}
    </FrostSheet>
  );
}

/** The activity a reel was started from (`/reels/new?activityId=`), or your latest one as a suggestion. */
export function useSuggestedActivity(activityId: string | undefined) {
  const one = useQuery({ queryKey: qk.activity(activityId ?? ''), queryFn: () => api.get<Activity>(`/activities/${activityId}`), enabled: !!activityId });
  const mine = useMyActivities();
  if (activityId) return one.data?.isMine ? one.data : null;
  return flattenPages(mine.data)[0] ?? null;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 16 },
  well: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
});
