/**
 * Media for the sample YogaCraft and GymCraft content (`pnpm db:seed --demo`).
 *
 * Every value is licence-checked media (Pexels, Unsplash or Mixkit) as an
 * absolute `https://` URL, credited per key in docs/credits-crafts.json; `null`
 * means no true match was found (the dead-bug and hip-hinge-drill exercises,
 * and the farmer-carry video). Anything that is not an https URL is treated as
 * missing, and the API and the app work without media (posters, covers and
 * videos come back as null). Re-run the demo seed after changing it.
 *
 * Keys:
 * - `cover`: course slug → the course cover image.
 * - `poster`: lesson key `<course slug>/<lesson position>` → the lesson poster image.
 * - `video`: lesson key → the lesson video. YogaCraft lessons only; GymCraft
 *   lessons are guided steps and have no video.
 * - `exercise`: exercise slug → `{ poster, video }`; the video is a short
 *   looping form demonstration.
 * - `replay`: live class series key → a replay video for the two sample past
 *   classes (Morning Yoga with Ananya, Strength Basics with Arjun).
 */
export interface CraftsMedia {
  cover: Record<string, string | null>;
  poster: Record<string, string | null>;
  video: Record<string, string | null>;
  exercise: Record<string, { poster: string | null; video: string | null }>;
  replay: Record<string, string | null>;
}

export const CRAFTS_MEDIA: CraftsMedia = {
  cover: {
    // YogaCraft
    'yoga-foundations':
      'https://images.pexels.com/photos/6648798/pexels-photo-6648798.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'build-your-morning-flow':
      'https://images.pexels.com/photos/4239238/pexels-photo-4239238.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'hips-and-lower-back':
      'https://images.pexels.com/photos/13849184/pexels-photo-13849184.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'breath-and-balance':
      'https://images.pexels.com/photos/8853910/pexels-photo-8853910.jpeg?auto=compress&cs=tinysrgb&w=1200',
    // GymCraft
    'gym-foundations':
      'https://images.pexels.com/photos/27810162/pexels-photo-27810162.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'first-pull-up':
      'https://images.pexels.com/photos/6389082/pexels-photo-6389082.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'dumbbell-strength-at-home':
      'https://images.pexels.com/photos/3931367/pexels-photo-3931367.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'lower-body-power':
      'https://images.unsplash.com/photo-1784798228092-659924b1a15b?auto=format&fit=crop&w=1200&q=80',
  },

  poster: {
    'yoga-foundations/1':
      'https://images.pexels.com/videos/31794200/pexels-photo-31794200.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'yoga-foundations/2':
      'https://images.pexels.com/videos/4352406/asana-body-meditation-yoga-4352406.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'yoga-foundations/3':
      'https://images.pexels.com/videos/6933190/anxiety-appartment-aromatherapy-awake-6933190.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'yoga-foundations/4':
      'https://images.pexels.com/videos/31794150/pexels-photo-31794150.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'yoga-foundations/5':
      'https://images.pexels.com/videos/31794218/pexels-photo-31794218.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'build-your-morning-flow/1':
      'https://images.pexels.com/videos/31794269/pexels-photo-31794269.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'build-your-morning-flow/2':
      'https://images.pexels.com/videos/31794194/pexels-photo-31794194.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'build-your-morning-flow/3':
      'https://images.pexels.com/videos/31794240/pexels-photo-31794240.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'build-your-morning-flow/4':
      'https://images.pexels.com/videos/4352406/asana-body-meditation-yoga-4352406.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'build-your-morning-flow/5':
      'https://images.pexels.com/videos/6933190/anxiety-appartment-aromatherapy-awake-6933190.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'build-your-morning-flow/6':
      'https://images.pexels.com/videos/31794150/pexels-photo-31794150.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'hips-and-lower-back/1':
      'https://images.pexels.com/videos/31794200/pexels-photo-31794200.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'hips-and-lower-back/2':
      'https://images.pexels.com/videos/31794269/pexels-photo-31794269.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'hips-and-lower-back/3':
      'https://images.pexels.com/videos/31794240/pexels-photo-31794240.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'hips-and-lower-back/4':
      'https://images.pexels.com/videos/31794194/pexels-photo-31794194.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'breath-and-balance/1':
      'https://images.pexels.com/videos/31794200/pexels-photo-31794200.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'breath-and-balance/2':
      'https://images.pexels.com/videos/6933190/anxiety-appartment-aromatherapy-awake-6933190.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'breath-and-balance/3':
      'https://images.pexels.com/videos/6322773/pexels-photo-6322773.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'breath-and-balance/4':
      'https://images.pexels.com/videos/6438119/pexels-photo-6438119.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'gym-foundations/1': 'https://assets.mixkit.co/videos/52106/52106-thumb-720-0.jpg',
    'gym-foundations/2':
      'https://images.pexels.com/videos/7674502/pexels-photo-7674502.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'gym-foundations/3':
      'https://images.pexels.com/videos/12188783/pexels-photo-12188783.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'gym-foundations/4': 'https://assets.mixkit.co/videos/4506/4506-thumb-720-0.jpg',
    'gym-foundations/5':
      'https://images.pexels.com/videos/5320004/pexels-photo-5320004.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'first-pull-up/1':
      'https://images.pexels.com/photos/9644816/pexels-photo-9644816.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'first-pull-up/2':
      'https://images.pexels.com/videos/5319424/pexels-photo-5319424.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'first-pull-up/3':
      'https://images.pexels.com/videos/6389831/pexels-photo-6389831.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'first-pull-up/4':
      'https://images.pexels.com/videos/12188783/pexels-photo-12188783.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'first-pull-up/5':
      'https://images.unsplash.com/photo-1604233098531-90b71b1b17a6?auto=format&fit=crop&w=1200&q=80',
    'first-pull-up/6':
      'https://images.pexels.com/photos/6388976/pexels-photo-6388976.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'dumbbell-strength-at-home/1':
      'https://images.pexels.com/photos/669580/pexels-photo-669580.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'dumbbell-strength-at-home/2':
      'https://images.pexels.com/videos/6389563/pexels-photo-6389563.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'dumbbell-strength-at-home/3':
      'https://images.pexels.com/videos/7674502/pexels-photo-7674502.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'dumbbell-strength-at-home/4':
      'https://images.pexels.com/photos/4793215/pexels-photo-4793215.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'lower-body-power/1':
      'https://images.pexels.com/photos/19494977/pexels-photo-19494977.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'lower-body-power/2': 'https://assets.mixkit.co/videos/52110/52110-thumb-720-0.jpg',
    'lower-body-power/3': 'https://assets.mixkit.co/videos/4506/4506-thumb-720-0.jpg',
    'lower-body-power/4':
      'https://images.pexels.com/photos/6628962/pexels-photo-6628962.jpeg?auto=compress&cs=tinysrgb&w=1200',
  },

  video: {
    'yoga-foundations/1':
      'https://videos.pexels.com/video-files/31794200/13544703_1280_720_24fps.mp4',
    'yoga-foundations/2':
      'https://videos.pexels.com/video-files/4352406/4352406-hd_1280_720_25fps.mp4',
    'yoga-foundations/3':
      'https://videos.pexels.com/video-files/6933190/6933190-hd_1280_720_25fps.mp4',
    'yoga-foundations/4':
      'https://videos.pexels.com/video-files/31794150/13544689_1280_720_24fps.mp4',
    'yoga-foundations/5':
      'https://videos.pexels.com/video-files/31794218/13544538_1280_720_24fps.mp4',
    'build-your-morning-flow/1':
      'https://videos.pexels.com/video-files/31794269/13544610_1280_720_24fps.mp4',
    'build-your-morning-flow/2':
      'https://videos.pexels.com/video-files/31794194/13544661_1280_720_24fps.mp4',
    'build-your-morning-flow/3':
      'https://videos.pexels.com/video-files/31794240/13544748_1280_720_24fps.mp4',
    'build-your-morning-flow/4':
      'https://videos.pexels.com/video-files/4352406/4352406-hd_1280_720_25fps.mp4',
    'build-your-morning-flow/5':
      'https://videos.pexels.com/video-files/6933190/6933190-hd_1280_720_25fps.mp4',
    'build-your-morning-flow/6':
      'https://videos.pexels.com/video-files/31794150/13544689_1280_720_24fps.mp4',
    'hips-and-lower-back/1':
      'https://videos.pexels.com/video-files/31794200/13544703_1280_720_24fps.mp4',
    'hips-and-lower-back/2':
      'https://videos.pexels.com/video-files/31794269/13544610_1280_720_24fps.mp4',
    'hips-and-lower-back/3':
      'https://videos.pexels.com/video-files/31794240/13544748_1280_720_24fps.mp4',
    'hips-and-lower-back/4':
      'https://videos.pexels.com/video-files/31794194/13544661_1280_720_24fps.mp4',
    'breath-and-balance/1':
      'https://videos.pexels.com/video-files/31794200/13544703_1280_720_24fps.mp4',
    'breath-and-balance/2':
      'https://videos.pexels.com/video-files/6933190/6933190-hd_1280_720_25fps.mp4',
    'breath-and-balance/3':
      'https://videos.pexels.com/video-files/6322773/6322773-hd_1366_720_30fps.mp4',
    'breath-and-balance/4':
      'https://videos.pexels.com/video-files/6438119/6438119-hd_1280_720_25fps.mp4',
  },

  exercise: {
    'dumbbell-row': {
      poster:
        'https://images.pexels.com/videos/5319424/pexels-photo-5319424.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/5319424/5319424-hd_1280_720_25fps.mp4',
    },
    'goblet-squat': {
      poster: 'https://assets.mixkit.co/videos/52106/52106-thumb-720-0.jpg',
      video: 'https://assets.mixkit.co/videos/52106/52106-720.mp4',
    },
    'romanian-deadlift': {
      poster:
        'https://images.pexels.com/videos/7674502/pexels-photo-7674502.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/7674502/7674502-hd_1366_720_25fps.mp4',
    },
    'bench-press': {
      poster:
        'https://images.pexels.com/videos/5320004/pexels-photo-5320004.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/5320004/5320004-hd_1280_720_25fps.mp4',
    },
    'lat-pulldown': {
      poster:
        'https://images.pexels.com/videos/12188783/pexels-photo-12188783.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/12188783/12188783-hd_1280_720_25fps.mp4',
    },
    'overhead-press': {
      poster:
        'https://images.pexels.com/videos/4367541/barbell-dumbbells-exercise-bike-fitness-equipment-4367541.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/4367541/4367541-hd_1280_720_30fps.mp4',
    },
    lunge: {
      poster: 'https://assets.mixkit.co/videos/52110/52110-thumb-720-0.jpg',
      video: 'https://assets.mixkit.co/videos/52110/52110-720.mp4',
    },
    'bicep-curl': {
      poster:
        'https://images.pexels.com/videos/6389563/pexels-photo-6389563.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/6389563/6389563-hd_1280_720_25fps.mp4',
    },
    'kettlebell-swing': {
      poster: 'https://assets.mixkit.co/videos/4506/4506-thumb-720-0.jpg',
      video: 'https://assets.mixkit.co/videos/4506/4506-720.mp4',
    },
    'farmer-carry': {
      poster:
        'https://images.pexels.com/photos/4793215/pexels-photo-4793215.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: null,
    },
    'push-up': {
      poster:
        'https://images.pexels.com/videos/6389834/pexels-photo-6389834.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/6389834/6389834-hd_1280_720_25fps.mp4',
    },
    'glute-bridge': {
      poster:
        'https://images.pexels.com/videos/6525487/exercises-girl-sport-sporty-6525487.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/6525487/6525487-hd_1280_720_25fps.mp4',
    },
    'band-pull-apart': {
      poster:
        'https://images.pexels.com/videos/6892542/pexels-photo-6892542.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/6892542/6892542-hd_1280_720_25fps.mp4',
    },
    'pull-up-negative': {
      poster:
        'https://images.pexels.com/videos/6389831/pexels-photo-6389831.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/6389831/6389831-hd_1280_720_25fps.mp4',
    },
    'bird-dog': {
      poster:
        'https://images.pexels.com/videos/6437929/pexels-photo-6437929.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/6437929/6437929-hd_720_1280_30fps.mp4',
    },
    'dead-bug': { poster: null, video: null },
    'hip-hinge-drill': { poster: null, video: null },
    'tricep-dip': {
      poster:
        'https://images.pexels.com/videos/4804798/pexels-photo-4804798.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/4804798/4804798-hd_1280_720_25fps.mp4',
    },
    plank: {
      poster:
        'https://images.pexels.com/videos/6286164/pexels-photo-6286164.jpeg?auto=compress&cs=tinysrgb&w=1200',
      video: 'https://videos.pexels.com/video-files/6286164/6286164-hd_1280_720_30fps.mp4',
    },
  },

  replay: {
    'morning-yoga-ananya':
      'https://videos.pexels.com/video-files/4352405/4352405-hd_1280_720_25fps.mp4',
    'strength-basics-arjun':
      'https://videos.pexels.com/video-files/6388870/6388870-hd_1280_720_25fps.mp4',
  },
};
