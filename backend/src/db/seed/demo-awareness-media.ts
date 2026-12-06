/**
 * Media and research sources for the sample Awareness page (`pnpm db:seed --demo`).
 *
 * Every media value is licence-checked stock media from Pexels (Pexels License) as an
 * absolute `https://` URL, credited per key in docs/credits-awareness.json. Two recipes
 * have no true-match clip, so they keep `video: null` with a still as the poster
 * (diet-curd-rice, diet-sleep-snack). Anything that is not an https URL is treated as
 * missing; the API and app work without it. Re-run the demo seed after changing it.
 *
 * - `clip`: content key → `{ video, poster }`, a cool, understated stock clip
 *   (Pexels, Unsplash or Mixkit) standing in for the sample talk.
 * - `speaker`: speaker key → a portrait. Stock models stand in for fictional sample
 *   experts (never a famous face): keep them labelled Sample, and never attach real
 *   quotes, credentials or endorsements to them.
 * - `source`: research key → a REAL publication or guideline that exists, with its
 *   true title, publisher (journal or organisation), year and a URL that returns 200.
 *   Never invent one; leave it null if it can't be confirmed, and the seed skips it.
 */
export interface AwarenessSourceRef {
  title: string;
  publisher: string;
  year: number;
  url: string;
  kind: 'paper' | 'guideline' | 'page';
}

export interface AwarenessMedia {
  clip: Record<string, { video: string | null; poster: string | null }>;
  speaker: Record<string, string | null>;
  source: Record<string, AwarenessSourceRef | null>;
}

export const AWARENESS_MEDIA: AwarenessMedia = {
  clip: {
    // Recent conferences & podcasts
    // a panel at a conference table
    'conf-health-priorities': {
      video: 'https://videos.pexels.com/video-files/6951461/6951461-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/6951461/business-conference-room-daylight-diverse-6951461.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // one speaker at a lectern
    'conf-sleep-science': {
      video: 'https://videos.pexels.com/video-files/6951815/6951815-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/6951815/business-conference-room-diverse-man-6951815.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // two people at microphones in a quiet studio
    'podcast-consultation': {
      video: 'https://videos.pexels.com/video-files/6878733/6878733-hd_1366_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/6878733/pexels-photo-6878733.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // a studio microphone and pop filter
    'podcast-hair': {
      video: 'https://videos.pexels.com/video-files/13283744/13283744-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/13283744/audio-engineer-sound-recording-studio-studio-recording-13283744.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // a studio conversation
    'podcast-gut': {
      video: 'https://videos.pexels.com/video-files/6883829/6883829-hd_1366_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/6883829/pexels-photo-6883829.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // Modern Medicine · Allopathy
    // a doctor talking to camera in a clinic
    'med-hair-assessed': {
      video: 'https://videos.pexels.com/video-files/8375608/8375608-hd_1366_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/8375608/pexels-photo-8375608.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // the same doctor, by a window
    'med-skin-check': {
      video: 'https://videos.pexels.com/video-files/8375660/8375660-hd_1366_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/8375660/pexels-photo-8375660.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // an older doctor talking to camera
    'med-sleep': {
      video: 'https://videos.pexels.com/video-files/8375621/8375621-hd_1366_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/8375621/pexels-photo-8375621.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // a doctor talking to camera, then an X-ray
    'med-gut': {
      video: 'https://videos.pexels.com/video-files/7579841/7579841-hd_1366_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/7579841/pexels-photo-7579841.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // a doctor talking over an X-ray
    'med-back': {
      video: 'https://videos.pexels.com/video-files/5453574/5453574-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/5453574/pexels-photo-5453574.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // Ayurveda
    // herb-infused oil and lavender
    'ayur-hair': {
      video: 'https://videos.pexels.com/video-files/6724624/6724624-hd_1280_720_24fps.mp4',
      poster:
        'https://images.pexels.com/videos/6724624/pexels-photo-6724624.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // oils with droppers
    'ayur-routine': {
      video: 'https://videos.pexels.com/video-files/7019510/7019510-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/7019510/pexels-photo-7019510.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // bowls of dried herbs
    'ayur-gut': {
      video: 'https://videos.pexels.com/video-files/8296069/8296069-hd_1280_720_60fps.mp4',
      poster:
        'https://images.pexels.com/videos/8296069/pexels-photo-8296069.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // Yogic Science
    // a teacher talking to her class
    'yoga-hair': {
      video: 'https://videos.pexels.com/video-files/8480736/8480736-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/8480736/pexels-photo-8480736.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // alternate-nostril breathing
    'yoga-attention-breath': {
      video: 'https://videos.pexels.com/video-files/6438108/6438108-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/6438108/pexels-photo-6438108.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // cat and cow in a class
    'yoga-back': {
      video: 'https://videos.pexels.com/video-files/8480627/8480627-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/8480627/pexels-photo-8480627.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // resting on the mat while the teacher sits
    'yoga-sleep': {
      video: 'https://videos.pexels.com/video-files/8480436/8480436-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/8480436/pexels-photo-8480436.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // Food Science
    // a scientist in a lab
    'food-hair': {
      video: 'https://videos.pexels.com/video-files/4121619/4121619-hd_1280_720_50fps.mp4',
      poster:
        'https://images.pexels.com/videos/4121619/pexels-photo-4121619.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // culture plates and samples
    'food-fermentation': {
      video: 'https://videos.pexels.com/video-files/8940768/8940768-hd_1280_720_50fps.mp4',
      poster:
        'https://images.pexels.com/videos/8940768/biochemistry-biology-blood-chemistry-8940768.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // a scientist at a microscope
    'food-sleep': {
      video: 'https://videos.pexels.com/video-files/4121058/4121058-hd_1280_720_50fps.mp4',
      poster:
        'https://images.pexels.com/videos/4121058/pexels-photo-4121058.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // Dietitians & Recipes
    // a paneer curry bowl being finished
    'diet-moong-paneer': {
      video: 'https://videos.pexels.com/video-files/34798481/14753601_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/34798481/pexels-photo-34798481.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // a dietitian at a kitchen counter
    'diet-balanced-plate': {
      video: 'https://videos.pexels.com/video-files/7690401/7690401-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/7690401/adult-blogging-breakfast-coffee-7690401.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // still of curd rice: no cool-toned clip exists, so video stays null
    'diet-curd-rice': {
      video: null,
      poster:
        'https://images.pexels.com/photos/29684991/pexels-photo-29684991.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // still of turmeric milk: no clip exists, so video stays null
    'diet-sleep-snack': {
      video: null,
      poster:
        'https://images.pexels.com/photos/38958341/pexels-photo-38958341.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
    // a salad bowl being tossed
    'diet-back-bowl': {
      video: 'https://videos.pexels.com/video-files/6327117/6327117-hd_1280_720_25fps.mp4',
      poster:
        'https://images.pexels.com/videos/6327117/pexels-photo-6327117.jpeg?auto=compress&cs=tinysrgb&w=1200',
    },
  },
  speaker: {
    'speaker-dermatologist':
      'https://images.pexels.com/photos/8376318/pexels-photo-8376318.jpeg?auto=compress&cs=tinysrgb&w=800',
    'speaker-physician':
      'https://images.pexels.com/photos/8376155/pexels-photo-8376155.jpeg?auto=compress&cs=tinysrgb&w=800',
    'speaker-gastro':
      'https://images.pexels.com/photos/7578810/pexels-photo-7578810.jpeg?auto=compress&cs=tinysrgb&w=800',
    'speaker-orthopaedic':
      'https://images.pexels.com/photos/5452292/pexels-photo-5452292.jpeg?auto=compress&cs=tinysrgb&w=800',
    'speaker-ayurveda':
      'https://images.pexels.com/photos/12661570/pexels-photo-12661570.jpeg?auto=compress&cs=tinysrgb&w=800',
    'speaker-yoga':
      'https://images.pexels.com/photos/8437014/pexels-photo-8437014.jpeg?auto=compress&cs=tinysrgb&w=800',
    'speaker-scientist':
      'https://images.pexels.com/photos/4031692/pexels-photo-4031692.jpeg?auto=compress&cs=tinysrgb&w=800',
    'speaker-dietitian':
      'https://images.pexels.com/photos/7669726/pexels-photo-7669726.jpeg?auto=compress&cs=tinysrgb&w=800',
    'speaker-host':
      'https://images.pexels.com/photos/6878199/pexels-photo-6878199.jpeg?auto=compress&cs=tinysrgb&w=800',
  },
  source: {
    // Hair fall
    'hair-aad': {
      title: 'Hair loss: Diagnosis and treatment',
      publisher: 'American Academy of Dermatology',
      year: 2022,
      url: 'https://www.aad.org/public/diseases/hair-loss/treatment/diagnosis-treat',
      kind: 'page',
    },
    'hair-nutrition-review': {
      title: 'The Role of Vitamins and Minerals in Hair Loss: A Review',
      publisher: 'Dermatology and Therapy',
      year: 2019,
      url: 'https://doi.org/10.1007/s13555-018-0278-6',
      kind: 'paper',
    },
    'hair-nhs': {
      title: 'Hair loss',
      publisher: 'NHS',
      year: 2024,
      url: 'https://www.nhs.uk/symptoms/hair-loss/',
      kind: 'page',
    },
    // Sleep
    'sleep-aasm': {
      title:
        'Recommended Amount of Sleep for a Healthy Adult: A Joint Consensus Statement of the American Academy of Sleep Medicine and Sleep Research Society',
      publisher: 'Journal of Clinical Sleep Medicine',
      year: 2015,
      url: 'https://doi.org/10.5664/jcsm.4758',
      kind: 'paper',
    },
    'sleep-nhs': {
      title: 'Insomnia',
      publisher: 'NHS',
      year: 2024,
      url: 'https://www.nhs.uk/conditions/insomnia/',
      kind: 'page',
    },
    // Gut health
    'gut-fermented-cell': {
      title: 'Gut Microbiota-Targeted Diets Modulate Human Immune Status',
      publisher: 'Cell',
      year: 2021,
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9020749/',
      kind: 'paper',
    },
    'gut-nhs-fibre': {
      title: 'How to get more fibre into your diet',
      publisher: 'NHS',
      year: 2026,
      url: 'https://www.nhs.uk/live-well/eat-well/digestive-health/how-to-get-more-fibre-into-your-diet/',
      kind: 'page',
    },
    // Back pain
    'back-nice': {
      title: 'Low back pain and sciatica in over 16s: assessment and management',
      publisher: 'NICE',
      year: 2016,
      url: 'https://www.nice.org.uk/guidance/ng59',
      kind: 'guideline',
    },
    // Replaces Hartvigsen et al., Lancet 2018, which could not be confirmed from a page
    // (the Lancet and PubMed block automated checks; it is not in PMC). See the credits.
    'back-lancet': {
      title:
        'Global, regional, and national burden of low back pain, 1990–2020, its attributable risk factors, and projections to 2050: a systematic analysis of the Global Burden of Disease Study 2021',
      publisher: 'The Lancet Rheumatology',
      year: 2023,
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10234592/',
      kind: 'paper',
    },
  },
};
