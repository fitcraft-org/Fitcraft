import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { TONE } from '@/components/frost/Matte';
import { Avatar, Text } from '@/components/ui';
import { useTheme } from '@/theme';

const SIZE = 236;
const C = SIZE / 2;
const R = 104;
const RING = 120;
const RING_R = 57.5;
const RING_C = 2 * Math.PI * RING_R;

/** Movement is apricot everywhere: every lit day, the goal arc and the live marks share it. */
const INK = TONE.move.ink;

interface OrbitProps {
  /** 84 days, oldest first, today last. Shorter arrays are padded as inactive. */
  days: readonly boolean[];
  photoUrl: string | null;
  name: string;
  /** Today's share of the daily goal, 0–1; null hides the goal arc. */
  goal: number | null;
  /** "Live · Yoga · 18 min" while they're recording; null otherwise. */
  live?: string | null;
  /** The owner keeps their Orbit private from you. */
  hidden?: boolean;
}

/**
 * The Orbit: the last 12 weeks as 84 dots around the photo, lit on active days,
 * with today glowing at the top. Week marks sit just outside the ring.
 */
export const Orbit = memo(function Orbit({ days, photoUrl, name, goal, live, hidden }: OrbitProps) {
  const t = useTheme();
  const padded = useMemo(() => {
    const list = days.slice(-84);
    return [...Array<boolean>(84 - list.length).fill(false), ...list];
  }, [days]);

  const dots = useMemo(
    () =>
      padded.map((on, i) => {
        const a = ((i + 1) / 84) * Math.PI * 2;
        return { x: C + R * Math.sin(a), y: C - R * Math.cos(a), on, today: i === 83 };
      }),
    [padded],
  );
  const ticks = useMemo(
    () =>
      Array.from({ length: 11 }, (_, k) => {
        const a = (((k + 1) * 7) / 84) * Math.PI * 2;
        return { x: C + 117 * Math.sin(a), y: C - 117 * Math.cos(a), deg: (k + 1) * 30 };
      }),
    [],
  );
  const active = padded.filter(Boolean).length;
  const done = goal == null ? null : Math.max(0, Math.min(1, goal));
  const label = hidden ? `${name}'s Orbit is private.` : `Last 12 weeks: active on ${active} of 84 days.${done != null ? ` Today's goal ${Math.round(done * 100)} percent done.` : ''}${live ? ` ${live}.` : ''}`;

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: SIZE, height: SIZE }}>
      <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
        <Circle cx={C} cy={C} r={R} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={12} />
        <Circle cx={C} cy={C} r={84} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
      </Svg>

      {ticks.map((k) => (
        <View key={k.deg} pointerEvents="none" style={[styles.tick, { left: k.x - 0.75, top: k.y - 3, transform: [{ rotate: `${k.deg}deg` }] }]} />
      ))}

      <Animated.View entering={FadeIn.duration(700)} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={SIZE} height={SIZE}>
          {dots.map((d, i) =>
            d.today ? (
              <Circle key={i} cx={d.x} cy={d.y} r={9.5} fill={INK} fillOpacity={0.24} />
            ) : d.on ? (
              <Circle key={i} cx={d.x} cy={d.y} r={4.6} fill={INK} fillOpacity={0.16} />
            ) : null,
          )}
          {dots.map((d, i) => (
            <Circle key={`d${i}`} cx={d.x} cy={d.y} r={d.today ? 4.6 : d.on ? 2.3 : 1.5} fill={d.today || d.on ? INK : 'rgba(255,255,255,0.13)'} />
          ))}
          <Circle cx={dots[83]!.x} cy={dots[83]!.y} r={1.7} fill="#FFFFFF" />
        </Svg>
      </Animated.View>

      <Text style={[styles.today, { fontFamily: t.font.family.label }]}>{hidden ? 'Private' : 'Today'}</Text>

      {live ? <View pointerEvents="none" style={styles.liveHalo} /> : null}

      <View style={styles.ringWrap}>
        <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
          <Circle cx={RING / 2} cy={RING / 2} r={RING_R} stroke="rgba(255,255,255,0.08)" strokeWidth={5} fill="none" />
          {done ? (
            <Circle
              cx={RING / 2}
              cy={RING / 2}
              r={RING_R}
              stroke={INK}
              strokeWidth={5}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={`${RING_C * done} ${RING_C}`}
              transform={`rotate(120 ${RING / 2} ${RING / 2})`}
            />
          ) : null}
        </Svg>
        <View style={styles.photo}>
          <Avatar name={name} url={photoUrl} size={102} />
        </View>
      </View>

      {live ? (
        <View style={styles.liveChip}>
          <View style={styles.liveDot} />
          <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: '#EEF3F9' }} numberOfLines={1}>
            {live}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  tick: { position: 'absolute', width: 1.5, height: 6, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.2)' },
  today: { position: 'absolute', left: 0, right: 0, top: 24, textAlign: 'center', fontSize: 13, lineHeight: 17, color: '#A3AEBD' },
  liveHalo: {
    position: 'absolute',
    left: C - 74,
    top: C - 74,
    width: 148,
    height: 148,
    borderRadius: 74,
    borderWidth: 1,
    borderColor: 'rgba(255,185,149,0.5)',
  },
  ringWrap: { position: 'absolute', left: C - RING / 2, top: C - RING / 2, width: RING, height: RING, alignItems: 'center', justifyContent: 'center', borderRadius: RING / 2 },
  photo: { width: 110, height: 110, borderRadius: 55, borderWidth: 4, borderColor: '#141519', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  liveChip: {
    position: 'absolute',
    top: 164,
    alignSelf: 'center',
    height: 28,
    paddingLeft: 9,
    paddingRight: 11,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(20,21,25,0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    boxShadow: '0 6px 16px rgba(0,0,0,0.45)',
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: TONE.move.ink },
});
