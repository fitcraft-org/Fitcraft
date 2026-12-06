import type { SneakerClass, SneakerRarity } from '@fitcraft/shared';
import { useId } from 'react';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

/**
 * Glow and trim colour for each rarity, in the app's one cool family: grey,
 * steel, the blue accent, silver-blue and platinum. Never pink, gold or amber.
 */
export const RARITY_COLORS: Record<SneakerRarity, [string, string]> = {
  common: ['#AEB8C4', '#7D8894'],
  uncommon: ['#A9C4E8', '#7FA7C9'],
  rare: ['#8DBBFF', '#5C80B8'],
  epic: ['#C9D6E8', '#8DBBFF'],
  legendary: ['#EEF3F9', '#A6DCFF'],
};

/**
 * Upper colourways per class (upper, trim, sole); the seed picks one, so
 * siblings of a class differ. All cool and quiet: graphite, slate, steel,
 * ivory and ice, with the blue accent as the only colour.
 */
const CLASS_PALETTES: Record<SneakerClass, [string, string, string][]> = {
  walker: [
    ['#2A2D34', '#8B97A8', '#EEF3F9'],
    ['#3A4A5C', '#7FA7C9', '#EEF2F6'],
    ['#4A4D55', '#C9D6E8', '#F4F6F8'],
  ],
  jogger: [
    ['#1E2A3A', '#8DBBFF', '#EAF0FF'],
    ['#3C4048', '#AEB8C4', '#F4F6F8'],
    ['#26303C', '#5C80B8', '#E8EEF6'],
  ],
  runner: [
    ['#1C1E23', '#8DBBFF', '#EEF3F9'],
    ['#CFCBC3', '#7D8894', '#F6F4F0'],
    ['#2A2D34', '#5C80B8', '#EAF0FF'],
  ],
  trainer: [
    ['#23262C', '#7FA7C9', '#F0F4F8'],
    ['#33363D', '#8DBBFF', '#F4F6F8'],
    ['#1F2329', '#AEB8C4', '#EEF3F9'],
  ],
  yogi: [
    ['#3A3D44', '#C9D6E8', '#F6F7F9'],
    ['#1E2A3A', '#A6DCFF', '#EEF3F9'],
    ['#B8BCC4', '#5C80B8', '#F4F6F8'],
  ],
};

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A generated sneaker: colourway from the class and seed, glow and trim from
 * the rarity. An unhatched sneaker (still in Oxygen) is drawn as a glowing
 * silhouette with a question mark.
 */
export function SneakerArt({
  seed,
  cls,
  rarity,
  width = 200,
  hatched = true,
  background = true,
}: {
  seed: number;
  cls: SneakerClass | null;
  rarity: SneakerRarity | null;
  width?: number;
  hatched?: boolean;
  background?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const rand = seeded(seed);
  const show = hatched && cls && rarity;
  const palettes = CLASS_PALETTES[cls ?? 'trainer'];
  const [dark, mid, light] = palettes[Math.floor(rand() * palettes.length)]!;
  const [glowA, glowB] = rarity ? RARITY_COLORS[rarity] : ['#8DBBFF', '#B9ABFF'];
  const tilt = -4 + rand() * 4;
  const stripeLift = rand() * 6;
  const height = width * 0.62;

  return (
    <Svg width={width} height={height} viewBox="0 0 200 124">
      <Defs>
        <RadialGradient id={`glow${uid}`} cx="50%" cy="58%" r="55%">
          <Stop offset="0" stopColor={glowA} stopOpacity={show ? 0.55 : 0.35} />
          <Stop offset="0.55" stopColor={glowB} stopOpacity={0.14} />
          <Stop offset="1" stopColor={glowB} stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id={`upper${uid}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={show ? mid : '#1B2A3E'} />
          <Stop offset="1" stopColor={show ? dark : '#1F1528'} />
        </LinearGradient>
        <LinearGradient id={`trim${uid}`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={glowA} />
          <Stop offset="1" stopColor={glowB} />
        </LinearGradient>
      </Defs>
      {background ? <Circle cx="100" cy="70" r="66" fill={`url(#glow${uid})`} /> : null}
      {/* Ground shadow */}
      <Path
        d="M30 112 C70 118 140 118 180 112 C140 108 70 108 30 112 Z"
        fill="#000"
        opacity={0.35}
      />
      <G transform={`rotate(${tilt.toFixed(2)} 100 80)`}>
        {/* Outsole */}
        <Path
          d="M24 98 L188 98 C188 103 184 107 177 107 L31 107 C25 107 22 103 24 98 Z"
          fill={show ? dark : '#140D1A'}
        />
        {/* Midsole */}
        <Path
          d="M22 86 L186 86 C191 86 193 91 190 95 L188 98 L24 98 C18 98 16 91 22 86 Z"
          fill={show ? light : '#132033'}
        />
        <Path
          d="M30 92 L182 92"
          stroke={`url(#trim${uid})`}
          strokeWidth={2}
          strokeLinecap="round"
          opacity={show ? 0.9 : 0.4}
        />
        {/* Upper */}
        <Path
          d="M28 87 C26 70 38 58 56 56 L84 52 C96 50 104 40 110 30 C114 23 122 21 129 25 L141 33 C151 40 161 51 173 59 C183 66 187 76 185 87 Z"
          fill={`url(#upper${uid})`}
        />
        {/* Heel counter */}
        <Path
          d="M28 87 C26 74 31 63 42 59 L46 74 C40 77 36 82 36 87 Z"
          fill={show ? dark : '#1A1222'}
          opacity={0.85}
        />
        {/* Toe cap */}
        <Path
          d="M152 66 C164 70 176 76 184 84 L185 87 L150 87 C152 80 152 72 152 66 Z"
          fill={show ? light : '#132033'}
          opacity={0.9}
        />
        {/* Stripe */}
        <Path
          d={`M58 ${80 - stripeLift} C90 ${77 - stripeLift} 128 ${66 - stripeLift} 168 58 C150 70 112 82 64 86 Z`}
          fill={`url(#trim${uid})`}
          opacity={show ? 1 : 0.35}
        />
        {/* Laces */}
        {show
          ? [0, 1, 2, 3].map((i) => (
              <Line
                key={i}
                x1={104 - i * 6}
                y1={36 + i * 6}
                x2={120 - i * 6}
                y2={46 + i * 6}
                stroke={light}
                strokeWidth={2.4}
                strokeLinecap="round"
              />
            ))
          : null}
        {/* Collar */}
        <Path
          d="M108 32 C116 26 126 26 134 32"
          stroke={show ? light : '#1B2A3E'}
          strokeWidth={3}
          fill="none"
          strokeLinecap="round"
        />
      </G>
      {show ? null : (
        <SvgText
          x="100"
          y="78"
          fontSize="34"
          fontWeight="700"
          fill="#EEF3F9"
          textAnchor="middle"
          opacity={0.9}
        >
          ?
        </SvgText>
      )}
    </Svg>
  );
}
