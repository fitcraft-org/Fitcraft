/**
 * The sample Awareness page for the demo (Home → fourth dot): nine sample
 * speakers (fictional people, labelled "Sample" in the app), two conferences
 * and three FitCraft Podcast episodes from the last six weeks, twenty section
 * items (Modern Medicine, Ayurveda, Yogic Science, Food Science, Dietitians &
 * Recipes, four of them recipes), research cards built only from the real
 * publications in demo-awareness-media.ts (an entry that is null, or not a
 * complete https source, is skipped: a paper is never invented), and six
 * popular topics: hair fall, sleep, gut health and back pain with their
 * content, red flags and plan, plus hydration and posture, which have no
 * content yet.
 *
 * Health content is general awareness in plain language: no cures, no
 * dosages, no promises. Ayurveda and yoga items are labelled traditional
 * perspectives, never medical claims.
 *
 * Every row is `isDemo` with a stable id; a re-run replaces the sample
 * content and refreshes its dates. Plans point at the sample 40-Day
 * Transformation club (demo-clubs.ts), read when a topic is opened.
 *
 * Called by seedDemoCommunity inside its transaction.
 */
import { localDateOf, normaliseConcern, type AwarenessFormat, type AwarenessKind, type AwarenessSection, type RecipeDetail } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import type { Database } from '../db.module';
import { type AwarenessTopicRole, awItems, awSpeakers, awTopicItems, awTopics } from '../schema';
import { AWARENESS_MEDIA, type AwarenessMedia, type AwarenessSourceRef } from './demo-awareness-media';
import { demoId } from './demo-util';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const TZ = 'Asia/Kolkata';
const DAY_MS = 86_400_000;

/** Only absolute https URLs from the media file; anything else (the placeholders) is missing. */
const https = (url: string | null | undefined): string | null => (url && /^https:\/\/\S+$/.test(url) ? url : null);
const mmss = (m: number, s = 0) => m * 60 + s;

/** Every topic's plan: the sample 40-Day Transformation club, opened on its programme page. */
export const AWARENESS_PLAN_CLUB = '40-day-transformation';

// ---------------------------------------------------------------- speakers

export type DemoSpeakerKey =
  | 'speaker-dermatologist'
  | 'speaker-physician'
  | 'speaker-gastro'
  | 'speaker-orthopaedic'
  | 'speaker-ayurveda'
  | 'speaker-yoga'
  | 'speaker-scientist'
  | 'speaker-dietitian'
  | 'speaker-host';

export interface DemoAwarenessSpeaker {
  /** Key in AWARENESS_MEDIA.speaker (the portrait). */
  key: DemoSpeakerKey;
  name: string;
  role: string;
  credentials: string | null;
}

/** Fictional sample people for the demo. */
export const DEMO_AWARENESS_SPEAKERS: DemoAwarenessSpeaker[] = [
  { key: 'speaker-dermatologist', name: 'Dr. Meera Iyer', role: 'Dermatologist', credentials: 'MD, Dermatology' },
  { key: 'speaker-physician', name: 'Dr. Arvind Rao', role: 'Physician, internal medicine', credentials: null },
  { key: 'speaker-gastro', name: 'Dr. Sana Qureshi', role: 'Gastroenterologist', credentials: null },
  { key: 'speaker-orthopaedic', name: 'Dr. Vikram Shetty', role: 'Orthopaedic surgeon', credentials: null },
  { key: 'speaker-ayurveda', name: 'Vaidya Lakshmi Nair', role: 'Ayurveda practitioner', credentials: 'BAMS' },
  { key: 'speaker-yoga', name: 'Rohan Das', role: 'Yoga teacher', credentials: null },
  { key: 'speaker-scientist', name: 'Dr. Kavya Menon', role: 'Food scientist', credentials: 'PhD, Food Science' },
  { key: 'speaker-dietitian', name: 'Priya Sharma', role: 'Dietitian', credentials: 'Registered dietitian' },
  { key: 'speaker-host', name: 'Nikhil Bose', role: 'Host, FitCraft Podcast', credentials: null },
];

// ---------------------------------------------------------------- items

export interface DemoAwarenessItem {
  /** Key in AWARENESS_MEDIA.clip (the video and poster), and the item's stable id. */
  key: string;
  kind: AwarenessKind;
  format: AwarenessFormat;
  section: AwarenessSection | null;
  title: string;
  subject: string;
  /** The main speaker; a podcast's guest. */
  speaker: DemoSpeakerKey;
  /** The other speakers: a conference panel, a podcast's host. */
  panel?: readonly DemoSpeakerKey[];
  seconds: number;
  summary: string;
  organiser?: string;
  /** Conferences and podcasts: days ago it took place or came out (within the last six weeks). */
  daysAgo?: number;
  /** The study the video discusses: a key in AWARENESS_MEDIA.source (shown only when that entry is real). */
  study?: string;
  chapters?: [title: string, atSeconds: number][];
  recipe?: RecipeDetail;
}

const PODCAST = { kind: 'podcast', format: 'podcast_episode', section: null, panel: ['speaker-host'] } as const;
const CONFERENCE = { kind: 'conference', format: 'conference_session', section: null } as const;
const MEDICINE = { kind: 'video', format: 'specialist_video', section: 'medicine' } as const;
const AYURVEDA = { kind: 'video', format: 'practitioner_talk', section: 'ayurveda', subject: 'Ayurveda', speaker: 'speaker-ayurveda' } as const;
const YOGA = { kind: 'video', format: 'teacher_talk', section: 'yoga', subject: 'Yogic Science', speaker: 'speaker-yoga' } as const;
const FOOD = { kind: 'video', format: 'scientist_explainer', section: 'food_science', subject: 'Food Science', speaker: 'speaker-scientist' } as const;
const RECIPE = { kind: 'recipe', format: 'recipe', section: 'dietitians', subject: 'Nutrition', speaker: 'speaker-dietitian' } as const;

/** Recent conferences and podcasts first, then each section in display order. */
export const DEMO_AWARENESS_ITEMS: DemoAwarenessItem[] = [
  // ------------------------------------------------------------ recent conferences & podcasts
  {
    ...CONFERENCE,
    key: 'conf-health-priorities',
    title: "India's health priorities",
    subject: 'Public health',
    speaker: 'speaker-physician',
    panel: ['speaker-gastro', 'speaker-orthopaedic', 'speaker-dietitian'],
    organiser: 'FitCraft Health Summit 2026',
    daysAgo: 4,
    seconds: mmss(52),
    summary:
      'A sample panel from the FitCraft Health Summit 2026. A physician, a gastroenterologist, an orthopaedic surgeon and a dietitian talk about everyday health priorities in India: long-term conditions such as diabetes and heart disease, staying active through the working day, balanced home meals and sleep. The panel agrees that regular check-ups can find some problems early, and that symptoms which worry you are worth taking to a doctor rather than searching online.',
    chapters: [
      ['Welcome and introductions', 0],
      ['Long-term conditions', mmss(6)],
      ['Moving more through the day', mmss(18, 30)],
      ['Eating well at home', mmss(29)],
      ['Sleep and stress', mmss(38)],
      ['Questions from the audience', mmss(45)],
    ],
  },
  {
    ...PODCAST,
    key: 'podcast-hair',
    title: 'Hair fall questions for a dermatologist',
    subject: 'Dermatology',
    speaker: 'speaker-dermatologist',
    daysAgo: 9,
    seconds: mmss(28, 21),
    summary:
      'Nikhil Bose puts common hair fall questions to Dr. Meera Iyer: how much shedding is normal, what causes hair fall, which tests a doctor may suggest, and when to see a doctor. A sample episode of the FitCraft Podcast; it is general information, not a diagnosis.',
    chapters: [
      ['How much hair fall is normal?', 0],
      ['What causes hair fall', mmss(3, 40)],
      ['Oils, shampoos and myths', mmss(10, 15)],
      ['Food, stress and hair', mmss(15, 50)],
      ['Tests a doctor may suggest', mmss(20, 5)],
      ['When to see a doctor', mmss(24, 30)],
    ],
  },
  {
    ...CONFERENCE,
    key: 'conf-sleep-science',
    title: "What's new in sleep science",
    subject: 'Sleep',
    speaker: 'speaker-physician',
    organiser: 'FitCraft Sleep Forum 2026',
    daysAgo: 17,
    seconds: mmss(41),
    summary:
      'A sample talk on what sleep researchers have been studying: how regular sleep and wake times support the body clock, how evening light and screens can delay sleep, and how much sleep adults are generally advised to get (seven hours or more a night). It ends with the signs that mean a sleep problem is worth discussing with a doctor.',
    chapters: [
      ['Why the body clock matters', 0],
      ['Light, screens and sleep', mmss(9, 30)],
      ['How much sleep adults need', mmss(19)],
      ['Naps and shift work', mmss(27)],
      ['When to see a doctor', mmss(35)],
    ],
  },
  {
    ...PODCAST,
    key: 'podcast-gut',
    title: 'Fermentation, from curd to kanji',
    subject: 'Food Science',
    speaker: 'speaker-scientist',
    daysAgo: 24,
    seconds: mmss(31),
    summary:
      'Dr. Kavya Menon explains what happens when foods such as curd, idli batter and kanji ferment: microbes change their taste, texture and some of their nutrients. She and Nikhil Bose talk about what research on fermented foods and the gut does and does not show yet. A sample episode of the FitCraft Podcast.',
    chapters: [
      ['What fermentation is', 0],
      ['Curd, idli and kanji', mmss(6, 20)],
      ['Fermented foods and the gut', mmss(14)],
      ['Fermenting safely at home', mmss(22, 30)],
      ['What research has not shown yet', mmss(27)],
    ],
  },
  {
    ...PODCAST,
    key: 'podcast-consultation',
    title: 'Inside the consultation',
    subject: 'General medicine',
    speaker: 'speaker-physician',
    daysAgo: 33,
    seconds: mmss(34),
    summary:
      "Nikhil Bose talks to Dr. Arvind Rao about what happens in a doctor's appointment: the questions doctors ask, why a few notes written beforehand help, and how to bring up sleep problems, aches and pains or anything else that worries you. A sample episode of the FitCraft Podcast.",
    chapters: [
      ['Before your appointment', 0],
      ['What the doctor is listening for', mmss(6, 10)],
      ['Talking about sleep', mmss(13, 45)],
      ['Aches, pains and when to get checked', mmss(21, 30)],
      ['Questions to ask before you leave', mmss(29)],
    ],
  },

  // ------------------------------------------------------------ Modern Medicine · Allopathy
  {
    ...MEDICINE,
    key: 'med-hair-assessed',
    title: 'How is hair fall assessed?',
    subject: 'Dermatology',
    speaker: 'speaker-dermatologist',
    seconds: mmss(12, 48),
    summary:
      'Dr. Meera Iyer explains what a dermatologist does when you come in with hair fall: questions about when it started, your health, your medicines and any recent illness or stress, a close look at the scalp and hair, and sometimes blood tests. Finding the cause comes first, because the right care depends on it.',
    chapters: [
      ['Questions about your history', 0],
      ['Looking at the scalp and hair', mmss(3, 30)],
      ['When blood tests help', mmss(7, 20)],
      ['After the assessment', mmss(10, 30)],
    ],
  },
  {
    ...MEDICINE,
    key: 'med-skin-check',
    title: 'What happens at a skin check?',
    subject: 'Dermatology',
    speaker: 'speaker-dermatologist',
    seconds: mmss(8, 26),
    summary:
      "Dr. Meera Iyer walks through a skin check: what the doctor looks at, why a mole that changes in size, shape or colour should be shown to a doctor, and how to keep an eye on your own skin between visits.",
  },
  {
    ...MEDICINE,
    key: 'med-sleep',
    title: 'Understanding sleep',
    subject: 'Internal medicine',
    speaker: 'speaker-physician',
    seconds: mmss(10, 41),
    summary:
      'Dr. Arvind Rao explains the basics of sleep: the body clock, why regular sleep and wake times help, how caffeine late in the day and screens in bed can get in the way, and when trouble sleeping is worth raising with a doctor.',
  },
  {
    ...MEDICINE,
    key: 'med-gut',
    title: "Bloating: what's normal?",
    subject: 'Gastroenterology',
    speaker: 'speaker-gastro',
    seconds: mmss(9, 12),
    summary:
      'Dr. Sana Qureshi explains why some bloating after meals is common, everyday things that can make it worse, such as eating quickly or fizzy drinks, and the warning signs that mean you should see a doctor.',
  },
  {
    ...MEDICINE,
    key: 'med-back',
    title: 'Back pain: moving through it',
    subject: 'Orthopaedics',
    speaker: 'speaker-orthopaedic',
    seconds: mmss(11, 5),
    summary:
      'Dr. Vikram Shetty explains why back pain usually improves within a few weeks or months, why staying gently active tends to help more than bed rest, and the warning signs that need a doctor straight away.',
    chapters: [
      ['Why most back pain settles', 0],
      ['Staying active, gently', mmss(3, 10)],
      ['Sitting, lifting and sleep', mmss(6, 20)],
      ['Signs that need a doctor now', mmss(9)],
    ],
  },

  // ------------------------------------------------------------ Ayurveda (traditional perspectives)
  {
    ...AYURVEDA,
    key: 'ayur-hair',
    title: 'An Ayurvedic perspective on hair fall',
    seconds: mmss(10, 26),
    summary:
      'Vaidya Lakshmi Nair shares how Ayurveda traditionally looks at hair fall: alongside daily routine, digestion, sleep and stress, with practices such as regular meals and gentle scalp oiling. A traditional perspective shared for awareness, not medical advice. If hair fall worries you, see a doctor.',
  },
  {
    ...AYURVEDA,
    key: 'ayur-routine',
    title: "A practitioner's daily routine",
    seconds: mmss(12, 8),
    summary:
      'Vaidya Lakshmi Nair describes dinacharya, the daily routine Ayurveda recommends: waking and sleeping at regular times, regular meals and time to unwind in the evening. A traditional perspective shared for awareness; it is not a substitute for medical care.',
  },
  {
    ...AYURVEDA,
    key: 'ayur-gut',
    title: 'Digestion in Ayurveda',
    seconds: mmss(9, 40),
    summary:
      'Vaidya Lakshmi Nair explains agni, the Ayurvedic idea of digestive fire, and the traditional advice that goes with it: eating at regular times, not eating in a hurry and favouring warm, freshly cooked food. A traditional perspective, not medical advice; tummy trouble that keeps coming back needs a doctor.',
  },

  // ------------------------------------------------------------ Yogic Science (traditional perspectives)
  {
    ...YOGA,
    key: 'yoga-hair',
    title: 'A yogic perspective on hair fall',
    seconds: mmss(11, 37),
    summary:
      'Rohan Das shares how yoga traditions think about hair fall alongside stress, sleep and breathing, and leads a short, calm breathing practice. A traditional perspective shared for awareness, not a treatment. If you are losing a lot of hair, see a doctor.',
  },
  {
    ...YOGA,
    key: 'yoga-attention-breath',
    title: 'Attention and breath',
    seconds: mmss(11, 27),
    summary:
      'Rohan Das guides a simple practice of resting your attention on the breath, and explains how yoga traditions use slow breathing to settle the mind. Stop if you feel dizzy or uncomfortable. A traditional perspective shared for awareness.',
  },
  {
    ...YOGA,
    key: 'yoga-back',
    title: 'Gentle movement for the back',
    seconds: mmss(13, 20),
    summary:
      "Rohan Das leads slow, gentle movements for everyday back stiffness, with an easier option for each. Move only within a comfortable range and stop if pain gets worse. A traditional perspective, not a treatment; for back pain, follow your doctor's or physiotherapist's advice.",
  },
  {
    ...YOGA,
    key: 'yoga-sleep',
    title: 'Winding down for sleep',
    seconds: mmss(10, 5),
    summary:
      'Rohan Das shares a quiet evening routine from yoga traditions: dimmed lights, slow breathing and a few gentle stretches before bed. A traditional perspective shared for awareness; if poor sleep goes on for weeks, talk to a doctor.',
  },

  // ------------------------------------------------------------ Food Science
  {
    ...FOOD,
    key: 'food-hair',
    title: 'Nutrition and hair research',
    seconds: mmss(9, 58),
    study: 'hair-nutrition-review',
    summary:
      'Dr. Kavya Menon looks at research on nutrition and hair. Hair needs protein, energy and a range of vitamins and minerals, and some deficiencies, such as low iron, have been linked with hair loss. She explains why testing for a deficiency matters before taking supplements: evidence that they help hair without a deficiency is limited, and too much of some, such as vitamin A, can itself cause hair loss.',
  },
  {
    ...FOOD,
    key: 'food-fermentation',
    title: 'What changes during fermentation?',
    seconds: mmss(9, 36),
    study: 'gut-fermented-cell',
    summary:
      'Dr. Kavya Menon explains what microbes do when foods ferment, from curd to idli batter, and walks through a small study in which healthy adults who ate more fermented foods for several weeks showed more variety in their gut microbes. One small study cannot show that fermented foods prevent disease.',
  },
  {
    ...FOOD,
    key: 'food-sleep',
    title: 'Food, light and your body clock',
    seconds: mmss(8, 44),
    summary:
      'Dr. Kavya Menon explains how daylight and regular meal times help keep the body clock in step, and why a large meal late at night can make it harder for some people to sleep well.',
  },

  // ------------------------------------------------------------ Dietitians & Recipes
  {
    kind: 'video',
    format: 'dietitian_explainer',
    section: 'dietitians',
    key: 'diet-balanced-plate',
    title: 'Building a balanced plate',
    subject: 'Nutrition',
    speaker: 'speaker-dietitian',
    seconds: mmss(8, 27),
    summary:
      'Priya Sharma shows a simple way to build a meal: about half the plate vegetables and fruit, a quarter whole grains such as rice, roti or millets, and a quarter protein such as dal, curd, paneer, eggs, fish or chicken. Needs differ with age, health and activity, so treat it as a starting point.',
  },
  {
    ...RECIPE,
    key: 'diet-moong-paneer',
    title: 'Moong dal and paneer bowl',
    seconds: mmss(7, 49),
    summary: 'A filling vegetarian bowl of moong dal, paneer and spinach for two, ready in about 35 minutes.',
    chapters: [
      ['Ingredients', 0],
      ['Cooking the dal', mmss(1, 15)],
      ['Tempering and paneer', mmss(3, 30)],
      ['Why this bowl works', mmss(6, 25)],
    ],
    recipe: {
      servings: 2,
      minutes: 35,
      ingredients: [
        { item: 'Split yellow moong dal', quantity: '½ cup (about 100 g)' },
        { item: 'Paneer, cubed', quantity: '100 g' },
        { item: 'Spinach, chopped', quantity: '1 cup' },
        { item: 'Onion, chopped', quantity: '1 small' },
        { item: 'Tomato, chopped', quantity: '1 medium' },
        { item: 'Ginger, grated', quantity: '1 tsp' },
        { item: 'Cumin seeds', quantity: '½ tsp' },
        { item: 'Turmeric powder', quantity: '¼ tsp' },
        { item: 'Ghee or oil', quantity: '2 tsp' },
        { item: 'Water', quantity: '2 cups' },
        { item: 'Salt', quantity: 'To taste' },
        { item: 'Lemon juice and coriander leaves', quantity: 'To serve' },
      ],
      steps: [
        'Rinse the moong dal until the water runs clear, then soak it for 15 minutes.',
        'Cook the dal with the water and turmeric until soft, about 15 to 20 minutes in a pan, or two whistles in a pressure cooker.',
        'Heat the ghee in another pan and add the cumin seeds. When they sizzle, add the ginger and onion and cook until the onion is soft.',
        'Add the tomato and a pinch of salt and cook for 4 to 5 minutes, until it breaks down.',
        'Stir in the spinach until it wilts, then add the paneer and warm it through for 2 minutes.',
        'Add the cooked dal, mix well and simmer for 2 to 3 minutes. Add a little water if you like it looser, and season with salt.',
        'Serve in bowls with a squeeze of lemon and coriander on top.',
      ],
      nutrition: { kcal: 380, proteinG: 22, carbsG: 35, fatG: 16, fibreG: 6 },
      explanation:
        'Moong dal and paneer together give this bowl a good amount of protein for a vegetarian meal, and the spinach, onion and tomato add fibre. Protein is one of the building blocks of hair, skin and muscle. A bowl like this is one part of a varied diet, not a treatment for hair fall.',
    },
  },
  {
    ...RECIPE,
    key: 'diet-curd-rice',
    title: 'Curd rice with tempering',
    seconds: mmss(6, 32),
    summary: 'A cooling South Indian favourite: soft rice mixed with curd and finished with a mustard seed and curry leaf tempering.',
    recipe: {
      servings: 2,
      minutes: 15,
      ingredients: [
        { item: 'Cooked rice, slightly soft', quantity: '1½ cups' },
        { item: 'Plain curd (yoghurt)', quantity: '1 cup' },
        { item: 'Milk', quantity: '3 tbsp' },
        { item: 'Cucumber, grated (optional)', quantity: '½' },
        { item: 'Oil or ghee', quantity: '1 tsp' },
        { item: 'Mustard seeds', quantity: '½ tsp' },
        { item: 'Urad dal', quantity: '½ tsp' },
        { item: 'Curry leaves', quantity: '8 to 10' },
        { item: 'Green chilli, finely chopped (optional)', quantity: '1' },
        { item: 'Ginger, grated', quantity: '½ tsp' },
        { item: 'Asafoetida (hing)', quantity: 'A pinch' },
        { item: 'Salt', quantity: 'To taste' },
        { item: 'Coriander leaves, chopped', quantity: '1 tbsp' },
      ],
      steps: [
        'Mash the cooked rice lightly while it is still warm, then let it cool to room temperature.',
        'Mix in the curd, milk and salt until creamy. Add the grated cucumber if you are using it.',
        'Heat the oil in a small pan and add the mustard seeds. When they pop, add the urad dal and stir until it turns golden.',
        'Add the curry leaves, green chilli, ginger and asafoetida and stir for a few seconds.',
        'Pour the tempering over the rice and mix gently.',
        'Top with coriander and serve at room temperature or slightly chilled.',
      ],
      nutrition: { kcal: 280, proteinG: 9, carbsG: 43, fatG: 8, fibreG: 1 },
      explanation:
        'Curd is a fermented food, and curd rice is a gentle, familiar meal in many South Indian homes. The tempering adds flavour with very little oil. It is a comforting meal, not a treatment; if dairy does not suit you, choose what does.',
    },
  },
  {
    ...RECIPE,
    key: 'diet-sleep-snack',
    title: 'Warm turmeric milk (an evening ritual)',
    seconds: mmss(4, 15),
    summary: 'A warm cup of milk with turmeric and a pinch of spice, made as part of a calm evening wind-down. A comforting ritual, not a sleep treatment.',
    recipe: {
      servings: 1,
      minutes: 10,
      ingredients: [
        { item: 'Milk (dairy, or a plant milk you like)', quantity: '1 cup (240 ml)' },
        { item: 'Turmeric powder', quantity: '¼ tsp' },
        { item: 'Ground cinnamon (optional)', quantity: 'A pinch' },
        { item: 'Black pepper (optional)', quantity: 'A small pinch' },
        { item: 'Fresh ginger (optional)', quantity: '1 thin slice' },
        { item: 'Jaggery or honey (optional)', quantity: '1 tsp' },
      ],
      steps: [
        'Warm the milk in a small pan over a low heat.',
        'Whisk in the turmeric, and the cinnamon, pepper and ginger if you are using them.',
        'Let it simmer gently for 2 to 3 minutes, stirring so it does not catch.',
        'Take it off the heat, stir in the jaggery or honey if you like, and strain out the ginger.',
        'Pour it into a cup and sip it slowly, away from screens.',
      ],
      nutrition: { kcal: 160, proteinG: 8, carbsG: 16, fatG: 7, fibreG: 0 },
      explanation:
        'A warm drink can be part of a calm wind-down before bed, and turmeric adds colour and a gentle flavour. This is a comforting ritual, not a sleep treatment: regular sleep times and a dim, quiet bedroom matter more. The estimates are for toned cow’s milk with jaggery.',
    },
  },
  {
    ...RECIPE,
    key: 'diet-back-bowl',
    title: 'Sprouts and greens bowl',
    seconds: mmss(6, 5),
    summary: 'A crunchy bowl of steamed moong sprouts, greens, cucumber and peanuts with lemon, ready in about 15 minutes.',
    recipe: {
      servings: 2,
      minutes: 15,
      ingredients: [
        { item: 'Moong sprouts', quantity: '1 cup (about 120 g)' },
        { item: 'Spinach or other greens, chopped', quantity: '2 cups' },
        { item: 'Cucumber, diced', quantity: '1' },
        { item: 'Tomato, diced', quantity: '1' },
        { item: 'Onion, finely chopped', quantity: '1 small' },
        { item: 'Roasted peanuts', quantity: '2 tbsp' },
        { item: 'Lemon juice', quantity: '1 tbsp' },
        { item: 'Chaat masala or roasted cumin powder', quantity: '½ tsp' },
        { item: 'Salt', quantity: 'To taste' },
        { item: 'Coriander leaves, chopped', quantity: '2 tbsp' },
      ],
      steps: [
        'Steam the sprouts for 4 to 5 minutes until just tender, then let them cool. Cooked sprouts are safer to eat than raw ones.',
        'Wash the greens well and chop them.',
        'Mix the sprouts, greens, cucumber, tomato and onion in a large bowl.',
        'Add the lemon juice, chaat masala and salt and toss well.',
        'Top with the peanuts and coriander and serve straight away.',
      ],
      nutrition: { kcal: 190, proteinG: 11, carbsG: 27, fatG: 6, fibreG: 7 },
      explanation:
        'Sprouted moong, greens and peanuts give this bowl protein and fibre with almost no oil. It is a light lunch or side that adds vegetables and pulses to your day, as part of a varied diet.',
    },
  },
];

// ---------------------------------------------------------------- research

export interface DemoAwarenessResearch {
  /** Key in AWARENESS_MEDIA.source. Null there means no card. */
  key: string;
  subject: string;
  /** The summary below is used only when the entry is the publication it describes; otherwise a plain line about the source. */
  expect: { title: RegExp; publisher?: RegExp };
  summary: string;
}

const NHS = /\bnhs\b|national health service/i;

export const DEMO_AWARENESS_RESEARCH: DemoAwarenessResearch[] = [
  {
    key: 'hair-aad',
    subject: 'Dermatology',
    expect: { title: /hair loss/i, publisher: /dermatolog/i },
    summary: 'A patient page from dermatologists on how hair loss is diagnosed and the treatments a dermatologist may discuss, which depend on the cause.',
  },
  {
    key: 'hair-nutrition-review',
    subject: 'Nutrition',
    expect: { title: /vitamins and minerals in hair loss/i },
    summary: 'A review of research on vitamins, minerals and hair loss. It looks at which deficiencies have been linked with hair loss and how strong the evidence for supplements is.',
  },
  {
    key: 'hair-nhs',
    subject: 'Dermatology',
    expect: { title: /hair loss/i, publisher: NHS },
    summary: 'The NHS page on hair loss: when it is normal, common causes, and when to see a GP.',
  },
  {
    key: 'sleep-aasm',
    subject: 'Sleep medicine',
    expect: { title: /recommended amount of sleep/i },
    summary:
      'A consensus statement from the American Academy of Sleep Medicine and the Sleep Research Society. It recommends that adults regularly sleep seven or more hours a night.',
  },
  {
    key: 'sleep-nhs',
    subject: 'Sleep medicine',
    expect: { title: /insomnia/i, publisher: NHS },
    summary: 'The NHS page on insomnia: what it is, everyday changes that can help you sleep, and when to see a GP.',
  },
  {
    key: 'gut-fermented-cell',
    subject: 'Nutrition',
    expect: { title: /microbiota-targeted diets/i },
    summary:
      'A small study in healthy adults that compared a diet high in fermented foods with a diet high in fibre. The fermented-food diet was linked with more variety in gut microbes and lower levels of several markers of inflammation. It was one small study, so the findings are early.',
  },
  {
    key: 'gut-nhs-fibre',
    subject: 'Nutrition',
    expect: { title: /fibre|fiber/i, publisher: NHS },
    summary: 'The NHS page on fibre: why it matters for digestion, and simple ways to eat more of it through the day.',
  },
  {
    key: 'back-nice',
    subject: 'Musculoskeletal health',
    expect: { title: /low back pain and sciatica/i, publisher: /\bnice\b|national institute for health/i },
    summary:
      'Guidance from NICE, which advises the NHS in England, on assessing and managing low back pain and sciatica in people over 16. It puts self-management, staying active and exercise at the heart of care.',
  },
  {
    // The key predates the source: it is now the Global Burden of Disease 2021 analysis in The Lancet Rheumatology (see the media file).
    key: 'back-lancet',
    subject: 'Musculoskeletal health',
    expect: { title: /burden of low back pain/i, publisher: /lancet/i },
    summary:
      'An analysis from the Global Burden of Disease Study 2021. It estimates how many people live with low back pain around the world, how that has changed since 1990 and may change by 2050, and which risk factors are linked with it. Low back pain remains a leading cause of disability worldwide.',
  },
];

/** A source the seed can show: complete, with an https link. Anything else is treated as missing. */
export function usableSource(s: AwarenessSourceRef | null | undefined): AwarenessSourceRef | null {
  if (!s || typeof s !== 'object') return null;
  const url = https(s.url);
  const title = typeof s.title === 'string' ? s.title.trim() : '';
  const publisher = typeof s.publisher === 'string' ? s.publisher.trim() : '';
  if (!url || !title || !publisher || !Number.isInteger(s.year) || s.year < 1900 || s.year > 2100) return null;
  if (!['paper', 'guideline', 'page'].includes(s.kind)) return null;
  return { title, publisher, year: s.year, url, kind: s.kind };
}

/** The research card's summary: the curated one when the entry is the publication it describes, else a plain line about the source. */
export function researchSummary(r: DemoAwarenessResearch, s: AwarenessSourceRef): string {
  if (r.expect.title.test(s.title) && (!r.expect.publisher || r.expect.publisher.test(s.publisher))) return r.summary;
  if (s.kind === 'paper') return `A research paper published by ${s.publisher} in ${s.year}. Read the original for the full text.`;
  if (s.kind === 'guideline') return `Guidance from ${s.publisher}, ${s.year}. Read the original for the full recommendations.`;
  return `Health information from ${s.publisher}, ${s.year}. Read the original page for the details.`;
}

// ---------------------------------------------------------------- topics

export interface DemoAwarenessTopic {
  slug: string;
  title: string;
  summary: string;
  /** As written; stored normalised. */
  aliases: string[];
  redFlags: string[];
  /** Item keys by role, in order. Research keys are AWARENESS_MEDIA.source keys. */
  medicine: string[];
  research: string[];
  ayurveda: string[];
  yoga: string[];
  foodScience: string[];
  /** The episode and the chapter (by title) that answers the topic. */
  podcast: { key: string; chapter: string } | null;
  recipes: string[];
  /** The plan: the sample 40-Day Transformation club. */
  plan: boolean;
}

const noContent = { redFlags: [], medicine: [], research: [], ayurveda: [], yoga: [], foodScience: [], podcast: null, recipes: [], plan: false };

/** All popular, in this order: the four curated topics lead, so a search with no match suggests them. */
export const DEMO_AWARENESS_TOPICS: DemoAwarenessTopic[] = [
  {
    slug: 'hair-fall',
    title: 'Hair fall',
    summary: 'Shedding some hair every day is normal; this covers how hair fall is assessed, what research says and when to see a doctor.',
    aliases: ['hair fall', 'hairfall', 'hair loss', 'losing hair', 'hair thinning', 'thinning hair', 'hair falling', 'baldness'],
    redFlags: [
      'Hair falls out suddenly, in clumps or in patches',
      'Your scalp itches, burns, hurts or looks red or scaly',
      'You also feel very tired, notice weight change or feel cold often',
      "It started after a new medicine and isn't settling",
      'It is worrying you or affecting how you feel',
    ],
    medicine: ['med-hair-assessed'],
    research: ['hair-aad', 'hair-nutrition-review', 'hair-nhs'],
    ayurveda: ['ayur-hair'],
    yoga: ['yoga-hair'],
    foodScience: ['food-hair'],
    podcast: { key: 'podcast-hair', chapter: 'What causes hair fall' },
    recipes: ['diet-moong-paneer', 'diet-back-bowl'],
    plan: true,
  },
  {
    slug: 'sleep',
    title: 'Sleep',
    summary: 'How sleep works, everyday habits that support it, and when trouble sleeping is worth talking to a doctor about.',
    aliases: ['sleep', 'insomnia', 'cant sleep', "can't sleep", 'trouble sleeping', 'poor sleep', 'sleep problems'],
    redFlags: [
      'You snore loudly and someone notices you stop breathing or gasp in your sleep',
      'You are so sleepy in the day you could nod off at work or while driving',
      "You've had trouble sleeping most nights for three months or more",
      'Low mood or anxiety is affecting your daily life',
    ],
    medicine: ['med-sleep'],
    research: ['sleep-aasm', 'sleep-nhs'],
    ayurveda: ['ayur-routine'],
    yoga: ['yoga-sleep'],
    foodScience: ['food-sleep'],
    podcast: { key: 'podcast-consultation', chapter: 'Talking about sleep' },
    recipes: ['diet-sleep-snack'],
    plan: true,
  },
  {
    slug: 'gut-health',
    title: 'Gut health',
    summary: 'Everyday digestion, bloating and fermented foods, and the signs that mean it is time to see a doctor.',
    aliases: ['gut health', 'bloating', 'digestion', 'indigestion', 'fermented food', 'gut'],
    redFlags: [
      'Blood in your poo, or black, tar-like poo',
      "Weight loss you can't explain",
      'A change in your bowel habits lasting more than three weeks',
      'Severe or lasting tummy pain, or vomiting',
      'Difficulty swallowing',
    ],
    medicine: ['med-gut'],
    research: ['gut-fermented-cell', 'gut-nhs-fibre'],
    ayurveda: ['ayur-gut'],
    yoga: ['yoga-attention-breath'],
    foodScience: ['food-fermentation'],
    podcast: { key: 'podcast-gut', chapter: 'Fermented foods and the gut' },
    recipes: ['diet-curd-rice'],
    plan: true,
  },
  {
    slug: 'back-pain',
    title: 'Back pain',
    summary: 'Back pain usually improves within a few weeks or months; this covers staying active, what research says and the signs that need a doctor.',
    aliases: ['back pain', 'backache', 'lower back pain', 'sciatica', 'back'],
    redFlags: [
      'Numbness around your genitals or bottom, or trouble controlling your bladder or bowels: get emergency care now',
      'Weakness or numbness in both legs',
      'Back pain with a fever, unexplained weight loss, or after a fall or injury',
      'Pain that is severe, getting worse, or keeps you awake at night',
    ],
    medicine: ['med-back'],
    research: ['back-nice', 'back-lancet'],
    ayurveda: ['ayur-routine'],
    yoga: ['yoga-back'],
    foodScience: ['food-sleep'],
    podcast: { key: 'podcast-consultation', chapter: 'Aches, pains and when to get checked' },
    recipes: ['diet-back-bowl', 'diet-moong-paneer'],
    plan: true,
  },
  {
    ...noContent,
    slug: 'hydration',
    title: 'Hydration',
    // The app shows a topic without content as in preparation, so the summary only says what it covers.
    summary: 'Drinking enough through the day, in hot weather and around exercise.',
    aliases: ['hydration', 'drinking water', 'water intake', 'how much water'],
  },
  {
    ...noContent,
    slug: 'posture',
    title: 'Posture',
    summary: 'Sitting, standing and screen posture through the day.',
    aliases: ['posture', 'bad posture', 'slouching', 'desk posture'],
  },
];

// ---------------------------------------------------------------- seeding

export interface DemoAwarenessMade {
  speakers: number;
  items: number;
  research: number;
  topics: number;
  links: number;
}

const itemId = (key: string) => demoId(`aw-item:${key}`);
const researchId = (key: string) => demoId(`aw-research:${key}`);
const speakerId = (key: DemoSpeakerKey) => demoId(`aw-speaker:${key}`);

/**
 * Replaces the sample Awareness content. `media` is AWARENESS_MEDIA unless a
 * test passes its own. A demo topic whose slug a real topic already uses is
 * left out (real content wins).
 */
export async function seedDemoAwareness(tx: Tx, now: number, media: AwarenessMedia = AWARENESS_MEDIA): Promise<DemoAwarenessMade> {
  // Links go with their topics and items.
  await tx.delete(awTopics).where(eq(awTopics.isDemo, true));
  await tx.delete(awItems).where(eq(awItems.isDemo, true));
  await tx.delete(awSpeakers).where(eq(awSpeakers.isDemo, true));

  // ------------------------------------------------------------ speakers
  await tx.insert(awSpeakers).values(
    DEMO_AWARENESS_SPEAKERS.map((s) => ({
      id: speakerId(s.key),
      name: s.name,
      role: s.role,
      credentials: s.credentials,
      avatarKey: https(media.speaker[s.key]),
      isDemo: true,
      createdAt: new Date(now - 120 * DAY_MS),
    })),
  );

  // ------------------------------------------------------------ items
  const positions = new Map<AwarenessSection, number>();
  const items: (typeof awItems.$inferInsert)[] = DEMO_AWARENESS_ITEMS.map((it, i) => {
    const clip = media.clip[it.key];
    const study = it.study ? usableSource(media.source[it.study]) : null;
    const position = it.section ? (positions.get(it.section) ?? 0) + 1 : 0;
    if (it.section) positions.set(it.section, position);
    // Section items came out earlier, a day apart; only the recent ones have a date.
    const at = new Date(now - (it.daysAgo ?? 60 + i) * DAY_MS);
    return {
      id: itemId(it.key),
      kind: it.kind,
      format: it.format,
      section: it.section,
      title: it.title,
      subject: it.subject,
      summary: it.summary,
      language: 'en',
      durationSeconds: it.seconds,
      speakerId: speakerId(it.speaker),
      panel: (it.panel ?? []).map(speakerId),
      organiser: it.organiser ?? null,
      date: it.daysAgo != null ? localDateOf(at, TZ) : null,
      studyName: study?.title ?? null,
      studyUrl: study?.url ?? null,
      videoKey: https(clip?.video),
      posterKey: https(clip?.poster),
      chapters: (it.chapters ?? []).map(([title, atSeconds]) => ({ title, atSeconds })),
      recipe: it.recipe ?? null,
      publishedAt: at,
      position,
      isDemo: true,
    };
  });

  // Research cards only from real, complete sources; a null entry is skipped.
  const research: (typeof awItems.$inferInsert)[] = [];
  for (const r of DEMO_AWARENESS_RESEARCH) {
    const s = usableSource(media.source[r.key]);
    if (!s) continue;
    research.push({
      id: researchId(r.key),
      kind: 'research',
      format: s.kind === 'paper' ? 'research_paper' : s.kind === 'guideline' ? 'clinical_guidance' : 'health_information',
      section: null,
      title: s.title,
      subject: r.subject,
      summary: researchSummary(r, s),
      language: 'en',
      publication: s.publisher,
      year: s.year,
      sourceName: s.publisher,
      sourceUrl: s.url,
      publishedAt: new Date(now - (90 + research.length) * DAY_MS),
      position: research.length + 1,
      isDemo: true,
    });
  }
  await tx.insert(awItems).values([...items, ...research]);
  const madeResearch = new Set(research.map((r) => r.id));

  // ------------------------------------------------------------ topics and their items
  const made = await tx
    .insert(awTopics)
    .values(
      DEMO_AWARENESS_TOPICS.map((t, i) => ({
        id: demoId(`aw-topic:${t.slug}`),
        slug: t.slug,
        title: t.title,
        summary: t.summary,
        aliases: [...new Set(t.aliases.map(normaliseConcern).filter(Boolean))],
        redFlags: t.redFlags,
        popular: true,
        position: i + 1,
        planClubSlug: t.plan ? AWARENESS_PLAN_CLUB : null,
        planProgramSlug: t.plan ? AWARENESS_PLAN_CLUB : null,
        isDemo: true,
      })),
    )
    .onConflictDoNothing({ target: awTopics.slug })
    .returning({ id: awTopics.id, slug: awTopics.slug });
  const topicIds = new Map(made.map((t) => [t.slug, t.id]));

  const links: (typeof awTopicItems.$inferInsert)[] = [];
  for (const t of DEMO_AWARENESS_TOPICS) {
    const topicId = topicIds.get(t.slug);
    if (!topicId) continue;
    const add = (role: AwarenessTopicRole, keys: string[]) => keys.forEach((key, i) => links.push({ topicId, itemId: itemId(key), role, position: i + 1 }));
    add('medicine', t.medicine);
    t.research
      .map(researchId)
      .filter((id) => madeResearch.has(id))
      .forEach((id, i) => links.push({ topicId, itemId: id, role: 'research', position: i + 1 }));
    add('ayurveda', t.ayurveda);
    add('yoga', t.yoga);
    add('food_science', t.foodScience);
    if (t.podcast) {
      const { key, chapter } = t.podcast;
      const episode = DEMO_AWARENESS_ITEMS.find((x) => x.key === key);
      const at = episode?.chapters?.find(([title]) => title === chapter);
      if (!episode || episode.kind !== 'podcast' || !at) throw new Error(`Awareness demo: topic ${t.slug} names a podcast chapter that does not exist (${key}: ${chapter})`);
      links.push({ topicId, itemId: itemId(key), role: 'podcast', position: 1, chapter: { title: at[0], atSeconds: at[1] } });
    }
    add('recipe', t.recipes);
  }
  if (links.length) await tx.insert(awTopicItems).values(links);

  return { speakers: DEMO_AWARENESS_SPEAKERS.length, items: items.length, research: research.length, topics: made.length, links: links.length };
}
