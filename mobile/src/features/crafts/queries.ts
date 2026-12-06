import type {
  Activity,
  ActivityHistoryQuery,
  ActivityTotals,
  CompleteLessonInput,
  CourseCard,
  CourseDetail,
  Craft,
  CraftHome,
  CraftSchedule,
  Exercise,
  LastSet,
  LessonCompleted,
  LessonDetail,
  LiveClass,
  Page,
  PracticeMatch,
  PracticePlace,
  SavedRoutine,
  ScheduleQuery,
} from '@fitcraft/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';

import { invalidateActivitySummaries } from '@/features/activities/queries';
import { api } from '@/lib/api';
import { deviceTimeZone } from '@/lib/time';

/**
 * The Activity page: YogaCraft and GymCraft (live classes, courses, lessons,
 * workouts) and the Sports tab's activity history. Each craft keeps its own
 * progress on the server; these hooks only read and report it.
 */
export const craftKeys = {
  all: ['crafts'] as const,
  home: (craft: Craft) => ['crafts', 'home', craft] as const,
  schedule: (craft: Craft, q: Partial<ScheduleQuery>) => ['crafts', 'schedule', craft, q] as const,
  match: (craft: Craft, q: object) => ['crafts', 'match', craft, q] as const,
  courses: (craft: Craft) => ['crafts', 'courses', craft] as const,
  course: (slug: string) => ['crafts', 'course', slug] as const,
  lesson: (id: string) => ['crafts', 'lesson', id] as const,
  liveClass: (id: string) => ['crafts', 'class', id] as const,
  exercise: (slug: string) => ['crafts', 'exercise', slug] as const,
  lastSet: (slug: string) => ['crafts', 'last-set', slug] as const,
  routines: ['crafts', 'routines'] as const,
  history: (q: Partial<ActivityHistoryQuery>) => ['activities', 'history', q] as const,
  totals: (q: Partial<ActivityHistoryQuery>) => ['activities', 'totals', q] as const,
};

function refreshCrafts(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: craftKeys.all });
}

// ---------------------------------------------------------------- tabs

export function useCraftHome(craft: Craft, enabled = true) {
  return useQuery({ queryKey: craftKeys.home(craft), queryFn: () => api.get<CraftHome>(`/crafts/${craft}/home`), enabled, refetchInterval: 60_000 });
}

export function useCraftSchedule(craft: Craft, q: Partial<ScheduleQuery>) {
  const query = { ...q, timeZone: deviceTimeZone() };
  return useQuery({ queryKey: craftKeys.schedule(craft, query), queryFn: () => api.get<CraftSchedule>(`/crafts/${craft}/schedule`, query) });
}

export interface MatchChoice {
  minutes: number;
  place: PracticePlace;
  equipment: string[];
  language?: string;
}

/** "Adjust today's practice": a teacher-made lesson that fits; null when nothing fits. */
export function usePracticeMatch(craft: Craft, choice: MatchChoice | null) {
  const params = choice ? { minutes: choice.minutes, place: choice.place, equipment: choice.equipment.join(',') || undefined, language: choice.language } : null;
  return useQuery({
    queryKey: craftKeys.match(craft, params ?? {}),
    queryFn: () => api.get<PracticeMatch | null>(`/crafts/${craft}/match`, params ?? undefined),
    enabled: !!params,
  });
}

// ---------------------------------------------------------------- courses and lessons

export function useCourses(craft: Craft) {
  return useQuery({ queryKey: craftKeys.courses(craft), queryFn: () => api.get<CourseCard[]>('/courses', { craft }) });
}

export function useCourse(slug: string) {
  return useQuery({ queryKey: craftKeys.course(slug), queryFn: () => api.get<CourseDetail>(`/courses/${slug}`), enabled: !!slug });
}

export function useStartCourse(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<CourseDetail>(`/courses/${slug}/start`, {}),
    onSuccess: (c) => {
      qc.setQueryData(craftKeys.course(slug), c);
      refreshCrafts(qc);
    },
  });
}

export function useLesson(id: string) {
  return useQuery({ queryKey: craftKeys.lesson(id), queryFn: () => api.get<LessonDetail>(`/lessons/${id}`), enabled: !!id });
}

/**
 * Saves where the video is, at most every 10 seconds and always on pause or
 * leave, so "Resume lesson" lands on the same moment. Errors are ignored: a
 * lost position is not worth interrupting a practice for.
 */
export function useLessonPositionSaver(lessonId: string) {
  const last = useRef<{ at: number; sent: number }>({ at: 0, sent: -1 });
  const save = useCallback(
    (positionSeconds: number, force = false) => {
      const s = Math.max(0, Math.floor(positionSeconds));
      const now = Date.now();
      if (!lessonId || s === last.current.sent) return;
      if (!force && now - last.current.at < 10_000) return;
      last.current = { at: now, sent: s };
      void api.put(`/lessons/${lessonId}/position`, { positionSeconds: s }).catch(() => undefined);
    },
    [lessonId],
  );
  return save;
}

export function useCompleteLesson(lessonId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CompleteLessonInput) => api.post<LessonCompleted>(`/lessons/${lessonId}/complete`, input),
    onSuccess: () => {
      invalidateActivitySummaries(qc);
      refreshCrafts(qc);
    },
  });
}

// ---------------------------------------------------------------- live classes

export function useLiveClass(id: string) {
  return useQuery({ queryKey: craftKeys.liveClass(id), queryFn: () => api.get<LiveClass>(`/classes/${id}`), enabled: !!id, refetchInterval: 60_000 });
}

export function useClassReminder(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => api.post<LiveClass>(`/classes/${id}/remind`, { on }),
    onSuccess: (c) => {
      qc.setQueryData(craftKeys.liveClass(id), c);
      refreshCrafts(qc);
    },
  });
}

export function useSeriesReminder(seriesId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => api.post<LiveClass>(`/class-series/${seriesId}/remind`, { on }),
    onSuccess: (c) => {
      qc.setQueryData(craftKeys.liveClass(c.id), c);
      refreshCrafts(qc);
    },
  });
}

// ---------------------------------------------------------------- gym: exercises, sets and routines

export function useExercise(slug: string) {
  return useQuery({ queryKey: craftKeys.exercise(slug), queryFn: () => api.get<Exercise>(`/exercises/${slug}`), enabled: !!slug });
}

/** Your own last set for an exercise; private, never shared. */
export function useLastSet(slug: string | null | undefined) {
  return useQuery({ queryKey: craftKeys.lastSet(slug ?? ''), queryFn: () => api.get<LastSet | null>(`/exercises/${slug}/last-set`), enabled: !!slug });
}

/** Watching a form video counts as lesson activity. */
export function useExerciseWatched(slug: string) {
  return useMutation({ mutationFn: (input: { seconds: number; lessonId?: string }) => api.post(`/exercises/${slug}/watched`, input) });
}

export function useRoutines() {
  return useQuery({ queryKey: craftKeys.routines, queryFn: () => api.get<SavedRoutine[]>('/routines') });
}

export function useSaveRoutine(sessionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => api.post<{ saved: boolean }>(`/routines/${sessionId}/save`, { on }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: craftKeys.routines }),
  });
}

// ---------------------------------------------------------------- Sports tab: all activities

export function useActivityHistory(q: Pick<ActivityHistoryQuery, 'sport' | 'category'>) {
  return useInfiniteQuery({
    queryKey: craftKeys.history(q),
    queryFn: ({ pageParam }) => api.get<Page<Activity>>('/activities', { ...q, cursor: pageParam ?? undefined, limit: 20 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useActivityTotals(q: Pick<ActivityHistoryQuery, 'sport' | 'category'>) {
  return useQuery({ queryKey: craftKeys.totals(q), queryFn: () => api.get<ActivityTotals>('/activities/totals', q) });
}
