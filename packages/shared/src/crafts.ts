import { z } from 'zod';

import type { SessionDetail, SessionSummary, UserSummary } from './dto';
import { EXPERIENCE, SPORTS, VISIBILITY, type Experience } from './enums';
import type { SessionState } from './clubs';
import { idempotencyKeySchema, timeZoneSchema } from './schemas';
import { SPORT_CATEGORIES } from './sports';

/**
 * The Activity page (Home → second dot), from the FitCraft 2.0 YogaCraft and
 * GymCraft handoff slides.
 *
 * Sports is the page and the primary thing: all 41 sports, your activities
 * and every metric. YogaCraft and GymCraft are secondary: two entries inside
 * Sports open them in place, with their own switch (YogaCraft on the left,
 * GymCraft on the right) and a way back. Home and the second dot stay active.
 *
 * YogaCraft: Live yoga today → Continue your practice → Adjust today's
 * practice → Yoga courses. GymCraft: Live gym today → Your next workout → Gym
 * courses. Each craft saves its own progress. Workout logs and weights are
 * private by default and never travel with a share.
 */

// ---------------------------------------------------------------- crafts and tabs

export const CRAFTS = ['yoga', 'gym'] as const;
export type Craft = (typeof CRAFTS)[number];

export const CRAFT_LABEL: Record<Craft, string> = { yoga: 'YogaCraft', gym: 'GymCraft' };

/** The sport an activity from a craft is saved as. */
export const CRAFT_SPORT = { yoga: 'yoga', gym: 'gym' } as const satisfies Record<Craft, (typeof SPORTS)[number]>;

/** Activity page views: `sports` (the page, always where it opens), then the two secondary crafts. */
export const ACTIVITY_TABS = ['sports', 'yoga', 'gym'] as const;
export type ActivityTab = (typeof ACTIVITY_TABS)[number];

export const ACTIVITY_TAB_LABEL: Record<ActivityTab, string> = { sports: 'Sports', yoga: 'YogaCraft', gym: 'GymCraft' };

/** Free: foundations and selected live classes. Premium (demo switch): deeper courses, extra class times, selected teacher feedback. */
export const CRAFT_ACCESS = ['free', 'premium'] as const;
export type CraftAccess = (typeof CRAFT_ACCESS)[number];

export const CRAFT_ACCESS_LABEL: Record<CraftAccess, string> = { free: 'Free', premium: 'Premium' };

/** What Free and Premium include, stated once (course pages and the schedule). */
export const CRAFT_ACCESS_LINE = {
  free: 'Foundations and selected live classes',
  premium: 'Deeper courses, extra class times and selected teacher feedback',
} as const satisfies Record<CraftAccess, string>;

/** Class and course languages, as ISO 639-1 codes. Append only. */
export const CLASS_LANGUAGES = ['en', 'hi', 'kn', 'ta', 'te', 'ml', 'mr', 'bn', 'gu', 'pa', 'es', 'fr', 'ar', 'pt', 'de'] as const;
export type ClassLanguage = (typeof CLASS_LANGUAGES)[number];

export const LANGUAGE_NAME: Record<ClassLanguage, string> = {
  en: 'English',
  hi: 'Hindi',
  kn: 'Kannada',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  mr: 'Marathi',
  bn: 'Bengali',
  gu: 'Gujarati',
  pa: 'Punjabi',
  es: 'Spanish',
  fr: 'French',
  ar: 'Arabic',
  pt: 'Portuguese',
  de: 'German',
};

export const LEVEL_LABEL: Record<Experience, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };

/** Where today's practice happens ("Adjust today's practice"). */
export const PRACTICE_PLACES = ['home', 'studio', 'gym', 'outdoors', 'travel'] as const;
export type PracticePlace = (typeof PRACTICE_PLACES)[number];

export const PLACE_LABEL: Record<PracticePlace, string> = { home: 'Home', studio: 'Studio', gym: 'Gym', outdoors: 'Outdoors', travel: 'Travelling' };

/** Equipment a course, lesson or exercise needs. `none` means body weight only. */
export const EQUIPMENT = ['none', 'mat', 'blocks', 'strap', 'bolster', 'chair', 'dumbbells', 'kettlebell', 'barbell', 'bench', 'machines', 'cable', 'bands', 'pullup_bar'] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export const EQUIPMENT_LABEL: Record<Equipment, string> = {
  none: 'No equipment',
  mat: 'Mat',
  blocks: 'Blocks',
  strap: 'Strap',
  bolster: 'Bolster',
  chair: 'Chair',
  dumbbells: 'Dumbbells',
  kettlebell: 'Kettlebell',
  barbell: 'Barbell',
  bench: 'Bench',
  machines: 'Machines',
  cable: 'Cable station',
  bands: 'Bands',
  pullup_bar: 'Pull-up bar',
};

/** Equipment offered as choices in "Adjust today's practice", per craft. */
export const CRAFT_EQUIPMENT: Record<Craft, readonly Equipment[]> = {
  yoga: ['none', 'mat', 'blocks', 'strap', 'bolster', 'chair'],
  gym: ['none', 'dumbbells', 'kettlebell', 'barbell', 'bench', 'machines', 'cable', 'bands', 'pullup_bar'],
};

/** Minutes offered in "Adjust today's practice". */
export const PRACTICE_MINUTES = [10, 15, 20, 30, 45] as const;

/** Watching at least this share of a form video counts as lesson activity. */
export const FORM_WATCH_SHARE = 0.5;

/** A lesson video is "done" once watched to here; the saved position resets after it. */
export const LESSON_DONE_SHARE = 0.9;

// ---------------------------------------------------------------- people

/** A teacher or coach, as shown on cards and class rows. */
export interface CraftTeacher {
  user: UserSummary;
  /** "Yoga teacher", "Strength coach". */
  title: string;
  languages: ClassLanguage[];
  /** The viewer follows them ("Follow the coach"). */
  following: boolean;
}

// ---------------------------------------------------------------- courses and lessons

export interface CourseProgress {
  /** Lessons finished (each counted once, repeats ignored). */
  done: number;
  total: number;
  /** 1-based position of the lesson to do next (or the last one when finished). */
  current: number;
  finished: boolean;
}

export interface CourseCard {
  id: string;
  slug: string;
  craft: Craft;
  title: string;
  /** One line on what you get: "Hold standing poses with steady breath". */
  outcome: string;
  level: Experience;
  access: CraftAccess;
  language: ClassLanguage;
  lessons: number;
  /** Typical lesson length, minutes. */
  lessonMinutes: number;
  teacher: CraftTeacher;
  coverUrl: string | null;
  /** Premium and the viewer is not Premium. */
  locked: boolean;
  progress: CourseProgress | null;
  sample: boolean;
}

export const LESSON_STATES = ['done', 'current', 'next', 'locked'] as const;
export type LessonState = (typeof LESSON_STATES)[number];

export interface LessonRow {
  id: string;
  /** 1-based. */
  position: number;
  title: string;
  /** `video`: a teacher-led video (yoga). `guided`: steps with sets and reps (gym). */
  kind: 'video' | 'guided';
  durationSeconds: number;
  posterUrl: string | null;
  state: LessonState;
}

export interface CourseDetail extends CourseCard {
  summary: string;
  /** For gym: the goal in one sentence ("Your first strict pull-up"). */
  goal: string | null;
  equipment: Equipment[];
  lessonList: LessonRow[];
  /** GymCraft teaches the skill; Challenges tracks the target. Null when the course has no measurable target. */
  challengeHint: { title: string; goalLabel: string } | null;
  /** The lesson Start/Resume opens; null when locked. */
  nextLessonId: string | null;
  /** What Free or Premium includes, ready to show. */
  accessLine: string;
}

export interface LessonChapter {
  title: string;
  atSeconds: number;
}

export interface LessonDetail {
  id: string;
  course: { id: string; slug: string; title: string; craft: Craft; access: CraftAccess; teacher: CraftTeacher };
  position: number;
  total: number;
  title: string;
  kind: 'video' | 'guided';
  summary: string;
  durationSeconds: number;
  posterUrl: string | null;
  /** Null when locked, or for guided lessons. */
  videoUrl: string | null;
  chapters: LessonChapter[];
  /** Guided lessons: the steps, with sets and reps. */
  session: SessionDetail | null;
  /** Where the video resumes, seconds (0 on a first visit or after finishing). */
  resumeAtSeconds: number;
  done: boolean;
  locked: boolean;
  nextLesson: { id: string; title: string } | null;
}

// ---------------------------------------------------------------- live classes

export interface LiveClass {
  id: string;
  craft: Craft;
  title: string;
  teacher: CraftTeacher;
  startsAt: string;
  durationMin: number;
  language: ClassLanguage;
  level: Experience;
  access: CraftAccess;
  /** "Free" or "Premium members". */
  accessLine: string;
  eligible: boolean;
  /** "Premium members only" when not eligible. */
  ineligibleReason: string | null;
  state: SessionState;
  /** Only for eligible members while the class is open or live. */
  joinUrl: string | null;
  /** Only for eligible members once the class has ended, when the teacher shared one. */
  replayUrl: string | null;
  reminded: boolean;
  /** The weekly series this class belongs to, for a series reminder. */
  series: { id: string; line: string; reminded: boolean } | null;
  sample: boolean;
}

export interface CraftScheduleDay {
  localDate: string;
  classes: LiveClass[];
}

export interface CraftSchedule {
  craft: Craft;
  timeZone: string;
  days: CraftScheduleDay[];
  /** Filter choices present in this range. */
  languages: ClassLanguage[];
}

// ---------------------------------------------------------------- gym: exercises and the next workout

export interface Exercise {
  slug: string;
  name: string;
  /** "Back, biceps". */
  muscles: string[];
  equipment: Equipment[];
  /** Three short form cues. */
  cues: string[];
  posterUrl: string | null;
  /** A looping demonstration; null when none yet. */
  videoUrl: string | null;
  /** Measured by weight × reps, reps only, or time. */
  measure: 'weight_reps' | 'reps' | 'time';
}

/** The last set you logged for an exercise. Private: only ever returned to its owner. */
export interface LastSet {
  weightKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  localDate: string;
}

export interface NextWorkout {
  /** `start`: first visit (Start Gym Foundations). `continue`: the next exercise of the current lesson. */
  kind: 'start' | 'continue';
  course: CourseCard;
  lesson: { id: string; title: string; position: number; total: number; durationSeconds: number };
  exercise: Exercise;
  lastSet: LastSet | null;
}

// ---------------------------------------------------------------- yoga: continue your practice

export interface ContinuePractice {
  /** `start`: first visit. `resume`: mid-lesson or the next lesson. `finished`: the last lesson was just completed (Repeat or Next). */
  kind: 'start' | 'resume' | 'finished';
  course: CourseCard;
  lesson: { id: string; title: string; position: number; total: number; durationSeconds: number; posterUrl: string | null; resumeAtSeconds: number };
  nextLesson: { id: string; title: string } | null;
}

// ---------------------------------------------------------------- one call per tab

export interface CraftHome {
  craft: Craft;
  /** Live now, else the next class today, else the next one this week. */
  live: LiveClass | null;
  /** Other classes later today. */
  laterToday: number;
  /** YogaCraft only. */
  continue: ContinuePractice | null;
  /** GymCraft only. */
  nextWorkout: NextWorkout | null;
  courses: CourseCard[];
  premium: boolean;
}

// ---------------------------------------------------------------- adjust today's practice (FitCraft Intelligence)

export interface PracticeMatch {
  /** The lesson to play; doing it never moves your course position. */
  lessonId: string;
  title: string;
  courseTitle: string;
  teacher: CraftTeacher;
  minutes: number;
  language: ClassLanguage;
  equipment: Equipment[];
  posterUrl: string | null;
  /** Plain reasons: "Fits 15 minutes", "No equipment", "In Hindi". */
  why: string[];
  access: CraftAccess;
  locked: boolean;
}

export const practiceMatchSchema = z.object({
  minutes: z.coerce.number().int().min(5).max(90),
  place: z.enum(PRACTICE_PLACES),
  /** Comma-separated in the query string. */
  equipment: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').filter(Boolean) : []))
    .pipe(z.array(z.enum(EQUIPMENT)).max(EQUIPMENT.length)),
  language: z.enum(CLASS_LANGUAGES).optional(),
});
export type PracticeMatchQuery = z.infer<typeof practiceMatchSchema>;

// ---------------------------------------------------------------- inputs

export const scheduleQuerySchema = z.object({
  /** Start day in the member's time zone; defaults to today. */
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  days: z.coerce.number().int().min(1).max(14).default(7),
  timeZone: timeZoneSchema.optional(),
  language: z.enum(CLASS_LANGUAGES).optional(),
  level: z.enum(EXPERIENCE).optional(),
  access: z.enum(CRAFT_ACCESS).optional(),
});
export type ScheduleQuery = z.infer<typeof scheduleQuerySchema>;

/** Saves the video position (throttled by the app to every 10 s and on pause). */
export const lessonPositionSchema = z.object({ positionSeconds: z.number().int().min(0).max(4 * 3600) });
export type LessonPositionInput = z.infer<typeof lessonPositionSchema>;

export const completeLessonSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  startedAt: z.iso.datetime({ offset: true }),
  timeZone: timeZoneSchema,
  elapsedSeconds: z.number().int().min(30).max(6 * 3600),
  perceivedEffort: z.number().int().min(1).max(10).optional(),
  /** A shorter, adjusted practice: saved as an activity, but the course position stays where it was. */
  adjusted: z.boolean().default(false),
  sets: z
    .array(
      z.object({
        exercise: z.string().min(1).max(80),
        setNo: z.number().int().min(1).max(50),
        reps: z.number().int().min(0).max(500).optional(),
        weightKg: z.number().min(0).max(500).optional(),
        durationSeconds: z.number().int().min(0).max(3600).optional(),
      }),
    )
    .max(200)
    .default([]),
  /** Workout logs are private by default. */
  visibility: z.enum(VISIBILITY).default('only_me'),
});
export type CompleteLessonInput = z.infer<typeof completeLessonSchema>;

export interface LessonCompleted {
  activityId: string;
  course: CourseCard;
  nextLesson: { id: string; title: string } | null;
  finishedCourse: boolean;
}

export const exerciseWatchedSchema = z.object({
  lessonId: z.uuid().optional(),
  seconds: z.number().int().min(1).max(3600),
});
export type ExerciseWatchedInput = z.infer<typeof exerciseWatchedSchema>;

// ---------------------------------------------------------------- the Sports tab: activity history

/** GET /activities with optional filters (the same cursor paging as before). */
export const activityHistorySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  sport: z.enum(SPORTS).optional(),
  category: z.enum(SPORT_CATEGORIES).optional(),
});
export type ActivityHistoryQuery = z.infer<typeof activityHistorySchema>;

/** GET /activities/totals: lifetime and this month, for the same filters. */
export interface ActivityTotals {
  activities: number;
  movingSeconds: number;
  distanceM: number;
  elevationGainM: number;
  kcalEstimate: number | null;
  month: { activities: number; movingSeconds: number; distanceM: number };
}

// ---------------------------------------------------------------- sharing

/** What a practice share attaches; friends see the matching button. */
export const PRACTICE_SHARE_TYPES = ['course', 'lesson', 'live_class', 'routine'] as const;
export type PracticeShareType = (typeof PRACTICE_SHARE_TYPES)[number];

export const PRACTICE_SHARE_CTA: Record<PracticeShareType, string> = {
  course: 'Try this practice',
  lesson: 'Try this practice',
  live_class: 'See next live class',
  routine: 'Save this routine',
};

/** Saved routines (GymCraft "Save this routine"): a guided session kept for later. */
export interface SavedRoutine {
  session: SessionSummary;
  savedAt: string;
}
