import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useId, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, Extrapolation, interpolate, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient as SvgLinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

import { accent, materials, metric, tones, type Tone } from '@fitcraft/ui-tokens';

import { Canvas } from '@/components/frost/Canvas';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

/**
 * Metric tones, from the design tokens: each metric maps onto one of the soft
 * meaning tones (blue action, apricot movement, sage rewards and food,
 * lavender calm and AI, sky people); `neutral` is white.
 */
export const METRIC = metric;
export type MetricTone = keyof typeof METRIC;

/** The one accent: progress, rings, chart marks and active icons. Text and numbers stay white or grey. */
export const ACCENT = accent;

/** The colour system: action (blue), move (apricot), calm (lavender), reward (sage), social (sky). */
export const TONE = tones;
export type { Tone };

const BLUR = Platform.OS === 'ios' || Platform.OS === 'web';

/** Raised: a soft light from the top left and a deep shadow to the bottom right. */
const RAISED = materials.raised.shadow;
/** Pressed in: the same light, turned inward. */
const PRESSED = materials.raised.pressed;
/** A well cut into the surface, for tracks and segmented switches. */
export const WELL = materials.well.shadow;

interface MatteProps {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  pressed?: boolean;
  /** Real blur behind the glass (header buttons over content). Off for cards in long lists. */
  blur?: boolean;
}

/**
 * Matte glass: frosted, low gloss and soft neumorphic depth. Buttons and
 * the chosen segment share it; it is always neutral, only the depth changes.
 */
export function MatteGlass({ children, style, radius = 24, pressed = false, blur = false }: MatteProps) {
  return (
    <View
      style={[
        {
          borderRadius: radius,
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.075)',
          backgroundColor: blur && BLUR ? 'rgba(16,24,36,0.42)' : '#0F1622',
          boxShadow: pressed ? PRESSED : RAISED,
        },
        style,
      ]}
    >
      {blur && BLUR ? <BlurView intensity={28} tint="dark" style={[StyleSheet.absoluteFill, { borderRadius: radius }]} /> : null}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.045)' }]} />
        <LinearGradient colors={pressed ? ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.02)'] : ['rgba(255,255,255,0.06)', 'rgba(255,255,255,0)']} locations={[0, 0.7]} style={StyleSheet.absoluteFill} />
      </View>
      {children}
    </View>
  );
}

/** How much surface a card gets: the one hero of a screen, a normal card, or a card repeated down a long list. */
export type CardLevel = 'hero' | 'card' | 'row';

const white = (a: number) => `rgba(255,255,255,${a})`;

/**
 * The surface of each level. `edge` is the hairline from the top left to the
 * bottom right (opacities of white); `top` and `deep` are the light at the top
 * of the fill and the shade at its foot; `spec` is the specular line under the
 * top edge; `aura` is the strength of a tone's corner light; `shadow` is the
 * ambient shadow below.
 */
const SURFACE = {
  hero: { edge: [0.34, 0.12, 0.03], top: 0.07, deep: 0.3, spec: 0.11, aura: 0.2, auraW: '96%', auraH: '100%', shadow: '0 26px 48px -14px rgba(0,0,0,0.58), 0 6px 14px -6px rgba(0,0,0,0.32)' },
  card: { edge: [0.25, 0.09, 0.025], top: 0.05, deep: 0.22, spec: 0.09, aura: 0.15, auraW: '84%', auraH: '92%', shadow: '0 16px 32px -12px rgba(0,0,0,0.46)' },
  row: { edge: [0.17, 0.07, 0.02], top: 0.04, deep: 0.14, spec: 0.07, aura: 0.1, auraW: '84%', auraH: '92%', shadow: '0 8px 16px -8px rgba(0,0,0,0.32)' },
} as const;

/** The fill where there is no live blur (Android, long lists): nearly solid, so the edge behind it stays a hairline. */
const FILL_SOLID = 'rgba(21,28,43,0.9)';
const FILL_LIVE = { hero: 'rgba(20,28,44,0.56)', card: 'rgba(20,28,44,0.5)' } as const;

/** While a card is held, its surface lifts a little toward the light. */
function PressSheen({ press }: { press: SharedValue<number> }) {
  const lit = useAnimatedStyle(() => ({ opacity: press.get() * 0.055 }));
  return <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#FFFFFF' }, lit]} />;
}

interface GlassCardProps {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  /** Live blur behind the glass on iOS and the web. Off for cards in long lists. */
  blur?: boolean;
  /** A hero card's colour: a soft light in the top left corner, in the tone's meaning colour. */
  tone?: Tone;
  /** `hero`: the full surface, once a screen. `card`: the default. `row`: the fewest layers, for cards repeated in a long list. */
  level?: CardLevel;
  /** 0 at rest, 1 while held (see `PressCard`): the surface brightens a touch. */
  press?: SharedValue<number>;
}

/**
 * Glass card: the one card surface of the app. Four things make it read as
 * glass with depth rather than a flat panel: a hairline edge that is bright at
 * the top left and fades to almost nothing at the bottom right, a fill that is
 * lighter at the top and deeper at the foot, a crisp specular line under the
 * top edge, and a soft ambient shadow below. A `tone` adds a quiet corner
 * light, never a glow.
 *
 * It is drawn for Android first, where there is no live blur: the edge is a
 * gradient ring behind an inset, nearly solid fill (two plain layers). iOS and
 * the web keep live blur as a bonus and draw the same edge as one SVG stroke.
 */
export function GlassCard({ children, style, radius = 28, blur = true, tone, level = 'card', press }: GlassCardProps) {
  // Gradient ids are document-wide on the web, so each card needs its own.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const live = BLUR && blur && level !== 'row';
  const c = tone ? tones[tone] : null;
  const s = SURFACE[level];
  const specular = `inset 0 1px 0 ${white(s.spec)}, inset 0 -1px 0 rgba(0,0,0,0.2)`;

  const depth = <LinearGradient colors={[white(s.top), white(0), `rgba(3,6,12,${s.deep})`]} locations={[0, 0.42, 1]} style={StyleSheet.absoluteFill} />;
  const auraStops = c ? (
    <RadialGradient id={`${uid}a`} cx="0" cy="0" r="1">
      <Stop offset="0" stopColor={c.ink} stopOpacity={s.aura} />
      <Stop offset="0.42" stopColor={c.ink} stopOpacity={s.aura * 0.36} />
      <Stop offset="1" stopColor={c.ink} stopOpacity={0} />
    </RadialGradient>
  ) : null;

  if (live) {
    return (
      <View style={[{ borderRadius: radius, backgroundColor: FILL_LIVE[level === 'hero' ? 'hero' : 'card'], boxShadow: s.shadow }, style]}>
        <BlurView intensity={40} tint="dark" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden', boxShadow: specular }]}>
          {depth}
          {/* One SVG for the corner light and the edge. The 2px stroke sits on the boundary, so the clip leaves a 1px hairline. */}
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              {auraStops}
              <SvgLinearGradient id={`${uid}e`} x1="0.15" y1="0" x2="0.85" y2="1">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={s.edge[0]} />
                <Stop offset="0.45" stopColor="#FFFFFF" stopOpacity={s.edge[1]} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={s.edge[2]} />
              </SvgLinearGradient>
            </Defs>
            {c ? <Rect x="0" y="0" width={s.auraW} height={s.auraH} fill={`url(#${uid}a)`} /> : null}
            <Rect x="0" y="0" width="100%" height="100%" rx={radius} ry={radius} fill="none" stroke={`url(#${uid}e)`} strokeWidth={2} />
          </Svg>
          {press ? <PressSheen press={press} /> : null}
        </View>
        {children}
      </View>
    );
  }

  return (
    <View style={[{ borderRadius: radius, boxShadow: s.shadow }, style]}>
      {/* The edge: a gradient the size of the card, of which the inset fill leaves a 1px ring. */}
      <LinearGradient pointerEvents="none" colors={[white(s.edge[0]), white(s.edge[1]), white(s.edge[2])]} locations={[0, 0.45, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} />
      <View pointerEvents="none" style={{ position: 'absolute', top: 1, left: 1, right: 1, bottom: 1, borderRadius: Math.max(0, radius - 1), overflow: 'hidden', backgroundColor: FILL_SOLID, boxShadow: specular }}>
        {level !== 'row' ? depth : c ? <LinearGradient colors={[c.wash, 'rgba(0,0,0,0)']} start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 1 }} style={StyleSheet.absoluteFill} /> : null}
        {c && level !== 'row' ? (
          <Svg style={{ position: 'absolute', left: 0, top: 0, width: s.auraW, height: s.auraH }}>
            <Defs>{auraStops}</Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${uid}a)`} />
          </Svg>
        ) : null}
        {press ? <PressSheen press={press} /> : null}
      </View>
      {children}
    </View>
  );
}

/**
 * The page behind the glass. The older night sky (coloured pools of light)
 * is retired: this draws the same matte canvas as every other page, so cards
 * never pick up a hue from behind them.
 */
export function GlassBackdrop({ live = false }: { live?: boolean }) {
  return <Canvas scene="base" live={live} />;
}

interface NeuButtonProps {
  label?: string;
  icon?: IconName;
  onPress: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  disabled?: boolean;
  /** Round icon-only button of this size. */
  round?: number;
  height?: number;
  /** Puts the icon in its own small well, for the main action of a screen (the icon takes the accent). */
  wellIcon?: boolean;
  /** Icon after the label (a dropdown arrow). */
  iconAfter?: boolean;
  blur?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

/** Pressing in: 120 ms, easing out. Reduce Motion makes it (and the spring back) instant. */
const PRESS_IN = { duration: 120, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System };

/**
 * The Frost button: neutral matte glass that rises off the page and presses
 * in when touched. Only the main action of a screen (`wellIcon`) shows the
 * accent, in its icon.
 *
 * The press is animated on the UI thread: the raised surface and the pressed
 * surface are both drawn (the same MatteGlass as before, at rest and pressed),
 * and a touch crossfades from one to the other in 120 ms and springs back on
 * release. At rest and fully pressed exactly one of them shows, so both looks
 * are unchanged; only the change between them moves. The tap itself is never
 * delayed.
 */
export function NeuButton({ label, icon, onPress, accessibilityLabel, accessibilityHint, disabled, round, height = 50, wellIcon, iconAfter, blur, style, children }: NeuButtonProps) {
  const t = useTheme();
  const press = useSharedValue(0);
  const radius = round ? round / 2 : height / 2;
  const size = round ? { width: round, height: round } : { height };
  // The solid surface (Android, and any button without blur) is opaque, so the pressed one fades in over the raised one
  // before the raised one (and its drop shadow) fades out: never see-through mid-press. Frosted glass is see-through anyway: a plain crossfade.
  const solid = !(blur && BLUR);
  const raised = useAnimatedStyle(() => {
    const p = press.get();
    return { opacity: solid ? interpolate(p, [0.5, 1], [1, 0], Extrapolation.CLAMP) : 1 - Math.min(1, Math.max(0, p)) };
  });
  const pressed = useAnimatedStyle(() => {
    const p = press.get();
    return { opacity: solid ? interpolate(p, [0, 0.5], [0, 1], Extrapolation.CLAMP) : Math.min(1, Math.max(0, p)) };
  });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress();
      }}
      onPressIn={() => press.set(withTiming(1, PRESS_IN))}
      onPressOut={() => press.set(withSpring(0, { ...t.springs.snappy, reduceMotion: ReduceMotion.System }))}
      style={[{ opacity: disabled ? 0.5 : 1 }, style]}
    >
      {/* The same box as the glass it replaces: a 1px (clear) border keeps the content exactly where it was. */}
      <View style={[{ borderRadius: radius, borderWidth: 1, borderColor: 'transparent' }, size, styles.btn, round ? null : { paddingHorizontal: wellIcon ? 6 : 18 }, wellIcon ? { justifyContent: 'flex-start' } : null, iconAfter ? { flexDirection: 'row-reverse' } : null]}>
        <Animated.View pointerEvents="none" style={[styles.shell, raised]}>
          <MatteGlass radius={radius} blur={blur} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.shell, pressed]}>
          <MatteGlass radius={radius} pressed blur={blur} style={StyleSheet.absoluteFill} />
        </Animated.View>
        {icon ? (
          wellIcon ? (
            <View style={[styles.well, { width: height - 12, height: height - 12, borderRadius: (height - 12) / 2 }]}>
              <Icon name={icon} size={18} color={ACCENT.ink} />
            </View>
          ) : (
            <Icon name={icon} size={round ? 19 : 17} color="#EEF3F9" />
          )
        ) : null}
        {label ? (
          <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: '#EEF3F9', marginLeft: wellIcon ? 4 : 0 }}>
            {label}
          </Text>
        ) : null}
        {children}
      </View>
    </Pressable>
  );
}

/** A segmented switch cut into the surface; the chosen option rises out of it, in the same neutral matte as every button. */
export function NeuSegment<T extends string>({
  options,
  value,
  onChange,
  height = 44,
  accessibilityLabel,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  height?: number;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={accessibilityLabel} style={[styles.segment, { height, borderRadius: height / 2 }]}>
      {options.map((o) => {
        const on = o.key === value;
        const label = (
          <Text
            numberOfLines={1}
            style={{
              fontSize: 13,
              lineHeight: 17,
              fontFamily: on ? t.font.family.semibold : t.font.family.regular,
              color: on ? '#F4F8FC' : '#9AA8BA',
            }}
          >
            {o.label}
          </Text>
        );
        return (
          <Pressable key={o.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(o.key)} style={{ flex: 1 }}>
            {on ? (
              <MatteGlass radius={(height - 8) / 2} style={[styles.segCell, { height: height - 8 }]}>
                {label}
              </MatteGlass>
            ) : (
              <View style={[styles.segCell, { height: height - 8 }]}>{label}</View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  /** A NeuButton's surface: its whole border box (the content box sits 1px inside the clear border). */
  shell: { position: 'absolute', top: -1, left: -1, right: -1, bottom: -1 },
  well: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(5,9,15,0.55)', boxShadow: WELL },
  segment: { flexDirection: 'row', padding: 4, gap: 4, backgroundColor: '#0B111B', borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)', boxShadow: WELL },
  segCell: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
});
