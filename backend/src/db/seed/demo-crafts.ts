/**
 * Sample YogaCraft and GymCraft content for the demo (the Activity page): two
 * sample teachers (Ananya Rao and Arjun Mehra; the club experts Nikhil and
 * Aditi teach one course each), eight courses (four per craft, free and
 * premium) with video lessons and chapters (yoga) and guided lessons (gym: a
 * session whose steps carry the exercise slug, sets, reps and rest), the
 * exercise library, and four weekly live class series with their classes for
 * the next 7 days, plus two past classes with replays. Everything is
 * `isDemo`; class times are set in Asia/Kolkata and stored in UTC. Media comes
 * from demo-crafts-media.ts (placeholders until it is filled in).
 *
 * Called by seedDemoCommunity inside its transaction: `clearDemoCrafts` first
 * (the content refers to the sample people it then replaces), and
 * `seedDemoCrafts` once the club experts exist again.
 */
import {
  addDays,
  EQUIPMENT,
  EQUIPMENT_LABEL,
  localDateOf,
  type ClassLanguage,
  type Craft,
  type CraftAccess,
  type Equipment,
  type Experience,
  type LessonChapter,
  type SessionStep,
} from '@fitcraft/shared';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { classFromSeries, kitNeeded, seriesStarts, type SeriesFacts } from '../../modules/crafts/rules';
import type { Database } from '../db.module';
import { courseLessons, courses, exercises, experts, liveClasses, liveClassSeries, sessions, users } from '../schema';
import { CRAFTS_MEDIA } from './demo-crafts-media';
import { demoId } from './demo-util';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const TZ = 'Asia/Kolkata';
const DAY_MS = 86_400_000;

/** Only absolute https URLs from the media file; anything else (the placeholders) is missing media. */
const https = (url: string | null | undefined): string | null => (url && /^https:\/\/\S+$/.test(url) ? url : null);
const lessonKey = (slug: string, position: number) => `${slug}/${position}`;

// ---------------------------------------------------------------- teachers

interface DemoTeacher {
  handle: string;
  name: string;
  discipline: string;
  city: string;
  headline: string;
  biography: string;
  /** Class language codes. */
  languages: ClassLanguage[];
  areas: string[];
  credential: string;
}

/** Sample teachers: neutral credentials, clearly marked as samples, never listed in the real expert directory. */
export const DEMO_CRAFT_TEACHERS: DemoTeacher[] = [
  {
    handle: 'yoga.ananya',
    name: 'Ananya Rao',
    discipline: 'yoga_instructor',
    city: 'Bengaluru',
    headline: 'Yoga teacher. Steady breath, simple steps.',
    biography: 'Sample teacher for the demo. Teaches beginner yoga in Kannada, English and Hindi, with an easier option for every pose.',
    languages: ['kn', 'en', 'hi'],
    areas: ['Yoga', 'Beginners', 'Mobility'],
    credential: '200-hour yoga teacher training',
  },
  {
    handle: 'coach.arjun',
    name: 'Arjun Mehra',
    discipline: 'fitness_trainer',
    city: 'Delhi',
    headline: 'Gym coach. Learn the lifts, then add weight.',
    biography: 'Sample coach for the demo. Teaches gym basics in English and Hindi: clean form first, steady progress, enough rest.',
    languages: ['en', 'hi'],
    areas: ['Strength training', 'Beginners'],
    credential: 'Personal training certificate',
  },
];

/** The sample teachers' ids, so the demo seed replaces them with the rest of the demo community. */
export const demoCraftTeacherIds = () => DEMO_CRAFT_TEACHERS.map((x) => demoId(`expert:${x.handle}`));

/** Who teaches: the two sample teachers, or a club expert (with a fallback when the club experts were not seeded). */
type TeacherRef = 'yoga.ananya' | 'coach.arjun' | 'yoga.nikhil' | 'coach.aditi';
const FALLBACK: Record<TeacherRef, 'yoga.ananya' | 'coach.arjun'> = {
  'yoga.ananya': 'yoga.ananya',
  'coach.arjun': 'coach.arjun',
  'yoga.nikhil': 'yoga.ananya',
  'coach.aditi': 'coach.arjun',
};

// ---------------------------------------------------------------- exercises

interface DemoExercise {
  slug: string;
  name: string;
  muscles: string[];
  equipment: Equipment[];
  cues: [string, string, string];
  measure: 'weight_reps' | 'reps' | 'time';
}

export const DEMO_EXERCISES: DemoExercise[] = [
  // Weight × reps.
  { slug: 'dumbbell-row', name: 'Dumbbell row', muscles: ['Back', 'Biceps'], equipment: ['dumbbells'], measure: 'weight_reps', cues: ['Flat back, hips higher than your knees', 'Pull your elbow towards your hip', 'Lower slowly until the arm is long'] },
  { slug: 'goblet-squat', name: 'Goblet squat', muscles: ['Quads', 'Glutes'], equipment: ['dumbbells'], measure: 'weight_reps', cues: ['Hold the weight close to your chest', 'Knees follow your toes', 'Stand up through your whole foot'] },
  { slug: 'romanian-deadlift', name: 'Romanian deadlift', muscles: ['Hamstrings', 'Glutes', 'Lower back'], equipment: ['dumbbells'], measure: 'weight_reps', cues: ['Soft knees, push your hips back', 'Keep the weights close to your legs', 'Stop before your back rounds'] },
  { slug: 'bench-press', name: 'Bench press', muscles: ['Chest', 'Shoulders', 'Triceps'], equipment: ['barbell', 'bench'], measure: 'weight_reps', cues: ['Feet flat, shoulder blades pulled together', 'Lower the bar to mid-chest', 'Press up and slightly back'] },
  { slug: 'lat-pulldown', name: 'Lat pulldown', muscles: ['Back', 'Biceps'], equipment: ['machines'], measure: 'weight_reps', cues: ['Grip a little wider than your shoulders', 'Pull the bar to your upper chest', 'Let it rise slowly until your arms are long'] },
  { slug: 'overhead-press', name: 'Overhead press', muscles: ['Shoulders', 'Triceps'], equipment: ['dumbbells'], measure: 'weight_reps', cues: ['Squeeze your glutes and brace', 'Press straight up, arms by your ears', 'Lower to shoulder height with control'] },
  { slug: 'lunge', name: 'Lunge', muscles: ['Quads', 'Glutes'], equipment: ['dumbbells'], measure: 'weight_reps', cues: ['Take a long, steady step', 'Lower your back knee towards the floor', 'Push through your front heel to stand'] },
  { slug: 'bicep-curl', name: 'Bicep curl', muscles: ['Biceps'], equipment: ['dumbbells'], measure: 'weight_reps', cues: ['Elbows stay by your sides', 'Curl without swinging', 'Lower all the way down'] },
  { slug: 'kettlebell-swing', name: 'Kettlebell swing', muscles: ['Glutes', 'Hamstrings', 'Core'], equipment: ['kettlebell'], measure: 'weight_reps', cues: ['Hinge at the hips, do not squat', 'Snap your hips forward to float the bell', 'Let it fall back between your legs'] },
  { slug: 'farmer-carry', name: 'Farmer carry', muscles: ['Grip', 'Core', 'Shoulders'], equipment: ['dumbbells'], measure: 'weight_reps', cues: ['Stand tall, shoulders down', 'Take short, steady steps', 'Keep the weights from swinging'] },
  // Reps.
  { slug: 'push-up', name: 'Push-up', muscles: ['Chest', 'Triceps', 'Core'], equipment: ['none'], measure: 'reps', cues: ['Hands under your shoulders', 'Body in one straight line', 'Lower your chest to just above the floor'] },
  { slug: 'glute-bridge', name: 'Glute bridge', muscles: ['Glutes', 'Hamstrings'], equipment: ['none'], measure: 'reps', cues: ['Feet flat, close to your hips', 'Press through your heels', 'Squeeze at the top for a second'] },
  { slug: 'band-pull-apart', name: 'Band pull-apart', muscles: ['Upper back', 'Rear shoulders'], equipment: ['bands'], measure: 'reps', cues: ['Arms straight at shoulder height', 'Pull the band to your chest', 'Return slowly'] },
  { slug: 'pull-up-negative', name: 'Pull-up negative', muscles: ['Back', 'Biceps'], equipment: ['pullup_bar'], measure: 'reps', cues: ['Start with your chin over the bar', 'Lower yourself for three to five seconds', 'Reset and step back up'] },
  { slug: 'bird-dog', name: 'Bird dog', muscles: ['Core', 'Lower back'], equipment: ['none'], measure: 'reps', cues: ['Hands under shoulders, knees under hips', 'Reach the opposite arm and leg long', 'Keep your hips level'] },
  { slug: 'dead-bug', name: 'Dead bug', muscles: ['Core'], equipment: ['none'], measure: 'reps', cues: ['Press your lower back into the floor', 'Lower the opposite arm and leg slowly', 'Breathe out as you reach'] },
  { slug: 'hip-hinge-drill', name: 'Hip hinge drill', muscles: ['Hamstrings', 'Glutes'], equipment: ['none'], measure: 'reps', cues: ['Hands on your hips, soft knees', 'Push your hips back towards a wall', 'Keep your back long'] },
  { slug: 'tricep-dip', name: 'Tricep dip', muscles: ['Triceps', 'Shoulders'], equipment: ['bench'], measure: 'reps', cues: ['Hands on the edge, fingers forward', 'Lower until your elbows reach 90 degrees', 'Press back up without shrugging'] },
  // Time.
  { slug: 'plank', name: 'Plank', muscles: ['Core', 'Shoulders'], equipment: ['none'], measure: 'time', cues: ['Elbows under your shoulders', 'Squeeze your glutes', 'Breathe steadily, hips level'] },
];

// ---------------------------------------------------------------- courses

interface VideoLesson {
  title: string;
  summary: string;
  minutes: number;
  equipment: Equipment[];
  /** Chapter titles, spread evenly through the video. */
  chapters: string[];
}

interface Move {
  slug: string;
  sets: number;
  reps?: number;
  /** Timed moves (the plank). */
  seconds?: number;
  rest: number;
}

interface GuidedLesson {
  title: string;
  summary: string;
  minutes: number;
  moves: Move[];
  /** Steps without an exercise (a dead hang, a test attempt), after the moves. */
  extra?: { step: SessionStep; equipment: Equipment[] }[];
}

interface DemoCourse {
  slug: string;
  craft: Craft;
  title: string;
  outcome: string;
  summary: string;
  goal?: string;
  level: Experience;
  access: CraftAccess;
  language: ClassLanguage;
  teacher: TeacherRef;
  challengeHint?: { title: string; goalLabel: string };
  video?: VideoLesson[];
  guided?: GuidedLesson[];
}

export const DEMO_COURSES: DemoCourse[] = [
  // ------------------------------------------------ YogaCraft
  {
    slug: 'yoga-foundations',
    craft: 'yoga',
    title: 'Yoga Foundations',
    outcome: 'Hold standing poses with steady breath',
    summary: 'Five short lessons for complete beginners: how to breathe, stand, balance, move on the floor and rest. Each one builds on the last, and every pose has an easier option.',
    level: 'beginner',
    access: 'free',
    language: 'en',
    teacher: 'yoga.ananya',
    video: [
      { title: 'Breath and posture', summary: 'The slow breath used in every lesson, and how to sit and stand without strain.', minutes: 15, equipment: ['none'], chapters: ['Arrive and settle', 'Belly breathing', 'Sitting tall', 'Standing tall'] },
      { title: 'Standing poses', summary: 'Steady legs and an open chest with three standing poses.', minutes: 20, equipment: ['mat'], chapters: ['Mountain pose', 'Warrior II', 'Triangle', 'Rest'] },
      { title: 'Balance', summary: 'Train your balance with a wall or a chair close by.', minutes: 20, equipment: ['mat'], chapters: ['Find your feet', 'Tree pose', 'Warrior III with support', 'Rest'] },
      { title: 'Floor flow', summary: 'A slow flow on the floor, with blocks to bring the floor closer.', minutes: 25, equipment: ['mat', 'blocks'], chapters: ['Cat and cow', 'Low lunge', 'Seated forward fold', 'Bridge'] },
      { title: 'Rest and reset', summary: 'A quiet lesson to finish the course: long holds, slow breath and a body scan.', minutes: 15, equipment: ['mat'], chapters: ["Supported child's pose", 'Legs up the wall', 'Body scan'] },
    ],
  },
  {
    slug: 'build-your-morning-flow',
    craft: 'yoga',
    title: 'Build your morning flow',
    outcome: 'A morning flow you can do on your own',
    summary: 'Six lessons that build a complete morning sequence one piece at a time, from waking the spine to a full flow you know by heart.',
    level: 'intermediate',
    access: 'premium',
    language: 'hi',
    teacher: 'yoga.ananya',
    video: [
      { title: 'Wake the spine', summary: 'Gentle movement for a stiff back first thing in the morning.', minutes: 15, equipment: ['mat'], chapters: ['Seated breath', 'Cat and cow', 'Side bends'] },
      { title: 'Sun salutation A', summary: 'Each step of the first sun salutation, then slow rounds.', minutes: 20, equipment: ['mat'], chapters: ['Learn each step', 'Slow rounds', 'Rest'] },
      { title: 'Sun salutation B', summary: 'Chair pose and warrior I join the sequence.', minutes: 20, equipment: ['mat'], chapters: ['Chair pose', 'Warrior I', 'Slow rounds'] },
      { title: 'Standing flow', summary: 'Link the standing poses into one steady flow.', minutes: 25, equipment: ['mat'], chapters: ['Warm up', 'Warrior flow', 'Triangle and side angle', 'Rest'] },
      { title: 'Twists and balance', summary: 'Twists to wring out the spine, then balance with a block.', minutes: 20, equipment: ['mat', 'blocks'], chapters: ['Seated twists', 'Tree pose', 'Half moon with a block'] },
      { title: 'Your full morning flow', summary: 'Everything together: the flow you can now do on your own.', minutes: 25, equipment: ['mat'], chapters: ['Wake the spine', 'Sun salutations', 'Standing flow', 'Rest'] },
    ],
  },
  {
    slug: 'hips-and-lower-back',
    craft: 'yoga',
    title: 'Hips and lower back',
    outcome: 'Ease stiffness from long hours of sitting',
    summary: 'Four gentle lessons for tight hips and a tired lower back. Slow, supported and easy to repeat.',
    level: 'beginner',
    access: 'free',
    language: 'kn',
    teacher: 'yoga.ananya',
    video: [
      { title: 'Release the hips', summary: 'Slow stretches for the front and back of the hips.', minutes: 15, equipment: ['mat'], chapters: ['Breathe and settle', 'Figure four', 'Butterfly'] },
      { title: 'Ease the lower back', summary: 'Gentle movement that takes the load off your lower back.', minutes: 15, equipment: ['mat'], chapters: ['Knees to chest', 'Cat and cow', 'Lying twist'] },
      { title: 'Hip openers', summary: 'Deeper hip openers, supported with blocks.', minutes: 20, equipment: ['mat', 'blocks'], chapters: ['Low lunge', 'Lizard with blocks', 'Pigeon on a block'] },
      { title: 'Back care routine', summary: 'A routine to repeat on long sitting days.', minutes: 20, equipment: ['mat', 'strap'], chapters: ['Hamstrings with a strap', 'Bridge', 'Sphinx', 'Rest'] },
    ],
  },
  {
    slug: 'breath-and-balance',
    craft: 'yoga',
    title: 'Breath and balance',
    outcome: 'Calmer breath and steadier balance',
    summary: 'Four lessons that pair breathing practice with balance work, for a steadier body and a quieter mind.',
    level: 'intermediate',
    access: 'premium',
    language: 'en',
    teacher: 'yoga.nikhil',
    video: [
      { title: 'Breath awareness', summary: 'Notice the breath, then lengthen it.', minutes: 10, equipment: ['none'], chapters: ['Notice the breath', 'Longer exhales', 'Box breathing'] },
      { title: 'Balance on one leg', summary: 'Small weight shifts that build up to tree pose.', minutes: 15, equipment: ['mat'], chapters: ['Weight shifts', 'Tree pose', 'Eagle arms'] },
      { title: 'Breath-led flow', summary: 'One breath, one movement.', minutes: 20, equipment: ['mat'], chapters: ['One breath, one move', 'Flow', 'Rest'] },
      { title: 'Calm and steady', summary: 'Balance holds, then a calming breath to finish.', minutes: 15, equipment: ['mat'], chapters: ['Balance holds', 'Alternate nostril breathing', 'Rest'] },
    ],
  },
  // ------------------------------------------------ GymCraft
  {
    slug: 'gym-foundations',
    craft: 'gym',
    title: 'Gym Foundations',
    outcome: 'Learn the main lifts with good form',
    summary: 'Five guided workouts that teach squatting, hinging, pushing, pulling and carrying, with clear sets, reps and rest. Start light and learn the movement first.',
    goal: 'Train with confidence in the gym',
    level: 'beginner',
    access: 'free',
    language: 'en',
    teacher: 'coach.arjun',
    guided: [
      {
        title: 'Squat, push and pull',
        summary: 'The three movements behind most workouts.',
        minutes: 20,
        moves: [
          { slug: 'goblet-squat', sets: 3, reps: 10, rest: 60 },
          { slug: 'push-up', sets: 3, reps: 8, rest: 60 },
          { slug: 'dumbbell-row', sets: 3, reps: 10, rest: 60 },
          { slug: 'plank', sets: 3, seconds: 30, rest: 30 },
        ],
      },
      {
        title: 'Hinge and press',
        summary: 'Hinge at the hips, then press overhead.',
        minutes: 25,
        moves: [
          { slug: 'hip-hinge-drill', sets: 2, reps: 10, rest: 30 },
          { slug: 'romanian-deadlift', sets: 3, reps: 10, rest: 75 },
          { slug: 'overhead-press', sets: 3, reps: 8, rest: 75 },
          { slug: 'dead-bug', sets: 2, reps: 8, rest: 30 },
        ],
      },
      {
        title: 'Machines and the bench',
        summary: 'Your first pulldown and bench press, with light weights.',
        minutes: 25,
        moves: [
          { slug: 'lat-pulldown', sets: 3, reps: 10, rest: 60 },
          { slug: 'bench-press', sets: 3, reps: 8, rest: 90 },
          { slug: 'tricep-dip', sets: 2, reps: 8, rest: 60 },
          { slug: 'lunge', sets: 2, reps: 8, rest: 60 },
          { slug: 'bird-dog', sets: 2, reps: 8, rest: 30 },
        ],
      },
      {
        title: 'Full-body circuit',
        summary: 'Swing, push, squat and carry, moving steadily between them.',
        minutes: 20,
        moves: [
          { slug: 'kettlebell-swing', sets: 3, reps: 12, rest: 60 },
          { slug: 'push-up', sets: 3, reps: 8, rest: 45 },
          { slug: 'goblet-squat', sets: 3, reps: 10, rest: 60 },
          { slug: 'farmer-carry', sets: 3, reps: 2, rest: 60 },
        ],
      },
      {
        title: 'Put it together',
        summary: 'A full workout with everything you have learned.',
        minutes: 30,
        moves: [
          { slug: 'bench-press', sets: 3, reps: 8, rest: 90 },
          { slug: 'dumbbell-row', sets: 3, reps: 10, rest: 60 },
          { slug: 'romanian-deadlift', sets: 3, reps: 10, rest: 75 },
          { slug: 'plank', sets: 3, seconds: 40, rest: 30 },
        ],
      },
    ],
  },
  {
    slug: 'first-pull-up',
    craft: 'gym',
    title: 'First pull-up',
    outcome: 'Build the strength for your first strict pull-up',
    summary: 'Six guided workouts that build pulling strength step by step: hangs, rows, band work and slow negatives, then a test day.',
    goal: 'Your first strict pull-up',
    level: 'beginner',
    access: 'premium',
    language: 'en',
    teacher: 'coach.arjun',
    challengeHint: { title: 'First pull-up', goalLabel: '1 strict pull-up' },
    guided: [
      {
        title: 'Hang and pull-aparts',
        summary: 'Grip strength and shoulder control.',
        minutes: 15,
        moves: [
          { slug: 'band-pull-apart', sets: 3, reps: 15, rest: 45 },
          { slug: 'dead-bug', sets: 2, reps: 8, rest: 30 },
        ],
        extra: [
          {
            step: { title: 'Dead hang', instructions: 'Hang from the bar with straight arms and your shoulders pulled down. Step down before your grip fails.', sets: 3, durationSeconds: 20, restSeconds: 60 },
            equipment: ['pullup_bar'],
          },
        ],
      },
      {
        title: 'Rows for pulling strength',
        summary: 'Rows build the back muscles a pull-up needs.',
        minutes: 20,
        moves: [
          { slug: 'dumbbell-row', sets: 4, reps: 10, rest: 60 },
          { slug: 'band-pull-apart', sets: 3, reps: 15, rest: 45 },
          { slug: 'bird-dog', sets: 2, reps: 8, rest: 30 },
        ],
      },
      {
        title: 'First negatives',
        summary: 'Lower yourself slowly from the top of a pull-up.',
        minutes: 15,
        moves: [
          { slug: 'pull-up-negative', sets: 4, reps: 3, rest: 90 },
          { slug: 'dead-bug', sets: 2, reps: 8, rest: 30 },
          { slug: 'plank', sets: 2, seconds: 30, rest: 30 },
        ],
      },
      {
        title: 'Pulldowns and negatives',
        summary: 'Heavier pulling on the machine, then negatives.',
        minutes: 20,
        moves: [
          { slug: 'lat-pulldown', sets: 3, reps: 10, rest: 60 },
          { slug: 'pull-up-negative', sets: 4, reps: 3, rest: 90 },
        ],
      },
      {
        title: 'Longer negatives',
        summary: 'Slower negatives and more of them.',
        minutes: 20,
        moves: [
          { slug: 'pull-up-negative', sets: 5, reps: 3, rest: 120 },
          { slug: 'dumbbell-row', sets: 3, reps: 8, rest: 60 },
          { slug: 'plank', sets: 3, seconds: 40, rest: 30 },
        ],
      },
      {
        title: 'Test day',
        summary: 'Warm up well, then try for one strict pull-up.',
        minutes: 15,
        moves: [
          { slug: 'band-pull-apart', sets: 2, reps: 15, rest: 45 },
          { slug: 'pull-up-negative', sets: 2, reps: 2, rest: 120 },
        ],
        extra: [
          {
            step: { title: 'Try one strict pull-up', instructions: 'From a dead hang, pull until your chin passes the bar, without swinging. Rest two minutes between tries.', sets: 3, reps: 1, restSeconds: 120 },
            equipment: ['pullup_bar'],
          },
        ],
      },
    ],
  },
  {
    slug: 'dumbbell-strength-at-home',
    craft: 'gym',
    title: 'Dumbbell strength at home',
    outcome: 'Get stronger at home with one pair of dumbbells',
    summary: 'Four guided workouts with a pair of dumbbells and a little floor space. No bench, no machines.',
    goal: 'Full-body strength with a pair of dumbbells',
    level: 'beginner',
    access: 'free',
    language: 'hi',
    teacher: 'coach.arjun',
    guided: [
      {
        title: 'Legs and back',
        summary: 'Squats, rows and bridges.',
        minutes: 20,
        moves: [
          { slug: 'goblet-squat', sets: 3, reps: 10, rest: 60 },
          { slug: 'dumbbell-row', sets: 3, reps: 10, rest: 60 },
          { slug: 'glute-bridge', sets: 3, reps: 12, rest: 45 },
        ],
      },
      {
        title: 'Shoulders and arms',
        summary: 'Presses, curls and push-ups.',
        minutes: 15,
        moves: [
          { slug: 'overhead-press', sets: 3, reps: 8, rest: 60 },
          { slug: 'bicep-curl', sets: 3, reps: 10, rest: 45 },
          { slug: 'push-up', sets: 2, reps: 8, rest: 45 },
        ],
      },
      {
        title: 'Hinge and lunge',
        summary: 'The back of the legs, then single-leg work.',
        minutes: 20,
        moves: [
          { slug: 'romanian-deadlift', sets: 3, reps: 10, rest: 75 },
          { slug: 'lunge', sets: 3, reps: 8, rest: 60 },
          { slug: 'dead-bug', sets: 2, reps: 8, rest: 30 },
        ],
      },
      {
        title: 'Full body at home',
        summary: 'Everything together in one workout.',
        minutes: 25,
        moves: [
          { slug: 'goblet-squat', sets: 3, reps: 10, rest: 60 },
          { slug: 'overhead-press', sets: 3, reps: 8, rest: 60 },
          { slug: 'dumbbell-row', sets: 3, reps: 10, rest: 60 },
          { slug: 'farmer-carry', sets: 3, reps: 2, rest: 60 },
          { slug: 'plank', sets: 3, seconds: 30, rest: 30 },
        ],
      },
    ],
  },
  {
    slug: 'lower-body-power',
    craft: 'gym',
    title: 'Lower body power',
    outcome: 'Stronger legs and a powerful hip drive',
    summary: 'Four guided workouts for stronger legs and hips: hinges, swings, lunges and squats, a little heavier each week.',
    goal: 'Squat, hinge and swing with power',
    level: 'intermediate',
    access: 'premium',
    language: 'en',
    teacher: 'coach.aditi',
    guided: [
      {
        title: 'Hinge power',
        summary: 'Hinge drills, swings and deadlifts.',
        minutes: 25,
        moves: [
          { slug: 'hip-hinge-drill', sets: 2, reps: 10, rest: 30 },
          { slug: 'kettlebell-swing', sets: 4, reps: 12, rest: 60 },
          { slug: 'romanian-deadlift', sets: 3, reps: 8, rest: 90 },
        ],
      },
      {
        title: 'Single-leg strength',
        summary: 'One leg at a time, then both together.',
        minutes: 25,
        moves: [
          { slug: 'lunge', sets: 4, reps: 8, rest: 60 },
          { slug: 'glute-bridge', sets: 3, reps: 15, rest: 45 },
          { slug: 'goblet-squat', sets: 3, reps: 8, rest: 75 },
        ],
      },
      {
        title: 'Swings and squats',
        summary: 'Higher-rep swings and heavier squats.',
        minutes: 30,
        moves: [
          { slug: 'kettlebell-swing', sets: 5, reps: 15, rest: 60 },
          { slug: 'goblet-squat', sets: 4, reps: 8, rest: 90 },
          { slug: 'plank', sets: 3, seconds: 45, rest: 30 },
        ],
      },
      {
        title: 'Lower body test',
        summary: 'Heavier sets to see how far you have come.',
        minutes: 30,
        moves: [
          { slug: 'romanian-deadlift', sets: 4, reps: 6, rest: 120 },
          { slug: 'lunge', sets: 3, reps: 10, rest: 75 },
          { slug: 'kettlebell-swing', sets: 3, reps: 20, rest: 60 },
        ],
      },
    ],
  },
];

/** Every guided lesson's session id, so a re-run can remove them. */
export const demoCraftSessionIds = () =>
  DEMO_COURSES.flatMap((c) => (c.guided ?? []).map((_, i) => demoId(`craft-session:${c.slug}:${i + 1}`)));

// ---------------------------------------------------------------- live classes

interface DemoSeries {
  key: string;
  craft: Craft;
  teacher: TeacherRef;
  title: string;
  weekdays: number[];
  localTime: string;
  durationMin: number;
  language: ClassLanguage;
  level: Experience;
  access: CraftAccess;
  /** The Jitsi room: https://meet.jit.si/FitCraftDemo-<room>. */
  room: string;
}

export const DEMO_SERIES: DemoSeries[] = [
  { key: 'morning-yoga-ananya', craft: 'yoga', teacher: 'yoga.ananya', title: 'Morning Yoga with Ananya', weekdays: [1, 2, 3, 4, 5, 6], localTime: '06:30', durationMin: 25, language: 'kn', level: 'beginner', access: 'free', room: 'MorningYogaWithAnanya' },
  { key: 'evening-unwind', craft: 'yoga', teacher: 'yoga.ananya', title: 'Evening unwind', weekdays: [1, 2, 3, 4, 5], localTime: '19:00', durationMin: 30, language: 'hi', level: 'beginner', access: 'premium', room: 'EveningUnwind' },
  { key: 'strength-basics-arjun', craft: 'gym', teacher: 'coach.arjun', title: 'Strength Basics with Arjun', weekdays: [1, 2, 3, 4, 5, 6], localTime: '07:00', durationMin: 30, language: 'en', level: 'beginner', access: 'free', room: 'StrengthBasicsWithArjun' },
  { key: 'pull-up-clinic', craft: 'gym', teacher: 'coach.arjun', title: 'Pull-up clinic', weekdays: [2, 4], localTime: '18:30', durationMin: 40, language: 'en', level: 'intermediate', access: 'premium', room: 'PullUpClinic' },
];

/** The series whose most recent past class has a replay. */
export const DEMO_REPLAY_SERIES = ['morning-yoga-ananya', 'strength-basics-arjun'];

/** Days the seed makes classes for, today included. */
export const DEMO_CLASS_DAYS = 7;

// ---------------------------------------------------------------- seeding

/** Removes the sample practice content: series and classes, courses (with lessons and everyone's progress on them), their sessions and the exercises. */
export async function clearDemoCrafts(tx: Tx): Promise<void> {
  const lessonSessions = await tx
    .select({ id: courseLessons.sessionId })
    .from(courseLessons)
    .where(and(eq(courseLessons.isDemo, true), isNotNull(courseLessons.sessionId)));
  await tx.delete(liveClassSeries).where(eq(liveClassSeries.isDemo, true));
  await tx.delete(liveClasses).where(eq(liveClasses.isDemo, true));
  await tx.delete(courses).where(eq(courses.isDemo, true));
  const sessionIds = [...new Set([...lessonSessions.map((r) => r.id).filter((x): x is string => !!x), ...demoCraftSessionIds()])];
  await tx.delete(sessions).where(and(inArray(sessions.id, sessionIds), eq(sessions.isDemo, true)));
  await tx.delete(exercises).where(eq(exercises.isDemo, true));
}

/** Chapter marks spread evenly through a video, on whole 10 seconds. */
function chaptersOf(titles: readonly string[], seconds: number): LessonChapter[] {
  return titles.map((title, i) => ({ title, atSeconds: Math.round((i * seconds) / titles.length / 10) * 10 }));
}

/** A guided lesson's steps: a warm-up, each move with its sets, reps (or time) and rest, any extra steps, a cool-down. */
function guidedSteps(lesson: GuidedLesson, bySlug: ReadonlyMap<string, DemoExercise>): SessionStep[] {
  return [
    { title: 'Warm-up', instructions: 'Five minutes of easy movement: march on the spot, circle your arms and do a few slow squats.', durationSeconds: 300 },
    ...lesson.moves.map((m): SessionStep => {
      const ex = bySlug.get(m.slug)!;
      return {
        title: ex.name,
        instructions: `${ex.cues.join('. ')}.`,
        exerciseSlug: ex.slug,
        sets: m.sets,
        ...(m.seconds ? { durationSeconds: m.seconds } : { reps: m.reps }),
        restSeconds: m.rest,
      };
    }),
    ...(lesson.extra ?? []).map((x) => x.step),
    { title: 'Cool-down', instructions: 'Walk easily for a minute, then stretch the muscles you worked. Breathe slowly.', durationSeconds: 180 },
  ];
}

/** What a guided lesson needs: its exercises' equipment and its extra steps' (none means body weight only). */
function guidedEquipment(lesson: GuidedLesson, bySlug: ReadonlyMap<string, DemoExercise>): Equipment[] {
  const needed = new Set<Equipment>([...lesson.moves.flatMap((m) => kitNeeded(bySlug.get(m.slug)!.equipment)), ...(lesson.extra ?? []).flatMap((x) => kitNeeded(x.equipment))]);
  const out = EQUIPMENT.filter((e) => needed.has(e));
  return out.length ? out : ['none'];
}

export interface DemoCraftsMade {
  teachers: number;
  courses: number;
  lessons: number;
  exercises: number;
  series: number;
  classes: number;
}

/**
 * Creates the sample teachers, exercises, courses, lessons (with sessions for
 * the guided ones), live class series and their classes. Run
 * `clearDemoCrafts` first.
 */
export async function seedDemoCrafts(tx: Tx, people: { handleOf: (handle: string) => string }, now: number): Promise<DemoCraftsMade> {
  const media = CRAFTS_MEDIA;

  // ------------------------------------------------------------ teachers
  await tx.insert(users).values(
    DEMO_CRAFT_TEACHERS.map((x, i) => ({
      id: demoId(`expert:${x.handle}`),
      handle: people.handleOf(x.handle),
      displayName: x.name,
      bio: `${x.headline} · ${x.city}`,
      isDemo: true,
      onboardedAt: new Date(now - (80 + i) * DAY_MS),
      createdAt: new Date(now - (80 + i) * DAY_MS),
    })),
  );
  await tx.insert(experts).values(
    DEMO_CRAFT_TEACHERS.map((x) => ({
      userId: demoId(`expert:${x.handle}`),
      discipline: x.discipline,
      headline: x.headline,
      biography: x.biography,
      languages: x.languages,
      areas: x.areas,
      services: [{ title: 'YogaCraft and GymCraft classes', format: 'In the app' }],
      credentials: [{ title: x.credential, issuer: 'Sample credential (demo)', year: 2019 }],
      availabilityNote: 'Sample teacher for the demo. Not available for bookings.',
      verifiedAt: new Date(now - 60 * DAY_MS),
      // Kept out of the real expert directory.
      isListed: false,
    })),
  );
  // Club experts teach a course each when the clubs demo made them; otherwise the sample teachers do.
  const clubExperts = ['yoga.nikhil', 'coach.aditi'];
  const present = new Set(
    (
      await tx
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.id, clubExperts.map((h) => demoId(`expert:${h}`))))
    ).map((r) => r.id),
  );
  const teacherId = (ref: TeacherRef) => {
    const id = demoId(`expert:${ref}`);
    return present.has(id) || !clubExperts.includes(ref) ? id : demoId(`expert:${FALLBACK[ref]}`);
  };

  // ------------------------------------------------------------ exercises
  await tx
    .insert(exercises)
    .values(
      DEMO_EXERCISES.map((x) => ({
        id: demoId(`exercise:${x.slug}`),
        slug: x.slug,
        name: x.name,
        muscles: x.muscles,
        equipment: x.equipment,
        cues: x.cues,
        posterUrl: https(media.exercise[x.slug]?.poster),
        videoUrl: https(media.exercise[x.slug]?.video),
        measure: x.measure,
        isDemo: true,
      })),
    )
    .onConflictDoNothing();
  const bySlug = new Map(DEMO_EXERCISES.map((x) => [x.slug, x]));

  // ------------------------------------------------------------ courses and lessons
  let lessonCount = 0;
  const positionIn: Record<Craft, number> = { yoga: 0, gym: 0 };
  for (const c of DEMO_COURSES) {
    const courseId = demoId(`craft-course:${c.slug}`);
    const teacher = teacherId(c.teacher);
    positionIn[c.craft] += 1;
    await tx.insert(courses).values({
      id: courseId,
      slug: c.slug,
      craft: c.craft,
      title: c.title,
      outcome: c.outcome,
      summary: c.summary,
      goal: c.goal ?? null,
      level: c.level,
      access: c.access,
      language: c.language,
      teacherId: teacher,
      coverUrl: https(media.cover[c.slug]),
      challengeHint: c.challengeHint ?? null,
      position: positionIn[c.craft],
      state: 'published',
      isDemo: true,
      createdAt: new Date(now - 30 * DAY_MS),
    });

    for (const [i, l] of (c.video ?? []).entries()) {
      const key = lessonKey(c.slug, i + 1);
      await tx.insert(courseLessons).values({
        id: demoId(`craft-lesson:${c.slug}:${i + 1}`),
        courseId,
        position: i + 1,
        title: l.title,
        summary: l.summary,
        kind: 'video',
        videoUrl: https(media.video[key]),
        posterUrl: https(media.poster[key]),
        chapters: chaptersOf(l.chapters, l.minutes * 60),
        durationSeconds: l.minutes * 60,
        equipment: l.equipment,
        isDemo: true,
      });
      lessonCount++;
    }

    for (const [i, l] of (c.guided ?? []).entries()) {
      const key = lessonKey(c.slug, i + 1);
      const sessionId = demoId(`craft-session:${c.slug}:${i + 1}`);
      const equipment = guidedEquipment(l, bySlug);
      await tx.insert(sessions).values({
        id: sessionId,
        kind: c.craft,
        title: `${c.title} · ${l.title}`,
        summary: l.summary,
        goal: c.goal ?? null,
        level: c.level,
        durationMinutes: l.minutes,
        equipment: kitNeeded(equipment).map((e) => EQUIPMENT_LABEL[e].toLowerCase()),
        focus: ['strength'],
        prerequisites: 'Warm up first. Choose a weight you could lift a few more times, and stop if anything hurts.',
        steps: guidedSteps(l, bySlug),
        coverKey: https(media.poster[key]),
        instructorId: teacher,
        state: 'published',
        isDemo: true,
      });
      await tx.insert(courseLessons).values({
        id: demoId(`craft-lesson:${c.slug}:${i + 1}`),
        courseId,
        position: i + 1,
        title: l.title,
        summary: l.summary,
        kind: 'guided',
        sessionId,
        posterUrl: https(media.poster[key]),
        durationSeconds: l.minutes * 60,
        equipment,
        isDemo: true,
      });
      lessonCount++;
    }
  }

  // ------------------------------------------------------------ live classes
  const today = localDateOf(new Date(now), TZ);
  let classCount = 0;
  for (const s of DEMO_SERIES) {
    const series: SeriesFacts = {
      id: demoId(`class-series:${s.key}`),
      craft: s.craft,
      teacherId: teacherId(s.teacher),
      title: s.title,
      weekdays: s.weekdays,
      localTime: s.localTime,
      timeZone: TZ,
      durationMin: s.durationMin,
      language: s.language,
      level: s.level,
      access: s.access,
      meetingUrl: `https://meet.jit.si/FitCraftDemo-${s.room}`,
      isDemo: true,
    };
    await tx.insert(liveClassSeries).values({ ...series, weekdays: [...series.weekdays], createdAt: new Date(now - 30 * DAY_MS) });
    const upcoming = seriesStarts(series, today, addDays(today, DEMO_CLASS_DAYS - 1)).map((at) => classFromSeries(series, at));
    // The most recent class before today, with the teacher's replay.
    const past = DEMO_REPLAY_SERIES.includes(s.key) ? seriesStarts(series, addDays(today, -7), addDays(today, -1)).at(-1) : undefined;
    const rows = [...(past ? [classFromSeries(series, past, https(media.replay[s.key]))] : []), ...upcoming];
    await tx.insert(liveClasses).values(rows.map((r) => ({ ...r, id: demoId(`class:${s.key}:${r.startsAt.toISOString()}`), createdAt: new Date(now - 7 * DAY_MS) })));
    classCount += rows.length;
  }

  return {
    teachers: DEMO_CRAFT_TEACHERS.length,
    courses: DEMO_COURSES.length,
    lessons: lessonCount,
    exercises: DEMO_EXERCISES.length,
    series: DEMO_SERIES.length,
    classes: classCount,
  };
}
