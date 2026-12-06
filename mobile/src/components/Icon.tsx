import { memo, useMemo } from 'react';
import { Platform, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { BoatIcon } from 'phosphor-react-native/src/icons/Boat';
import { BoxingGloveIcon } from 'phosphor-react-native/src/icons/BoxingGlove';
import { BroadcastIcon } from 'phosphor-react-native/src/icons/Broadcast';
import { FlowerLotusIcon } from 'phosphor-react-native/src/icons/FlowerLotus';
import { HandFistIcon } from 'phosphor-react-native/src/icons/HandFist';
import { HockeyIcon } from 'phosphor-react-native/src/icons/Hockey';
import { PersonSimpleTaiChiIcon } from 'phosphor-react-native/src/icons/PersonSimpleTaiChi';
import { PersonSimpleThrowIcon } from 'phosphor-react-native/src/icons/PersonSimpleThrow';
import { PingPongIcon } from 'phosphor-react-native/src/icons/PingPong';
import { SneakerMoveIcon } from 'phosphor-react-native/src/icons/SneakerMove';
import { StairsIcon } from 'phosphor-react-native/src/icons/Stairs';
import { WavesIcon } from 'phosphor-react-native/src/icons/Waves';
import { WheelchairMotionIcon } from 'phosphor-react-native/src/icons/WheelchairMotion';
import { WindIcon } from 'phosphor-react-native/src/icons/Wind';

import { useTheme } from '@/theme';

import { SOLAR, type SolarGlyph, type SolarName } from './icons/solar.generated';

/**
 * Sport glyphs the Solar set doesn't draw. They stay on Phosphor (MIT) until
 * we draw matching Solar-style versions.
 */
const FALLBACK = {
  lotus: FlowerLotusIcon,
  live: BroadcastIcon,
  taichi: PersonSimpleTaiChiIcon,
  bowl: PersonSimpleThrowIcon,
  pingpong: PingPongIcon,
  boxing: BoxingGloveIcon,
  sneaker: SneakerMoveIcon,
  wind: WindIcon,
  waves: WavesIcon,
  wheelchair: WheelchairMotionIcon,
  boat: BoatIcon,
  stairs: StairsIcon,
  hockey: HockeyIcon,
  fist: HandFistIcon,
} as const;

type FallbackName = keyof typeof FALLBACK;

/** FitCraft's own icon names, so screens never import an icon set directly. */
export type IconName = SolarName | FallbackName;

export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  /** Filled two-tone glyph: the active tab, a given like, the current page. */
  filled?: boolean;
  /** Kept from the older line-icon API; Solar draws one stroke weight. */
  strokeWidth?: number;
}

const GLYPHS: Record<string, SolarGlyph> = SOLAR;
const WEB = Platform.OS === 'web';

/**
 * Solar icons (480 Design, CC BY 4.0): outline at rest, filled two-tone when
 * active. Decorative by default: the touchable that contains an icon carries
 * the accessibility label.
 */
export const Icon = memo(function Icon({ name, size = 22, color, filled }: IconProps) {
  const t = useTheme();
  const tint = color ?? t.colors.text;
  const glyph = GLYPHS[name];
  const body = glyph ? (filled ? glyph.fill : glyph.line) : null;
  const xml = useMemo(() => (body ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>` : null), [body]);

  const Fallback = FALLBACK[name as FallbackName] as (typeof FALLBACK)[FallbackName] | undefined;
  // A name this build doesn't know (say, a new item kind from a newer server) leaves an empty space, never a crash.
  if (!xml && !Fallback) return <View style={{ width: size, height: size }} />;
  const svg = xml ? <SvgXml xml={xml} width={size} height={size} color={tint} /> : Fallback ? <Fallback size={size} color={tint} weight={filled ? 'fill' : 'regular'} /> : null;
  // On the web a bare <svg> is not positioned, so the browser paints it under a
  // glass surface's absolutely placed blur and gradient layers. A View is.
  return WEB ? <View style={{ width: size, height: size }}>{svg}</View> : svg;
});
