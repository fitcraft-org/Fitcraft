import { z } from 'zod';

/**
 * Awareness (Home → fourth dot), from the FitCraft Awareness handoff slides.
 *
 * A curated health-knowledge page, never a diagnosis. Browse (empty search):
 * Recent conferences & podcasts → Health news → Modern Medicine · Allopathy →
 * Ayurveda → Yogic Science → Food Science → Dietitians & Recipes.
 *
 * Search a health concern: "hairfall", "hair fall" and "hair loss" open the
 * same curated topic. Results lead with modern medicine, then when to see a
 * doctor, the evidence, traditional perspectives (labelled), food science,
 * the podcast chapter that answers the question, recipes, and last a
 * FitCraft transformation plan in Clubs.
 *
 * Privacy: the server matches a query but never stores it per person; recent
 * searches live only on the phone.
 */

export const AWARENESS_SECTIONS = ['medicine', 'ayurveda', 'yoga', 'food_science', 'dietitians'] as const;
export type AwarenessSection = (typeof AWARENESS_SECTIONS)[number];

export const AWARENESS_SECTION_LABEL: Record<AwarenessSection, string> = {
  medicine: 'Modern Medicine · Allopathy',
  ayurveda: 'Ayurveda',
  yoga: 'Yogic Science',
  food_science: 'Food Science',
  dietitians: 'Dietitians & Recipes',
};

/** Traditional systems are shown as perspectives, never as medical advice. */
export const PERSPECTIVE_SECTIONS: readonly AwarenessSection[] = ['ayurveda', 'yoga'];

export const AWARENESS_KINDS = ['video', 'conference', 'podcast', 'research', 'recipe'] as const;
export type AwarenessKind = (typeof AWARENESS_KINDS)[number];

/** How an item is labelled: "Specialist video", "Practitioner talk", "Teacher talk", "Scientist explainer", "Dietitian explainer", "Recipe", "Conference session", "FitCraft Podcast", "Clinical guidance" (a guideline such as NICE), "Health information" (a patient page such as the NHS), "Research paper". */
export const AWARENESS_FORMATS = [
  'specialist_video',
  'practitioner_talk',
  'teacher_talk',
  'scientist_explainer',
  'dietitian_explainer',
  'recipe',
  'conference_session',
  'podcast_episode',
  'clinical_guidance',
  'health_information',
  'research_paper',
] as const;
export type AwarenessFormat = (typeof AWARENESS_FORMATS)[number];

export const AWARENESS_FORMAT_LABEL: Record<AwarenessFormat, string> = {
  specialist_video: 'Specialist video',
  practitioner_talk: 'Practitioner talk',
  teacher_talk: 'Teacher talk',
  scientist_explainer: 'Scientist explainer',
  dietitian_explainer: 'Dietitian explainer',
  recipe: 'Recipe',
  conference_session: 'Conference session',
  podcast_episode: 'FitCraft Podcast',
  clinical_guidance: 'Clinical guidance',
  health_information: 'Health information',
  research_paper: 'Research paper',
};

/** Result filters ("Source and availability"). */
export const AWARENESS_FILTERS = ['all', 'videos', 'research', 'podcasts', 'recipes'] as const;
export type AwarenessFilter = (typeof AWARENESS_FILTERS)[number];

export const AWARENESS_FILTER_LABEL: Record<AwarenessFilter, string> = { all: 'All', videos: 'Videos', research: 'Research', podcasts: 'Podcasts', recipes: 'Recipes' };

/** The line every Awareness screen ends with. */
export const AWARENESS_NOTICE = 'Awareness, not diagnosis. For symptoms that worry you, see a doctor.';
export const PERSPECTIVE_NOTICE = 'A traditional perspective, shared for awareness. It is not a substitute for medical care.';

// ---------------------------------------------------------------- people and sources

export interface AwarenessSpeaker {
  id: string;
  name: string;
  /** "Dermatologist", "Ayurveda practitioner", "Yoga teacher", "Food scientist", "Dietitian". */
  role: string;
  /** "MD, Dermatology · 12 years", optional. */
  credentials: string | null;
  avatarUrl: string | null;
  sample: boolean;
}

/** Where an item was first published (a channel, journal, organisation or event). */
export interface AwarenessSource {
  name: string;
  /** The original, opened in the browser ("View source", "Read original"). */
  url: string | null;
}

export interface AwarenessChapter {
  title: string;
  atSeconds: number;
}

export interface RecipeDetail {
  servings: number;
  minutes: number;
  ingredients: { item: string; quantity: string }[];
  steps: string[];
  /** Per serving; estimates, always shown with "≈". */
  nutrition: { kcal: number; proteinG: number; carbsG: number; fatG: number; fibreG: number | null };
  /** The dietitian's explanation of why it helps. */
  explanation: string;
}

// ---------------------------------------------------------------- items

export interface AwarenessCard {
  id: string;
  kind: AwarenessKind;
  format: AwarenessFormat;
  section: AwarenessSection | null;
  /** The question or title: "How is hair fall assessed?". */
  title: string;
  /** "Dermatology", "Ayurveda", "Food Science"... */
  subject: string | null;
  speaker: AwarenessSpeaker | null;
  durationSeconds: number | null;
  /** ISO 639-1. */
  language: string;
  posterUrl: string | null;
  /** Conferences: the organiser and date. */
  organiser: string | null;
  date: string | null;
  /** Research: the publication and year ("Journal of Clinical Sleep Medicine · 2015"). */
  publication: string | null;
  year: number | null;
  source: AwarenessSource | null;
  /** A study the video discusses ("Read study"). */
  study: AwarenessSource | null;
  sample: boolean;
}

export interface AwarenessItem extends AwarenessCard {
  /** The published summary (conferences, research, explainers). */
  summary: string;
  videoUrl: string | null;
  chapters: AwarenessChapter[];
  recipe: RecipeDetail | null;
  /** Other speakers (conference panels). */
  panel: AwarenessSpeaker[];
  /** Topics this item belongs to, for "More on hair fall". */
  topics: { slug: string; title: string }[];
}

// ---------------------------------------------------------------- browse

export interface AwarenessHome {
  /** Recent conferences & podcasts, newest first; the first is featured. */
  recent: AwarenessCard[];
  sections: { section: AwarenessSection; items: AwarenessCard[]; total: number }[];
  /** Popular curated topics for the search suggestions. */
  popular: { slug: string; title: string }[];
}

export interface AwarenessCatalogue {
  section: AwarenessSection;
  items: AwarenessCard[];
  /** Topic filter chips for this section. */
  topics: { slug: string; title: string }[];
}

// ---------------------------------------------------------------- topic results

export interface TopicPlan {
  clubSlug: string;
  programSlug: string | null;
  title: string;
  focus: string;
  expert: string;
  days: number;
  access: 'free' | 'premium' | 'free_premium';
}

export interface AwarenessTopic {
  slug: string;
  title: string;
  /** One calm sentence on what the topic covers. */
  summary: string;
  /** When to see a doctor: plain warning signs. */
  redFlags: string[];
  medicine: AwarenessCard[];
  research: AwarenessCard[];
  ayurveda: AwarenessCard[];
  yoga: AwarenessCard[];
  foodScience: AwarenessCard[];
  /** The episode and the chapter that answers this topic. */
  podcast: { episode: AwarenessCard; chapter: AwarenessChapter | null } | null;
  recipes: AwarenessCard[];
  plan: TopicPlan | null;
}

export type AwarenessSearch =
  | { matched: true; query: string; topic: AwarenessTopic }
  | { matched: false; query: string; suggestions: { slug: string; title: string }[] };

export const awarenessSearchSchema = z.object({ q: z.string().trim().min(1).max(80) });
export type AwarenessSearchQuery = z.infer<typeof awarenessSearchSchema>;

/** "Hair-fall!", " HAIRFALL " → "hairfall": what aliases are matched on. */
export function normaliseConcern(q: string): string {
  return q
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ऀ-෿]+/g, '');
}
