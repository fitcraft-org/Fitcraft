/**
 * Media for the sample Explore content (`pnpm db:seed --demo`): the sample
 * reels' videos and posters, and the sample real stories' covers.
 *
 * Every value is licence-checked stock media from Pexels (Pexels License) as an
 * absolute `https://` URL, credited per key in docs/credits-explore.json. On
 * 2026-11-21 each video returned HTTP 200 as `video/mp4` and each image as
 * `image/jpeg` (curl -sIL); duration and size were read from each file.
 * Anything that is not an https URL is treated as missing, and the API and app
 * work without it (the seed skips a reel with no video). Re-run the demo seed
 * after changing it.
 *
 * - `reel`: clip key → a portrait clip (720×1280, or the smallest portrait
 *   rendition under 1280 px tall when the 720 file is heavy) with its poster
 *   frame. Cool, understated looks; nobody faces the camera to endorse
 *   anything. A sample member "posts" each one, so prefer backs, hands, feet,
 *   distant figures and point-of-view shots.
 * - `cover`: story key → a scenery or object photo for a sample real story.
 *   Never a stock face as the protagonist, never a before-and-after body.
 *
 * Licence notes (docs/credits-explore.json): identifiable people in stock clips
 * must not appear to endorse FitCraft or any claim, never carry quotes, and
 * are replaced with consented member media before a public launch.
 */
export interface ExploreClip {
  /** A direct https mp4 (H.264), portrait. */
  video: string;
  /** The clip's poster frame (JPEG). */
  poster: string;
  durationSeconds: number;
  width: number;
  height: number;
}

export interface ExploreMedia {
  reel: Record<string, ExploreClip | null>;
  cover: Record<string, string | null>;
}

export const EXPLORE_MEDIA: ExploreMedia = {
  reel: {
    // A distant runner on a park path under a grey sky.
    'run-overcast-park': {
      video: 'https://videos.pexels.com/video-files/29639948/12752369_720_1280_60fps.mp4',
      poster: 'https://images.pexels.com/videos/29639948/running-29639948.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 6.77,
      width: 720,
      height: 1280,
    },
    // A runner far down a wet, narrow city street on a rainy day.
    'run-rain-street': {
      video: 'https://videos.pexels.com/video-files/5310850/5310850-hd_720_1280_50fps.mp4',
      poster: 'https://images.pexels.com/videos/5310850/pexels-photo-5310850.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 10.68,
      width: 720,
      height: 1280,
    },
    // A barbell back squat, seen from behind.
    'squat-depth': {
      video: 'https://videos.pexels.com/video-files/35585574/15079370_720_1280_30fps.mp4',
      poster: 'https://images.pexels.com/videos/35585574/pexels-photo-35585574.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 14.9,
      width: 720,
      height: 1280,
    },
    // Dumbbell lunges, seen from behind.
    'lunge-knee-track': {
      video: 'https://videos.pexels.com/video-files/35585591/15079558_720_1280_30fps.mp4',
      poster: 'https://images.pexels.com/videos/35585591/pexels-photo-35585591.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 12.5,
      width: 720,
      height: 1280,
    },
    // Hands gripping a barbell in a dim gym; no face in frame.
    'barbell-grip': {
      video: 'https://videos.pexels.com/video-files/5319754/5319754-hd_720_1280_25fps.mp4',
      poster: 'https://images.pexels.com/videos/5319754/pexels-photo-5319754.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 15.4,
      width: 720,
      height: 1280,
    },
    // Cat and cow on a mat on a wooden deck, face down.
    'yoga-cat-cow': {
      video: 'https://videos.pexels.com/video-files/7662722/7662722-hd_720_1280_24fps.mp4',
      poster: 'https://images.pexels.com/videos/7662722/assana-beautiful-calm-copy-space-7662722.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 22.62,
      width: 720,
      height: 1280,
    },
    // Cobra on a pale mat in a bright white room, side on.
    'yoga-cobra-light': {
      video: 'https://videos.pexels.com/video-files/6437925/6437925-hd_720_1280_30fps.mp4',
      poster: 'https://images.pexels.com/videos/6437925/pexels-photo-6437925.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 10.01,
      width: 720,
      height: 1280,
    },
    // Looking down at trainers on a grey gravel road (point of view). 540×960: the 720 file is 10 MB.
    'walk-gravel-pov': {
      video: 'https://videos.pexels.com/video-files/32525299/13870301_540_960_30fps.mp4',
      poster: 'https://images.pexels.com/videos/32525299/pexels-photo-32525299.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 9.07,
      width: 540,
      height: 960,
    },
    // Two cyclists from behind on a long bridge under a grey sky.
    'ride-city-bridge': {
      video: 'https://videos.pexels.com/video-files/37703571/15987237_720_1280_30fps.mp4',
      poster: 'https://images.pexels.com/videos/37703571/pexels-photo-37703571.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 8.44,
      width: 720,
      height: 1280,
    },
    // A back view: hands clasped behind to open the chest and shoulders.
    'mobility-shoulders': {
      video: 'https://videos.pexels.com/video-files/6446268/6446268-hd_720_1280_25fps.mp4',
      poster: 'https://images.pexels.com/videos/6446268/a-glass-of-water-afro-after-shower-alarm-6446268.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 17.68,
      width: 720,
      height: 1280,
    },
    // Hands tying running shoes on a track.
    'first-run-laces': {
      video: 'https://videos.pexels.com/video-files/8456210/8456210-hd_720_1280_25fps.mp4',
      poster: 'https://images.pexels.com/videos/8456210/pexels-photo-8456210.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 11.24,
      width: 720,
      height: 1280,
    },
    // A small group warming up together in a white studio. 506×960: the next rendition up is 720×1366.
    'group-mobility-class': {
      video: 'https://videos.pexels.com/video-files/7894314/7894314-sd_506_960_25fps.mp4',
      poster: 'https://images.pexels.com/videos/7894314/pexels-photo-7894314.jpeg?auto=compress&cs=tinysrgb&w=1080',
      durationSeconds: 23.08,
      width: 506,
      height: 960,
    },
  },

  cover: {
    // A foggy, tree-lined park path at dawn.
    vikram: 'https://images.pexels.com/photos/34751709/pexels-photo-34751709.jpeg?auto=compress&cs=tinysrgb&w=1200',
    // An empty road into the mist.
    karan: 'https://images.pexels.com/photos/3876469/pexels-photo-3876469.jpeg?auto=compress&cs=tinysrgb&w=1200',
    // A Kerala rice meal on a banana leaf.
    divya: 'https://images.pexels.com/photos/13243817/pexels-photo-13243817.jpeg?auto=compress&cs=tinysrgb&w=1200',
    // A pram on a path, in black and white.
    lucia: 'https://images.pexels.com/photos/20322580/pexels-photo-20322580.jpeg?auto=compress&cs=tinysrgb&w=1200',
    // Two hex dumbbells on a grey floor.
    maggie: 'https://images.pexels.com/photos/29224210/pexels-photo-29224210.jpeg?auto=compress&cs=tinysrgb&w=1200',
  },
};
