import { SPORT_INFO, SPORTS, type Sport, type SportCategory } from '@fitcraft/shared';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { memo, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';

import { MatteGlass, TONE, WELL, type Tone } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/ui';
import { sportLabel } from '@/lib/format';
import { PHOTOS, type PhotoName } from '@/lib/photos';
import { SPORT_ICON } from '@/lib/sports';
import { useTheme } from '@/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const PHOTO_FOR: Partial<Record<Sport, PhotoName>> = {
  run: 'run',
  trail_run: 'trail',
  treadmill: 'track',
  walk: 'walk',
  hike: 'trail',
  ride: 'cycling',
  indoor_ride: 'cycling',
  gym: 'strength',
  strength: 'strength',
  calisthenics: 'pushup',
  hiit: 'squat',
  circuit: 'squat',
  yoga: 'yoga',
  pilates: 'stretch',
  stretching: 'stretch',
  meditation: 'breath',
  breathwork: 'breath',
  aerobics: 'groupClass',
  dance: 'groupClass',
};

/** A photo that suits a sport, for the dial and session rows. */
export function sportPhoto(sport: Sport) {
  return PHOTOS[PHOTO_FOR[sport] ?? 'hero'];
}

/** True when the sport has a photo of its own (the rest fall back to a generic one). */
export function hasSportPhoto(sport: Sport) {
  return PHOTO_FOR[sport] != null;
}

/** The tone of a sport's category: calm for mind and body, movement (apricot) for everything else. */
const CATEGORY_TONE: Partial<Record<SportCategory, Tone>> = { mind_body: 'calm' };
export function sportTone(sport: Sport): Tone {
  return CATEGORY_TONE[SPORT_INFO[sport].category] ?? 'move';
}

/** Today's goal for a session: distance sports in km, the rest in minutes. */
export interface SessionGoal {
  value: number;
  unit: 'km' | 'min';
}

const DISTANCE: Partial<Record<Sport, number>> = {
  run: 5,
  trail_run: 5,
  treadmill: 5,
  walk: 3,
  hike: 8,
  ride: 20,
  indoor_ride: 20,
};

export function sessionGoal(sport: Sport): SessionGoal {
  if (sport === 'walk') return { value: 30, unit: 'min' };
  const km = DISTANCE[sport];
  if (km) return { value: km, unit: 'km' };
  return {
    value:
      sport === 'yoga' || sport === 'meditation' || sport === 'breathwork' || sport === 'stretching'
        ? 20
        : 30,
    unit: 'min',
  };
}

export function formatGoal(g: SessionGoal) {
  return g.unit === 'km' ? g.value.toFixed(1) : String(g.value);
}

export const ALL_SPORTS_COUNT = SPORTS.length;

// ---------------------------------------------------------------- geometry

/** Design units: the wheel is drawn on a 300-point square and scaled to fit. */
const D = 300;
const MID = D / 2;
/** The raised ring that carries the chips. */
const R_OUT = 148;
/** The centre line of the chips. */
const R_CHIP = 121;
const CHIP = 40;
/** The pressed well of the selected slot, at 12 o'clock. */
const WELL_D = 52;
/** The groove between the ring and the hub; touches inside it scroll the page. */
const R_GROOVE = 96;
/** Today's progress, round the hub. */
const R_ARC = 87;
const HUB_R = 77;
const ARC_C = 2 * Math.PI * R_ARC;
/** Twelve slots round the ring; about eleven chips show at a time and the slot at 6 o'clock is the seam. */
const STEP = (2 * Math.PI) / 12;
const VISIBLE = 5;
/** A flick's speed is capped (sports per second), and it coasts about this long before it snaps. */
const MAX_SPEED = 24;
const COAST = 0.4;

const INK = { title: '#EEF3F9', muted: '#A9B6C6', meta: '#8B97A8' } as const;

/** i mod n, always 0..n-1. */
function wrap(i: number, n: number) {
  'worklet';
  return ((i % n) + n) % n;
}

/** How far item i sits from the selected slot, in sports: negative to the left, positive to the right. */
function offsetOf(i: number, pos: number, n: number) {
  'worklet';
  const d = wrap(i - pos, n);
  return d > n / 2 ? d - n : d;
}

/** The thin apricot arc over the selected slot, on the ring's outer edge. */
function slotArc() {
  const r = R_OUT - 2.5;
  const a = (13 * Math.PI) / 180;
  const x1 = MID - r * Math.sin(a);
  const x2 = MID + r * Math.sin(a);
  const y = MID - r * Math.cos(a);
  return `M ${x1.toFixed(2)} ${y.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y.toFixed(2)}`;
}
const SLOT_ARC = slotArc();

// ---------------------------------------------------------------- one chip

/**
 * One sport on the ring. Every sport has a chip; each places itself from the
 * wheel's position on the UI thread, so spinning never re-renders React. Near
 * the selected slot it grows a little and sinks into the well; toward 6
 * o'clock it fades out, which is where sports come and go.
 */
const WheelChip = memo(function WheelChip({
  i,
  sport,
  n,
  k,
  pos,
}: {
  i: number;
  sport: Sport;
  n: number;
  k: number;
  pos: SharedValue<number>;
}) {
  const rr = R_CHIP * k;
  const size = CHIP * k;
  const place = useAnimatedStyle(() => {
    const d = offsetOf(i, pos.get(), n);
    const a = Math.abs(d);
    if (a > VISIBLE + 0.7)
      return { opacity: 0, transform: [{ translateX: 0 }, { translateY: rr }, { scale: 0.9 }] };
    const th = d * STEP;
    const top = a < 1 ? 1 - a : 0;
    return {
      opacity: a <= 3 ? 1 : Math.max(0, 1 - (a - 3) / (VISIBLE + 0.7 - 3)),
      transform: [
        { translateX: rr * Math.sin(th) },
        { translateY: -rr * Math.cos(th) },
        { scale: 1 + 0.14 * top },
      ],
    };
  });
  // At the top the raised face fades, so the chip reads as pressed into the well.
  const face = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.abs(offsetOf(i, pos.get(), n))),
  }));
  const glyph = useAnimatedStyle(() => {
    const a = Math.abs(offsetOf(i, pos.get(), n));
    return { opacity: a < 1 ? 1 - 0.38 * a : 0.62 };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.chipSlot,
        { left: MID * k - size / 2, top: MID * k - size / 2, width: size, height: size },
        place,
      ]}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, styles.chipFace, { borderRadius: size / 2 }, face]}
      />
      <Animated.View style={glyph}>
        <Icon name={SPORT_ICON[sport]} size={Math.round(18 * k)} color={INK.title} />
      </Animated.View>
    </Animated.View>
  );
});

// ---------------------------------------------------------------- the hub

/** The selected sport: its photo, or its icon on a soft disc in its category's tone. */
function Hub({ sport, k }: { sport: Sport; k: number }) {
  // Gradient ids are document-wide on the web.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const d = HUB_R * 2 * k;
  const tone = TONE[sportTone(sport)];
  return (
    <View
      pointerEvents="none"
      style={[
        styles.hub,
        { left: (MID - HUB_R) * k, top: (MID - HUB_R) * k, width: d, height: d, borderRadius: d / 2 },
      ]}
    >
      <View style={[StyleSheet.absoluteFill, { borderRadius: d / 2, overflow: 'hidden', backgroundColor: '#101826' }]}>
        {hasSportPhoto(sport) ? (
          <Image
            source={sportPhoto(sport)}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={{ duration: 180, effect: 'cross-dissolve' }}
          />
        ) : (
          <>
            {/* No photo: a soft light of the sport's tone from above, a thin ring and its icon. */}
            <Svg width={d} height={d} style={StyleSheet.absoluteFill}>
              <Defs>
                <RadialGradient id={`${uid}h`} cx="50%" cy="28%" r="72%">
                  <Stop offset="0" stopColor={tone.ink} stopOpacity={0.2} />
                  <Stop offset="1" stopColor={tone.ink} stopOpacity={0.03} />
                </RadialGradient>
              </Defs>
              <Circle cx={d / 2} cy={d / 2} r={d / 2} fill={`url(#${uid}h)`} />
              <Circle cx={d / 2} cy={d / 2} r={d / 2 - 11 * k} fill="none" stroke={tone.ink} strokeOpacity={0.22} strokeWidth={1} />
            </Svg>
            <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
              <Icon name={SPORT_ICON[sport]} size={Math.round(48 * k)} color={tone.ink} />
            </View>
          </>
        )}
      </View>
      {/* A hairline edge with a little light at the top. */}
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: d / 2,
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.14)',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18)',
          },
        ]}
      />
    </View>
  );
}

// ---------------------------------------------------------------- the wheel

/**
 * The sport wheel. Every sport sits round a raised ring as an icon chip;
 * drag round the ring to spin it, flick it to let it coast, and it snaps the
 * nearest sport into the well at 12 o'clock (a light tick as each one
 * passes). Tap a chip to bring it to the top. The hub shows the sport and,
 * round it, how much of today's goal for it you've done. Hold the wheel for
 * the searchable list of every sport.
 *
 * Spinning runs on the UI thread: the name under the wheel follows at most a
 * few times a second, and `onChange` is called once, when the wheel settles.
 * Touches in the groove round the hub, and drags toward the centre, scroll
 * the page instead. With Reduce Motion it follows your finger but snaps
 * straight to a sport, with no coasting.
 */
export function SessionDial({
  size,
  sports,
  value,
  onChange,
  onOpenAll,
  progressOf,
}: {
  size: number;
  /** Every sport, in wheel order (see `wheelSports`). */
  sports: Sport[];
  value: Sport;
  onChange: (s: Sport) => void;
  onOpenAll: () => void;
  /** Today's done amount for a sport, in its goal's unit (km or minutes). */
  progressOf: (s: Sport) => number;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const k = size / D;
  const n = Math.max(1, sports.length);
  const index = Math.max(0, sports.indexOf(value));

  const pos = useSharedValue(index);

  // While the wheel turns, the sport passing the top is shown in place of `value`.
  const [live, setLive] = useState<{ base: Sport; s: Sport } | null>(null);
  const shown = live && live.base === value ? live.s : value;

  /** A sport passed the top: a light tick. */
  const tick = useCallback(() => {
    void Haptics.selectionAsync().catch(() => undefined);
  }, []);

  /** The name, hub and goal follow the sport at the top (a few times a second at most). */
  const preview = useCallback(
    (i: number) => {
      const s = sports[i];
      if (s) setLive({ base: value, s });
    },
    [sports, value],
  );

  /** The wheel settled on sport i: the one commit. */
  const commit = useCallback(
    (i: number) => {
      const s = sports[i];
      if (!s) return;
      setLive(null);
      if (s !== value) onChange(s);
    },
    [sports, value, onChange],
  );

  const openAll = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    onOpenAll();
  }, [onOpenAll]);

  // Keep the wheel on `value` when it changes from outside (a new order of recent sports, a sport from the list).
  useEffect(() => {
    const i = sports.indexOf(value);
    if (i < 0) return;
    if (wrap(Math.round(pos.get()), sports.length) !== i) {
      cancelAnimation(pos);
      pos.set(i);
    }
  }, [sports, value, pos]);

  // Once per sport passing the top: a tick (at most every 40 ms on a fast flick) and the
  // name (at most every 90 ms, then once more where the wheel is when the burst ends).
  const tickAt = useSharedValue(0);
  const shownAt = useSharedValue(0);
  const shownIdx = useSharedValue(index);
  const trail = useSharedValue(0);
  useAnimatedReaction(
    () => wrap(Math.round(pos.get()), n),
    (cur, prev) => {
      if (prev === null || cur === prev) return;
      const now = Date.now();
      if (now - tickAt.get() >= 40) {
        tickAt.set(now);
        runOnJS(tick)();
      }
      if (now - shownAt.get() >= 90) {
        shownAt.set(now);
        shownIdx.set(cur);
        runOnJS(preview)(cur);
        return;
      }
      // Too soon: a timer on the UI thread shows wherever the wheel is once the 90 ms pass.
      trail.set(
        withDelay(
          90,
          withTiming(trail.get() + 1, { duration: 0 }, (done) => {
            if (!done) return;
            const at = wrap(Math.round(pos.get()), n);
            if (at === shownIdx.get()) return;
            shownAt.set(Date.now());
            shownIdx.set(at);
            runOnJS(preview)(at);
          }),
        ),
      );
    },
    [n, tick, preview],
  );

  // Where the finger started and was last seen, and whether this touch is spinning the wheel.
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const lastX = useSharedValue(0);
  const lastY = useSharedValue(0);
  const spinning = useSharedValue(0);
  /** 1 while a settle animation is running; `gen` tells a stale animation's end from the current one. */
  const moving = useSharedValue(0);
  const gen = useSharedValue(0);

  const composed = useMemo(() => {
    // In points: the centre, the ring's inner and outer edge (a little generous outside), and the
    // smallest radius used for angles, so a drag across the middle doesn't whip the wheel round.
    const c = MID * k;
    const inner = R_GROOVE * k;
    const outer = (R_OUT + 14) * k;
    const minR2 = (60 * k) ** 2;

    const settleTo = (target: number, duration: number) => {
      'worklet';
      const g = gen.get() + 1;
      gen.set(g);
      if (duration <= 0) {
        const i = wrap(target, n);
        moving.set(0);
        shownIdx.set(i);
        pos.set(i);
        runOnJS(commit)(i);
        return;
      }
      moving.set(1);
      pos.set(
        withTiming(target, { duration, easing: Easing.out(Easing.cubic) }, (done) => {
          if (!done || gen.get() !== g) return;
          const i = wrap(target, n);
          moving.set(0);
          shownIdx.set(i);
          // Same place on the wheel, smaller number.
          pos.set(i);
          runOnJS(commit)(i);
        }),
      );
    };

    /** A flick at v sports per second: coast, ease out and land exactly on a sport. */
    const fling = (v: number) => {
      'worklet';
      const from = pos.get();
      if (reduce || Math.abs(v) < 0.6) {
        const target = Math.round(from);
        settleTo(target, reduce ? 0 : Math.abs(target - from) < 0.001 ? 0 : 220);
        return;
      }
      const target = Math.round(from + v * COAST);
      const dist = target - from;
      // Ease-out cubic starts at 3 × distance / duration, so this keeps the finger's speed.
      const duration =
        Math.abs(dist) < 0.5
          ? 220
          : Math.min(1600, Math.max(260, ((3 * Math.abs(dist)) / Math.abs(v)) * 1000));
      settleTo(target, duration);
    };

    const pan = Gesture.Pan()
      .manualActivation(true)
      .onTouchesDown((e, m) => {
        const p = e.allTouches[0];
        if (!p) return;
        const r = Math.hypot(p.x - c, p.y - c);
        // The groove and hub scroll the page; only the ring spins.
        if (r < inner || r > outer) {
          m.fail();
          return;
        }
        startX.set(p.x);
        startY.set(p.y);
        lastX.set(p.x);
        lastY.set(p.y);
        spinning.set(0);
        // A finger on a coasting wheel stops it.
        if (moving.get()) {
          cancelAnimation(pos);
          moving.set(0);
        }
      })
      .onTouchesMove((e, m) => {
        if (spinning.get()) return;
        const p = e.allTouches[0];
        if (!p) return;
        const dx = p.x - startX.get();
        const dy = p.y - startY.get();
        if (Math.hypot(dx, dy) < 5) return;
        const rx = startX.get() - c;
        const ry = startY.get() - c;
        const r = Math.max(1, Math.hypot(rx, ry));
        const radial = Math.abs((dx * rx + dy * ry) / r);
        const along = Math.abs((dy * rx - dx * ry) / r);
        // Along the ring spins it; toward or away from the centre is a page scroll.
        if (along >= radial * 0.75) {
          spinning.set(1);
          m.activate();
        } else {
          m.fail();
        }
      })
      .onUpdate((e) => {
        const rx = lastX.get() - c;
        const ry = lastY.get() - c;
        const mx = e.x - lastX.get();
        const my = e.y - lastY.get();
        const r2 = Math.max(rx * rx + ry * ry, minR2);
        // The angle swept since the last event (clockwise is positive) turns the wheel the same way.
        pos.set(pos.get() - (rx * my - ry * mx) / r2 / STEP);
        lastX.set(e.x);
        lastY.set(e.y);
      })
      .onEnd((e, success) => {
        if (!spinning.get()) return;
        const rx = lastX.get() - c;
        const ry = lastY.get() - c;
        const r2 = Math.max(rx * rx + ry * ry, minR2);
        const w = (rx * e.velocityY - ry * e.velocityX) / r2;
        const v = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, -w / STEP));
        fling(success ? v : 0);
      })
      .onFinalize(() => {
        if (spinning.get()) {
          spinning.set(0);
          return;
        }
        // A touch that stopped the wheel and then scrolled the page: settle where it stopped.
        if (!moving.get() && Math.abs(pos.get() - Math.round(pos.get())) > 0.001) fling(0);
      });

    const tap = Gesture.Tap()
      .maxDuration(320)
      .maxDistance(10)
      .onEnd((e, success) => {
        if (!success) return;
        const rx = e.x - c;
        const ry = e.y - c;
        const r = Math.hypot(rx, ry);
        if (r < inner || r > outer) return;
        // 0 at 12 o'clock, clockwise positive.
        const d = Math.atan2(rx, -ry) / STEP;
        if (Math.abs(d) > VISIBLE + 0.5) return;
        const from = pos.get();
        const target = Math.round(from + d);
        const steps = Math.abs(target - from);
        if (steps < 0.001) return;
        settleTo(target, reduce ? 0 : Math.min(560, 200 + steps * 70));
      });

    const hold = Gesture.LongPress()
      .minDuration(420)
      .maxDistance(10)
      .onStart(() => {
        runOnJS(openAll)();
      });

    return Gesture.Race(pan, Gesture.Exclusive(hold, tap));
  }, [
    k,
    n,
    reduce,
    pos,
    gen,
    moving,
    shownIdx,
    startX,
    startY,
    lastX,
    lastY,
    spinning,
    commit,
    openAll,
  ]);

  /** One sport along, for screen readers: committed at once, the wheel follows. */
  const stepBy = (dir: 1 | -1) => {
    const i = wrap(index + dir, n);
    const target = Math.round(pos.get()) + dir;
    gen.set(gen.get() + 1);
    moving.set(0);
    pos.set(reduce ? i : withTiming(target, { duration: 240, easing: Easing.out(Easing.cubic) }));
    commit(i);
  };

  // Today's progress toward the shown sport's goal, round the hub.
  const goal = sessionGoal(shown);
  const done = Math.max(0, progressOf(shown));
  const f = Math.min(1, goal.value > 0 ? done / goal.value : 0);
  const frac = useSharedValue(f);
  useEffect(() => {
    frac.set(
      reduce ? f : withTiming(f, { duration: 600, easing: Easing.bezier(0.3, 1.1, 0.4, 1) }),
    );
  }, [f, frac, reduce]);
  const arc = useAnimatedProps(() => ({ strokeDashoffset: ARC_C * (1 - frac.get()) }));
  const knob = useAnimatedStyle(() => {
    const th = frac.get() * 2 * Math.PI;
    return {
      opacity: frac.get() > 0.005 ? 1 : 0,
      transform: [
        { translateX: (MID + R_ARC * Math.sin(th) - 5) * k },
        { translateY: (MID - R_ARC * Math.cos(th) - 5) * k },
      ],
    };
  });

  const label = sportLabel(shown);
  const unitWord = goal.unit === 'km' ? 'kilometres' : 'minutes';
  const doneText = goal.unit === 'km' ? done.toFixed(1) : String(Math.round(done));
  const reached = done >= goal.value;
  const status = reached
    ? 'Goal reached today'
    : done > 0
      ? `${doneText} of ${formatGoal(goal)} ${goal.unit} today`
      : `Today's goal ${formatGoal(goal)} ${goal.unit}`;
  const spoken = reached
    ? `${label}. Today's goal of ${formatGoal(goal)} ${unitWord} reached`
    : `${label}. Today's goal ${formatGoal(goal)} ${unitWord}, ${Math.round(f * 100)} percent done`;

  const wellD = WELL_D * k;
  return (
    <View style={{ alignItems: 'center', gap: 14 }}>
      <GestureDetector gesture={composed}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`Sport: ${label}. Swipe up or down to change.`}
          accessibilityValue={{ text: spoken }}
          accessibilityHint="Hold for every sport"
          accessibilityActions={[
            { name: 'increment' },
            { name: 'decrement' },
            { name: 'longpress', label: 'All sports' },
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'increment') stepBy(1);
            else if (e.nativeEvent.actionName === 'decrement') stepBy(-1);
            else if (e.nativeEvent.actionName === 'longpress') openAll();
          }}
          style={{ width: size, height: size }}
        >
          {/* The raised ring. */}
          <MatteGlass
            radius={R_OUT * k}
            style={{
              position: 'absolute',
              left: (MID - R_OUT) * k,
              top: (MID - R_OUT) * k,
              width: R_OUT * 2 * k,
              height: R_OUT * 2 * k,
            }}
          />
          {/* The selected slot: a soft well at 12 o'clock. */}
          <View
            style={[
              styles.well,
              {
                left: MID * k - wellD / 2,
                top: (MID - R_CHIP) * k - wellD / 2,
                width: wellD,
                height: wellD,
                borderRadius: wellD / 2,
              },
            ]}
          />
          {/* The groove round the hub. */}
          <View
            style={[
              styles.well,
              {
                left: (MID - R_GROOVE) * k,
                top: (MID - R_GROOVE) * k,
                width: R_GROOVE * 2 * k,
                height: R_GROOVE * 2 * k,
                borderRadius: R_GROOVE * k,
              },
            ]}
          />

          <Svg
            width={size}
            height={size}
            viewBox={`0 0 ${D} ${D}`}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <Circle
              cx={MID}
              cy={MID}
              r={R_ARC}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth={3}
            />
            <AnimatedCircle
              cx={MID}
              cy={MID}
              r={R_ARC}
              fill="none"
              stroke="#EEF3F9"
              strokeWidth={3}
              strokeLinecap="round"
              strokeDasharray={`${ARC_C} ${ARC_C}`}
              animatedProps={arc}
              transform={`rotate(-90 ${MID} ${MID})`}
            />
            <Path
              d={SLOT_ARC}
              fill="none"
              stroke={TONE.move.ink}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          </Svg>

          <Hub sport={shown} k={k} />

          {sports.map((s, i) => (
            <WheelChip key={s} i={i} sport={s} n={n} k={k} pos={pos} />
          ))}

          <Animated.View
            pointerEvents="none"
            style={[styles.knob, { width: 10 * k, height: 10 * k, borderRadius: 5 * k }, knob]}
          />
        </View>
      </GestureDetector>

      {/* The screen reader hears all of this in the wheel's value. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ alignItems: 'center', gap: 4 }}
      >
        <Text
          numberOfLines={1}
          style={{
            fontSize: 21,
            lineHeight: 27,
            letterSpacing: -0.2,
            fontFamily: t.font.family.semibold,
            color: INK.title,
          }}
        >
          {label}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {reached ? <Icon name="check" size={14} color={TONE.reward.ink} /> : null}
          <Text
            style={{
              fontSize: 14,
              lineHeight: 19,
              fontFamily: t.font.family.meta,
              color: INK.muted,
              fontVariant: ['tabular-nums'],
            }}
          >
            {status}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  well: { position: 'absolute', backgroundColor: '#0B111B', boxShadow: WELL },
  hub: {
    position: 'absolute',
    boxShadow: '0 10px 24px rgba(0,0,0,0.55), 0 2px 6px rgba(0,0,0,0.35)',
  },
  chipSlot: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  chipFace: {
    backgroundColor: '#152031',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.10), 0 4px 10px rgba(0,0,0,0.42)',
  },
  knob: {
    position: 'absolute',
    left: 0,
    top: 0,
    backgroundColor: '#F4F8FC',
    borderWidth: 1,
    borderColor: '#FFFFFF',
    boxShadow: '0 2px 6px rgba(0,0,0,0.5)',
  },
});
