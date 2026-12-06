import {
  LIFE_STORY_MAX_PHOTOS,
  LIFE_STORY_PROMPTS,
  type LifeStory,
  type LifeStoryCandidates,
  type LifeStoryHelped,
  type LifeStoryMilestone,
  type LifeStoryPromptKey,
  type LifeStoryTheme,
  type SaveLifeStoryInput,
  type UserSummary,
  type Visibility,
} from '@fitcraft/shared';

/**
 * The composer's working copy of a real story. Photos upload as soon as they
 * are picked; `key` is the storage key once that has finished.
 */
export interface DraftPhoto {
  id: string;
  key: string | null;
  /** A local file while it uploads, the public URL after. */
  uri: string;
  caption: string;
  alt: string;
  beforeAfter: boolean;
  /** Which part of the story it sits under. */
  section: LifeStoryPromptKey | null;
  status: 'uploading' | 'ready' | 'failed';
}

export interface DraftCover {
  key: string | null;
  uri: string;
  status: 'uploading' | 'ready' | 'failed';
}

export interface Draft {
  title: string;
  summary: string;
  theme: LifeStoryTheme;
  cover: DraftCover | null;
  answers: Record<LifeStoryPromptKey, string>;
  photos: DraftPhoto[];
  milestoneKeys: string[];
  helpedKeys: string[];
  visibility: Visibility;
  showPlace: boolean;
  place: string;
  showAgeRange: boolean;
  contentNote: string;
  aiEdited: boolean;
}

export const PROMPT_KEYS: LifeStoryPromptKey[] = LIFE_STORY_PROMPTS.map((p) => p.key);
export const TITLE_MAX = 120;
export const SUMMARY_MAX = 240;
export const BODY_MAX = 4000;
export const NOTE_MAX = 120;
export const PLACE_MAX = 60;
export const MILESTONES_MAX = 12;
export const HELPED_MAX = 6;
/** One photo set for the whole story keeps it simple; each photo sits under one part. */
export const PHOTOS_MAX = LIFE_STORY_MAX_PHOTOS;

const emptyAnswers = () => Object.fromEntries(PROMPT_KEYS.map((k) => [k, ''])) as Record<LifeStoryPromptKey, string>;

export function emptyDraft(): Draft {
  return {
    title: '',
    summary: '',
    theme: 'first_steps',
    cover: null,
    answers: emptyAnswers(),
    photos: [],
    milestoneKeys: [],
    helpedKeys: [],
    visibility: 'everyone',
    showPlace: false,
    place: '',
    showAgeRange: false,
    contentNote: '',
    aiEdited: false,
  };
}

/** The storage key inside a public media URL (`…/users/{id}/life_story/{uuid}.jpg`). */
export const keyFromUrl = (url: string) => url.match(/users\/[^?#]+/)?.[0] ?? url;

/** "club:abc" style keys for helped items the candidates don't list any more. */
const helpedKey = (h: Pick<LifeStoryHelped, 'type' | 'id'>, c?: LifeStoryCandidates | null) => c?.helped.find((x) => x.type === h.type && x.id === h.id)?.key ?? `${h.type}:${h.id}`;

export function draftFromStory(s: LifeStory, c?: LifeStoryCandidates | null): Draft {
  const d = emptyDraft();
  const photos: DraftPhoto[] = [];
  for (const sec of s.sections) {
    d.answers[sec.promptKey] = sec.body;
    sec.photos.forEach((p, i) => photos.push({ id: `${sec.promptKey}-${i}-${p.url}`, key: keyFromUrl(p.url), uri: p.url, caption: p.caption, alt: p.alt, beforeAfter: p.beforeAfter, section: sec.promptKey, status: 'ready' }));
  }
  return {
    ...d,
    title: s.title,
    summary: s.summary,
    theme: s.theme,
    cover: s.coverUrl ? { key: keyFromUrl(s.coverUrl), uri: s.coverUrl, status: 'ready' } : null,
    photos: photos.slice(0, PHOTOS_MAX),
    milestoneKeys: s.milestones.map((m) => m.key),
    helpedKeys: s.helped.map((h) => helpedKey(h, c)),
    visibility: s.visibility,
    showPlace: !!s.author.place,
    place: s.author.place ?? '',
    showAgeRange: !!s.author.ageRange,
    contentNote: s.contentNote ?? '',
    aiEdited: s.aiEdited,
  };
}

export const answeredKeys = (d: Draft) => PROMPT_KEYS.filter((k) => d.answers[k].trim().length > 0);

/** Worth saving: anything the author has written, picked or added. */
export const hasContent = (d: Draft) => !!(d.title.trim() || d.summary.trim() || answeredKeys(d).length || d.photos.length || d.cover || d.milestoneKeys.length || d.helpedKeys.length);

/** A photo sits under its chosen part, or the first answered one when that part is empty. */
export const photoSection = (p: DraftPhoto, answered: LifeStoryPromptKey[]) => (p.section && answered.includes(p.section) ? p.section : (answered[0] ?? null));

/** The draft as the API takes it (`POST /life-stories`, `PATCH /life-stories/:id`). */
export function draftToInput(d: Draft): SaveLifeStoryInput {
  const answered = answeredKeys(d);
  return {
    title: d.title.trim().slice(0, TITLE_MAX),
    summary: d.summary.trim().slice(0, SUMMARY_MAX),
    coverKey: d.cover?.key ?? null,
    theme: d.theme,
    sections: answered.map((k) => ({
      promptKey: k,
      body: d.answers[k].trim().slice(0, BODY_MAX),
      photos: d.photos
        .filter((p) => p.key && photoSection(p, answered) === k)
        .slice(0, LIFE_STORY_MAX_PHOTOS)
        .map((p) => ({ key: p.key!, caption: p.caption.trim().slice(0, 200), alt: p.alt.trim().slice(0, 200), beforeAfter: p.beforeAfter })),
    })),
    milestoneKeys: d.milestoneKeys.slice(0, MILESTONES_MAX),
    helpedKeys: d.helpedKeys.slice(0, HELPED_MAX),
    visibility: d.visibility,
    place: d.showPlace && d.place.trim() ? d.place.trim().slice(0, PLACE_MAX) : null,
    showAgeRange: d.showAgeRange,
    contentNote: d.contentNote.trim() ? d.contentNote.trim().slice(0, NOTE_MAX) : null,
    aiEdited: d.aiEdited,
  };
}

/** "50s" from a birth year, for the preview (the server works out the real one). */
function ageRange(birthYear: number | null | undefined): string | null {
  if (!birthYear) return null;
  const age = new Date().getFullYear() - birthYear;
  return age >= 18 ? `${Math.floor(age / 10) * 10}s` : null;
}

const words = (d: Draft) => PROMPT_KEYS.reduce((n, k) => n + (d.answers[k].trim() ? d.answers[k].trim().split(/\s+/).length : 0), 0);

/** The draft shaped as a story, for the composer's preview (the reader layout). */
export function previewStory(
  d: Draft,
  ctx: { author: UserSummary; birthYear: number | null | undefined; candidates: LifeStoryCandidates | null | undefined; saved: LifeStory | null | undefined },
): LifeStory {
  const { author, candidates, saved } = ctx;
  const answered = answeredKeys(d);
  const milestones: LifeStoryMilestone[] = candidates
    ? candidates.milestones.filter((m) => d.milestoneKeys.includes(m.key))
    : (saved?.milestones.filter((m) => d.milestoneKeys.includes(m.key)) ?? []);
  const helped: LifeStoryHelped[] = candidates
    ? candidates.helped.filter((h) => d.helpedKeys.includes(h.key)).map(({ key: _key, ...h }) => h)
    : (saved?.helped ?? []);
  return {
    id: saved?.id ?? 'preview',
    author: {
      ...author,
      place: d.showPlace && d.place.trim() ? d.place.trim() : null,
      ageRange: d.showAgeRange ? (saved?.author.ageRange ?? ageRange(ctx.birthYear)) : null,
      memberSince: saved?.author.memberSince ?? '',
    },
    title: d.title.trim(),
    summary: d.summary.trim(),
    coverUrl: d.cover?.uri ?? null,
    theme: d.theme,
    readMinutes: Math.max(1, Math.round(words(d) / 200)),
    quote: null,
    highlight: null,
    publishedAt: null,
    featured: false,
    isDemo: false,
    sections: answered.map((k) => {
      const prompt = LIFE_STORY_PROMPTS.find((p) => p.key === k)!;
      return {
        promptKey: k,
        heading: prompt.heading,
        body: d.answers[k].trim(),
        photos: d.photos.filter((p) => photoSection(p, answered) === k && p.status !== 'failed').map((p) => ({ url: p.uri, caption: p.caption.trim(), alt: p.alt.trim(), beforeAfter: p.beforeAfter })),
      };
    }),
    milestones,
    helped,
    contentNote: d.contentNote.trim() || null,
    language: saved?.language ?? 'en',
    visibility: d.visibility,
    state: saved?.state ?? 'draft',
    aiEdited: d.aiEdited,
    hasHelped: false,
    isMine: true,
    mine: null,
    // Updates are added after publishing, from Your story; the preview shows the ones already published.
    updates: (saved?.updates ?? []).filter((u) => u.state === 'published'),
    canTranslate: false,
    updatedAt: '',
  };
}
