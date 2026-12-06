#!/usr/bin/env node
/**
 * Generates src/components/icons/solar.generated.ts from @iconify-json/solar.
 *
 * Solar (by 480 Design, CC BY 4.0) is FitCraft's icon set: outline at rest,
 * filled two-tone when active. Only the icons named below ship. Names Solar
 * doesn't cover use a small hand-drawn path in the same 1.5 stroke style
 * (CUSTOM), and a few sport glyphs stay on Phosphor (see Icon.tsx).
 *
 * Run: node scripts/gen-solar-icons.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const set = JSON.parse(readFileSync(require.resolve('@iconify-json/solar/icons.json'), 'utf8'));

/** FitCraft icon name → Solar base name (without the style suffix). */
const MAP = {
  home: 'home-2',
  move: 'running-round',
  track: 'chart-2',
  user: 'user',
  users: 'users-group-rounded',
  bell: 'bell',
  more: 'menu-dots',
  heart: 'heart',
  comment: 'chat-round-line',
  chat: 'chat-round-dots',
  chevronLeft: 'alt-arrow-left',
  chevronRight: 'alt-arrow-right',
  chevronDown: 'alt-arrow-down',
  camera: 'camera',
  image: 'gallery',
  settings: 'settings',
  play: 'play',
  pause: 'pause',
  stop: 'stop',
  record: 'record-circle',
  droplet: 'waterdrop',
  zap: 'bolt',
  pin: 'map-point',
  lock: 'lock-keyhole',
  globe: 'global',
  trash: 'trash-bin-trash',
  edit: 'pen-2',
  flag: 'flag',
  send: 'plain',
  sparkle: 'stars-minimalistic',
  calendar: 'calendar',
  clock: 'clock-circle',
  award: 'medal-ribbon-star',
  refresh: 'refresh',
  info: 'info-circle',
  alert: 'danger-triangle',
  upload: 'upload',
  logout: 'logout-2',
  shield: 'shield-check',
  target: 'target',
  navigation: 'map-arrow-up',
  list: 'list',
  arrowRight: 'arrow-right',
  skip: 'skip-next',
  eyeOff: 'eye-closed',
  flame: 'fire',
  dumbbell: 'dumbbell-large-minimalistic',
  trophy: 'cup-star',
  trend: 'graph-up',
  share: 'share',
  grid: 'widget',
  userPlus: 'user-plus',
  userCheck: 'user-check',
  bookmark: 'bookmark',
  coffee: 'tea-cup',
  run: 'running-round',
  ghost: 'ghost',
  handshake: 'hand-shake',
  mic: 'microphone',
  food: 'chef-hat',
  bike: 'bicycling-round',
  swim: 'swimming',
  walk: 'walking-round',
  hike: 'hiking-round',
  basketball: 'basketball',
  volleyball: 'volleyball',
  tennis: 'tennis',
  football: 'football',
  mountains: 'mountains',
  heartbeat: 'heart-pulse',
  timer: 'stopwatch',
  racquet: 'tennis-2',
  music: 'music-note-2',
  stretch: 'stretching-round',
  bluetooth: 'bluetooth',
  bluetoothOn: 'bluetooth-wave',
  watch: 'watch-round',
  phone: 'smartphone',
  barcode: 'barcode',
  scan: 'scanner',
  swap: 'transfer-horizontal',
  sparkleFour: 'stars',
  confetti: 'confetti-minimalistic',
  diamond: 'diamond',
  document: 'document-text',
  feed: 'posts-carousel-vertical',
  wallet: 'wallet',
  repair: 'wrench',
  compose: 'pen-new-square',
  compass: 'compass',
  arrowUpRight: 'arrow-right-up',
  // Explore: reels and real stories
  volume: 'volume-loud',
  volumeOff: 'volume-cross',
  video: 'videocamera-record',
  reel: 'clapperboard-play',
  book: 'book-minimalistic',
  eye: 'eye',
  handHeart: 'hand-heart',
  cameraFlip: 'camera-rotate',
  galleryAdd: 'gallery-add',
};

const line = (d) => `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="${d}"/>`;
const bold = (d) => `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="${d}"/>`;

/** Glyphs Solar has no plain version of, drawn to match its 1.5 stroke and rounded ends. */
const CUSTOM = {
  plus: { line: line('M12 5v14M5 12h14'), fill: bold('M12 5v14M5 12h14') },
  minus: { line: line('M5 12h14'), fill: bold('M5 12h14') },
  close: { line: line('M6 6l12 12M18 6L6 18'), fill: bold('M6 6l12 12M18 6L6 18') },
  check: { line: line('M5 12.5l4.5 4.5L19 7.5'), fill: bold('M5 12.5l4.5 4.5L19 7.5') },
  search: {
    line: '<g fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11.5" cy="11.5" r="9.5"/><path stroke-linecap="round" d="M18.5 18.5L22 22"/></g>',
    fill: '<g fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11.5" cy="11.5" r="9.5"/><path stroke-linecap="round" d="M18.5 18.5L22 22"/></g>',
  },
  // Crossed blades for Challenge (Solar has no swords).
  swords: {
    line: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M3.5 3.5h3l8 8M20.5 3.5h-3l-8 8"/><path d="M3.5 3.5v3l8 8M20.5 3.5v3l-8 8"/><path d="M8 15.5l-3.5 3.5M16 15.5l3.5 3.5M6.5 13.5l4 4M17.5 13.5l-4 4"/></g>',
    fill: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.1"><path d="M3.5 3.5h3l8 8M20.5 3.5h-3l-8 8"/><path d="M3.5 3.5v3l8 8M20.5 3.5v3l-8 8"/><path d="M8 15.5l-3.5 3.5M16 15.5l3.5 3.5M6.5 13.5l4 4M17.5 13.5l-4 4"/></g>',
  },
};

const pick = (base, styles) => {
  for (const s of styles) {
    const icon = set.icons[`${base}-${s}`];
    if (icon) return icon.body;
  }
  return null;
};

const out = {};
const missing = [];
for (const [name, base] of Object.entries(MAP)) {
  const l = pick(base, ['linear', 'bold']);
  const f = pick(base, ['bold-duotone', 'bold', 'linear']);
  if (!l || !f) {
    missing.push(`${name} → ${base}`);
    continue;
  }
  out[name] = { line: l, fill: f };
}
Object.assign(out, CUSTOM);

if (missing.length) {
  console.error(`Solar has no icon for: ${missing.join(', ')}. Add a CUSTOM entry or keep a fallback in Icon.tsx.`);
  process.exitCode = 1;
}

// Iconify bodies can carry ids (masks, clips); prefix them per icon so two icons on a screen never clash.
const scope = (name, body) => body.replace(/id="([^"]+)"/g, `id="${name}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#${name}-$1)`);

const lines = Object.entries(out)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, v]) => `  ${name}: { line: ${JSON.stringify(scope(name, v.line))}, fill: ${JSON.stringify(scope(`${name}-f`, v.fill))} },`);

const file = `// Generated by scripts/gen-solar-icons.mjs from @iconify-json/solar ${set.info?.version ?? ''}. Do not edit by hand.
// Solar icon set by 480 Design, licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).

export interface SolarGlyph {
  /** Outline, used at rest. */
  line: string;
  /** Filled two-tone, used when active or given. */
  fill: string;
}

export const SOLAR = {
${lines.join('\n')}
} satisfies Record<string, SolarGlyph>;

export type SolarName = keyof typeof SOLAR;
`;

const target = join(here, '..', 'src', 'components', 'icons', 'solar.generated.ts');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, file);
console.log(`Wrote ${Object.keys(out).length} icons to ${target}`);
