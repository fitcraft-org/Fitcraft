/**
 * FitCraft "Frost" design tokens — the single source for colour, type,
 * spacing, materials and motion in the app.
 *
 * Ambiance: one matte canvas for the whole app (`ambiance.matte`): Carbon
 * behind the Feed, Slate grey behind chats, Graphite everywhere else, each
 * with a fine grain and one very faint light at the top in its section's
 * tone (people sky, movement apricot, Market sage, Awareness lavender).
 * Screens not yet moved to it still use the older night sky (`orbs`).
 * Never rose or pink, anywhere.
 *
 * Materials (only these five):
 * - Liquid glass: the floating control layer (tab bar, top-bar buttons, the
 *   chat bar, trays, menus). Real Liquid Glass on iOS 26+, a clear specular
 *   rendition elsewhere. Never on content.
 * - Glass: see-through frosted cards with a bright top edge. Every card is
 *   the same neutral glass: no tints, coloured borders or glows per card.
 * - Raised matte: buttons and switches that rise off the page with soft
 *   neumorphic depth and press in when touched.
 * - Well: a track cut into the surface, for segmented switches and bars.
 * - Light: a meaning colour, for progress and the key mark on a card.
 *
 * Colour: a small palette where each colour has one job (`tones`): blue for
 * actions, links and selection; apricot for movement, sport and live; sage
 * for done, wins, rewards and food; lavender for AI, calm and health
 * information; sky for people and community. Cards are neutral and text is
 * white and greys: a tone only marks progress, rings, chart marks, icon wells
 * and the page's faint light, never text or a whole surface. Each `metric`
 * name maps to the tone of its meaning. Warnings are signal orange and red is
 * kept for errors and destructive actions. No lime, mint, coral, amber or
 * gold, never rose or pink, and no decorative coloured dots.
 * Type: Geist for everything we read (labels and data included; there is no
 * monospace face), Sora for big numbers, Instrument Serif for News headlines.
 *
 * Contrast rules (WCAG AA):
 * - `primary` is a FILL colour (vital blue). Text on it uses `onPrimary` (ink, ~7.6:1).
 * - Blue text and icons use `primaryText` (~12:1 on the canvas).
 * - Metric inks are tuned light enough for 4.5:1 on the night canvas.
 */

export const palette = {
  /** Carbon: the matte black behind the Feed (see `ambiance.matte`). */
  carbon: '#0C0E12',
  night950: '#05070B',
  night900: '#070B12',
  night800: '#0A101A',
  night700: '#0F1724',
  deepBlue: '#1B3A5C',
  vital300: '#A6DCFF',
  vital500: '#6AA6FF',
  aqua500: '#6FE0D2',
  aqua200: '#BFF5EC',
  ink: '#06121F',
  frost: '#EEF3F9',
  white: '#FFFFFF',
  green500: '#3DDC97',
  /** Signal orange for warnings that need action: the warm complement of the blue, never amber. */
  signal500: '#FF7A45',
  /** A clean red, never rose or pink. */
  red500: '#FF5C52',
} as const;

/** At least two colour stops, as `expo-linear-gradient` requires. */
export type Gradient = readonly [string, string, ...string[]];

export interface ColorScheme {
  background: string;
  /** Slightly different canvas for grouped areas. */
  backgroundAlt: string;
  surface: string;
  surfaceRaised: string;
  /** Translucent surface for bars and overlays. */
  surfaceGlass: string;
  /** Solid surface for sheets and menus that float over content. */
  sheet: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;

  /** Brand fill (buttons, rings, active states). Text on it uses onPrimary. */
  primary: string;
  primaryPressed: string;
  onPrimary: string;
  /** Brand-tinted text and icons that meet AA on this scheme. */
  primaryText: string;
  primarySoft: string;
  primaryGlow: string;

  /** Secondary data colour (food, nutrition, comparisons). */
  accent: string;
  accentSoft: string;
  /** Text and icons in the accent hue that meet AA on surfaces. */
  accentText: string;
  /** Calm / mind / recovery. */
  calm: string;
  calmSoft: string;

  success: string;
  warning: string;
  danger: string;
  info: string;
  /** Labels estimates (AI, MET-based kcal) — never shown as measurements. */
  estimate: string;
  /** Modal backdrop. */
  scrim: string;

  /** Activity rings: movement, training, mind, food tracking. */
  ringMove: string;
  ringTrain: string;
  ringMind: string;
  ringTrack: string;

  gradientHero: Gradient;
  gradientPrimary: Gradient;
  gradientEnergy: Gradient;
  gradientCalm: Gradient;
  gradientSheen: Gradient;

  /** White pills and the one bold card per screen. */
  inverse: string;
  onInverse: string;
  inverseMuted: string;
  /** Legacy names for the bold card, kept while screens move over. */
  cream: string;
  onCream: string;
  creamMuted: string;
  white: string;
  onWhite: string;
  gradientSilver: Gradient;
  /** Thin edge on cards and chips. */
  hairline: string;
  /** Chart grid lines and empty tracks. */
  track: string;
}

/**
 * Frost: one dark theme on the matte graphite canvas (the same base as
 * `ambiance.matte`), neutral frosted cards, white and grey text and a single
 * soft blue accent for actions and progress. Translucent surfaces assume the
 * canvas behind them; anything floating over content uses `sheet`.
 */
const frost: ColorScheme = {
  background: '#141519',
  backgroundAlt: '#1A1B1F',
  surface: 'rgba(255, 255, 255, 0.05)',
  surfaceRaised: 'rgba(255, 255, 255, 0.09)',
  surfaceGlass: 'rgba(20, 21, 25, 0.86)',
  sheet: '#1C1E23',
  border: 'rgba(255, 255, 255, 0.10)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',
  text: '#EEF3F9',
  textMuted: '#A9B6C6',
  textSubtle: '#7D8A9C',

  primary: '#6AA6FF',
  primaryPressed: '#5A93EA',
  onPrimary: '#06121F',
  primaryText: '#8DBBFF',
  primarySoft: 'rgba(106, 166, 255, 0.16)',
  primaryGlow: 'rgba(106, 166, 255, 0.45)',

  accent: '#8DBBFF',
  accentSoft: 'rgba(141, 187, 255, 0.12)',
  accentText: '#A9CCFF',
  calm: '#8DBBFF',
  calmSoft: 'rgba(141, 187, 255, 0.12)',

  success: '#3DDC97',
  /** Signal orange, not amber: only for warnings that need action (GPS lost, sync failed). */
  warning: '#FF7A45',
  danger: '#FF5C52',
  info: '#8DBBFF',
  /** Mist, not amber: an estimate is marked by its "≈" and its label, never by a warning colour. */
  estimate: '#C3D0E0',
  scrim: 'rgba(6, 7, 9, 0.72)',

  ringMove: '#6AA6FF',
  ringTrain: '#EEF3F9',
  ringMind: '#A6DCFF',
  ringTrack: '#C9D6E8',

  gradientHero: ['#1A1B1F', '#17181C', '#141519'],
  /** Main actions: ice blue into the accent and a soft periwinkle (no teal). */
  gradientPrimary: ['#B8D4FF', '#8DBBFF', '#8C8EFF'],
  gradientEnergy: ['#8DBBFF', '#8C8EFF'],
  gradientCalm: ['#8DBBFF', '#C9D6E8'],
  gradientSheen: ['rgba(255,255,255,0.09)', 'rgba(255,255,255,0.015)'],

  inverse: '#EEF3F9',
  onInverse: '#06121F',
  inverseMuted: '#5B6676',
  cream: '#EEF3F9',
  onCream: '#06121F',
  creamMuted: '#5B6676',
  white: '#EEF3F9',
  onWhite: '#06121F',
  gradientSilver: ['#FFFFFF', '#D2E0F0'],
  hairline: 'rgba(255, 255, 255, 0.12)',
  track: 'rgba(255, 255, 255, 0.08)',
};

/** One theme; `light` stays as an alias so callers that read it keep compiling. */
export const colors: { light: ColorScheme; dark: ColorScheme } = { light: frost, dark: frost };

export const space = { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;

export const radius = { sm: 12, md: 18, lg: 28, xl: 34, pill: 999 } as const;

export const font = {
  family: {
    regular: 'Geist_400Regular',
    medium: 'Geist_500Medium',
    semibold: 'Geist_600SemiBold',
    bold: 'Geist_700Bold',
    extrabold: 'Geist_700Bold',
    /** Screen titles and headings. */
    display: 'Geist_500Medium',
    displayHeavy: 'Geist_600SemiBold',
    condensed: 'Geist_600SemiBold',
    displayMedium: 'Geist_400Regular',
    /** Numbers: Geist's figures with tabular spacing read cleanly at every size, outdoors too. */
    numeral: 'Geist_500Medium',
    /** Light display weight for large quiet titles. */
    serif: 'Geist_300Light',
    /** Small labels: section headings, eyebrows, stat captions. Uppercase only for a few words. */
    label: 'Geist_500Medium',
    /** Meta lines and small data (times, counts, units). Pair with tabular figures where numbers line up. */
    meta: 'Geist_400Regular',
    /** Hero numbers: Sora Light, a clean geometric face that stays readable at every size. */
    dot: 'Sora_300Light',
    /** Numbers that must read at a glance (Simple view, small metrics). */
    metric: 'Sora_400Regular',
    metricStrong: 'Sora_500Medium',
    /** News headlines. Two families only (Geist for words, Sora for numbers), so this is Geist too. */
    editorial: 'Geist_600SemiBold',
  },
  size: { xs: 12, sm: 14, md: 16, lg: 17, xl: 20, '2xl': 24, '3xl': 30, display: 40, hero: 72, metric: 32 },
  lineHeight: { tight: 1.12, normal: 1.45, relaxed: 1.5 },
  /** Letter spacing: tracked overlines, tightened display type. */
  tracking: { overline: 0.7, display: -0.8, hero: -2.5, metric: -1 },
} as const;

/** Minimum touch target (iOS HIG / Material). */
export const touchTarget = 44;

/** Durations in ms. */
export const motion = { fast: 160, normal: 280, slow: 480, stagger: 45 } as const;

/** Spring presets (Reanimated `withSpring` config). */
export const springs = {
  /** Critically damped: settles fast with no overshoot. */
  snappy: { damping: 26, stiffness: 320, mass: 0.8 },
  gentle: { damping: 24, stiffness: 160, mass: 1 },
  /** A hint of overshoot, used sparingly (kudos, check-in, the AI bubble). */
  bouncy: { damping: 15, stiffness: 190, mass: 0.8 },
  /** Soft movement for sheets and large surfaces. */
  fluid: { damping: 22, stiffness: 190, mass: 0.9 },
} as const;

/** Scale applied to pressables while held. */
export const pressScale = 0.97;

/** Deep, soft shadows under floating glass. */
export const elevation = {
  card: { shadowColor: '#03070C', shadowOpacity: 0.25, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
  floating: { shadowColor: '#03070C', shadowOpacity: 0.45, shadowRadius: 26, shadowOffset: { width: 0, height: 12 }, elevation: 12 },
} as const;

// ---------------------------------------------------------------- Frost: metrics, materials, ambiance

/**
 * The one accent and its neutral partner. `ink` is for progress, rings, chart
 * marks and active icons (text and numbers stay white or grey); `soft` fills a
 * track or a selected chip; `glow` is a whisper of light, never a halo.
 */
export const accent = {
  ink: '#8DBBFF',
  soft: 'rgba(141,187,255,0.12)',
  glow: 'rgba(141,187,255,0.16)',
} as const;
const neutralMark = { ink: '#EEF3F9', soft: 'rgba(255,255,255,0.045)', glow: 'rgba(255,255,255,0.08)' } as const;

/**
 * Metric tones, kept as names so screens still say what a number is. Each
 * resolves to the palette tone of its meaning (see `metric` below): effort
 * (move, distance, pace, heart, streak) is apricot, records and food sage,
 * body lavender, water blue, and `neutral` white.
 */
const tone = (ink: string, r: number, g: number, b: number) => ({ ink, soft: `rgba(${r},${g},${b},0.14)`, glow: `rgba(${r},${g},${b},0.22)`, wash: `rgba(${r},${g},${b},0.10)` }) as const;

/**
 * The colour system, deliberately small. Each colour has one job:
 * - primary (blue): actions, links, active states;
 * - secondary (lavender): calm, recovery, Awareness and the assistant;
 * - accent (apricot): energy and movement, the one warm note;
 * - success (sage): rewards, earnings, goals reached;
 * - sky: people and community.
 * All are soft pastels of similar weight, so none shouts. They mark rings,
 * charts, icons and a hero card's glow; surfaces and text stay neutral.
 * Warnings stay signal orange and errors red (see the theme).
 */
export const tones = {
  action: tone('#8DBBFF', 141, 187, 255),
  move: tone('#FFB995', 255, 185, 149),
  calm: tone('#B9ABFF', 185, 171, 255),
  reward: tone('#A3DDB4', 163, 221, 180),
  social: tone('#8FD3F4', 143, 211, 244),
} as const;
export type Tone = keyof typeof tones;

export const metric = {
  move: tones.move,
  distance: tones.move,
  pace: tones.move,
  heart: tones.move,
  streak: tones.move,
  record: tones.reward,
  body: tones.calm,
  water: tones.action,
  food: tones.reward,
  neutral: neutralMark,
} as const;
export type MetricTone = keyof typeof metric;

/** The five materials. Shadows are CSS box-shadow strings (React Native 0.76+ and web). */
export const materials = {
  /**
   * Liquid glass: the floating control layer only (tab bar, top-bar buttons,
   * the chat bar, trays, menus, toasts). Real Liquid Glass on iOS 26+; this
   * rendition elsewhere: clear fill, strong blur, a bright specular rim that
   * is brighter at the top left, a faint violet-to-teal edge light, and a
   * soft lift. Never on content, never glass on glass.
   */
  liquid: {
    fill: 'rgba(14,22,36,0.38)',
    /** Android and Reduce Transparency: no live blur. */
    fillSolid: 'rgba(18,27,43,0.94)',
    border: 'rgba(255,255,255,0.20)',
    blur: 55,
    /** Specular light across the top, fading by mid-height. */
    specular: ['rgba(255,255,255,0.22)', 'rgba(255,255,255,0.04)', 'rgba(255,255,255,0)'],
    /** The faint light caught by the lower edge (neutral, no hue). */
    edge: ['rgba(255,255,255,0.0)', 'rgba(255,255,255,0.05)', 'rgba(255,255,255,0.08)'],
    shadow:
      'inset 0 1px 0.5px rgba(255,255,255,0.55), inset 1px 0 0.5px rgba(255,255,255,0.16), inset 0 -1px 0.5px rgba(255,255,255,0.10), inset 0 0 14px rgba(255,255,255,0.06), 0 12px 30px rgba(0,0,0,0.42)',
    /** While pressed: the rim brightens and the lift shrinks. */
    pressed: 'inset 0 1px 1px rgba(255,255,255,0.75), inset 0 0 22px rgba(255,255,255,0.12), 0 6px 16px rgba(0,0,0,0.38)',
    /** Tint for the chosen item inside liquid glass (the open tab). */
    selected: 'rgba(255,255,255,0.16)',
  },
  glass: {
    fill: 'rgba(20,28,44,0.30)',
    /** Where live blur is too costly (Android, long lists). */
    fillSolid: 'rgba(22,30,46,0.84)',
    border: 'rgba(255,255,255,0.14)',
    blur: 40,
    sheen: ['rgba(255,255,255,0.11)', 'rgba(255,255,255,0)'],
    shadow: 'inset 0 1px 0 rgba(255,255,255,0.20), inset 0 0 24px rgba(255,255,255,0.03), 0 18px 40px rgba(0,0,0,0.38)',
  },
  raised: {
    fill: '#0F1622',
    border: 'rgba(255,255,255,0.075)',
    shadow: 'inset 1px 1px 0 rgba(255,255,255,0.09), inset -1px -1px 0 rgba(0,0,0,0.35), -5px -5px 14px rgba(255,255,255,0.03), 8px 10px 22px rgba(0,0,0,0.55)',
    pressed: 'inset 4px 4px 10px rgba(0,0,0,0.55), inset -3px -3px 8px rgba(255,255,255,0.04)',
  },
  well: {
    fill: '#0B111B',
    shadow: 'inset 3px 3px 8px rgba(0,0,0,0.55), inset -2px -2px 6px rgba(255,255,255,0.035)',
  },
} as const;

/** The scenes of the matte canvas, and the section tone each one's light takes (`null`: neutral, no light). */
export type SceneName = 'feed' | 'chat' | 'base' | 'activity' | 'market' | 'news' | 'awareness' | 'challenges' | 'clubs' | 'explore' | 'profile';
const SCENE_TONE: Record<SceneName, Tone | null> = {
  feed: 'social',
  explore: 'social',
  chat: 'social',
  clubs: 'social',
  profile: 'social',
  activity: 'move',
  challenges: 'move',
  market: 'reward',
  news: 'calm',
  awareness: 'calm',
  base: null,
};

/**
 * A section's light: one soft radial pool centred at the top of the page
 * (centre and radius as % of the screen), fading to nothing by about two
 * thirds of the way down. About 7% at its centre: the pastels are close to
 * white, so at 5% or less they only lift the grey and no hue reads; at 7% the
 * tone is a hint you feel at the top, still well short of a coloured
 * background (it lifts the base by about 8 levels of 255). Sage sits a step
 * lower so the faintest grey keeps 4.5:1 over it.
 */
const SECTION_LIGHT = {
  cx: '50%',
  cy: '0%',
  r: '80%',
  strength: { action: 0.07, move: 0.07, calm: 0.07, reward: 0.065, social: 0.07 } as Record<Tone, number>,
} as const;
const sectionLight = (tone: Tone, strength: number = SECTION_LIGHT.strength[tone]) => ({ color: tones[tone].ink, cx: SECTION_LIGHT.cx, cy: SECTION_LIGHT.cy, r: SECTION_LIGHT.r, strength, tone });

/** The night ambiance: the canvas and the still pools of light behind the glass (centre and radius as % of the screen). */
export const ambiance = {
  canvas: ['#0B111B', '#080C14', '#06080D'] as const,
  /** Retired night sky: kept neutral so nothing paints coloured pools behind the cards. */
  orbs: [{ color: '#DCE6F2', cx: '50%', cy: '0%', r: '70%', opacity: 0.04 }],
  liveOrb: '#DCE6F2',
  /**
   * The FitCraft canvas: one matte surface for the whole app, with a small
   * change per page (a step in shade and one very faint light).
   * - Carbon (Feed) is the darkest: people's photos carry the colour there.
   * - Slate (chats) is a dark matte grey, calm for long reading.
   * - Graphite is every other page.
   * - Not pure black: #000 with white text glares and smears on OLED while
   *   scrolling; these keep text at 15-17:1, well past AA.
   * - Matte comes from a fine fixed grain (`grain` is its strength), never a
   *   gradient across the screen.
   * - Section tint: each section's page carries one soft pool of light at the
   *   top in its tone (`sceneTone`), at a whisper (`sectionLight.strength`):
   *   a hint of colour that tells you where you are, never a coloured
   *   background, and it never tints the cards. People (Feed, Explore, chats,
   *   Clubs, Profile) are sky; movement (Activity, Challenges) apricot; the
   *   Market sage; Awareness lavender. `base` (generic inner pages) stays
   *   neutral with no light. Text over the light keeps AA even at its centre:
   *   white about 15:1 and the faintest grey (#7D8A9C) at least 4.5:1. Never
   *   rose.
   */
  matte: {
    grain: 0.09,
    carbon: '#0C0E12',
    slate: '#1A1B1F',
    graphite: '#141519',
    /** Each scene's section tone (a key of `tones`); `null` keeps the page neutral. */
    sceneTone: SCENE_TONE,
    /** Where a section's light sits and how strong it is: one soft pool centred at the top. */
    sectionLight: SECTION_LIGHT,
    scenes: {
      feed: { base: '#0C0E12', light: sectionLight('social') },
      // Slate is lighter than Graphite, so its light is half as strong to keep the faintest grey at AA.
      chat: { base: '#1A1B1F', light: sectionLight('social', 0.035) },
      base: { base: '#141519', light: null },
      activity: { base: '#141519', light: sectionLight('move') },
      market: { base: '#141519', light: sectionLight('reward') },
      news: { base: '#141519', light: sectionLight('calm') },
      /** The same as `news`: Awareness pages (the Home dot keeps the key `news`). */
      awareness: { base: '#141519', light: sectionLight('calm') },
      challenges: { base: '#141519', light: sectionLight('move') },
      clubs: { base: '#141519', light: sectionLight('social') },
      explore: { base: '#141519', light: sectionLight('social') },
      profile: { base: '#141519', light: sectionLight('social') },
    },
    /** A friend live in this chat: a faint light along the top (the accent, barely there). */
    live: { color: '#8DBBFF', strength: 0.05 },
  },
} as const;
