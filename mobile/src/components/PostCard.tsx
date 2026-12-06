import type { Post, PostType, SneakerClass, SneakerRarity, Sport } from '@fitcraft/shared';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { memo, useEffect, useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, ScrollView, Share, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SvgXml } from 'react-native-svg';

import { useUnits } from '@/features/me/queries';
import { useDeletePost, useTakeChallenge, useToggleKudos } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { distanceUnit, distanceValue, formatDuration, formatPace, formatSpeed, sportLabel } from '@/lib/format';
import { SPORT_ICON } from '@/lib/sports';
import { useTheme } from '@/theme';

import { CardWell, StatBlock } from './frost/CardParts';
import { LightGlass } from './frost/Materials';
import { GlassCard, TONE } from './frost/Matte';
import { Icon } from './Icon';
import { ReportSheet } from './ReportSheet';
import { DurationChip, PlayMark, TILE } from './reels/Parts';
import { RouteMap } from './RouteMap';
import { SendSheet } from './share/Sheets';
import { ActionMenu, Avatar, PressableScale, Text, type MenuAction } from './ui';
import { SneakerArt } from './vault/SneakerArt';

const TYPE_LABEL: Partial<Record<PostType, string>> = {
  activity: 'Activity',
  progress: 'Progress',
  food: 'Food',
  expert: 'Expert',
  club: 'Club',
};

/** Blue: a given like (selected), as everywhere in the app. */
const VITAL = '#8DBBFF';
const META = 'rgba(214,226,240,0.7)';

/** The reaction glyphs from the approved Frost canvas, drawn exactly as designed. */
const GLYPH = {
  heart:
    '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M8.96173 18.9108C6.01943 16.5913 2 14 2 9.13704C2 4.2741 7.50016 0.825403 12 5.50057C16.4998 0.825403 22 4.2741 22 9.13704C22 14 17.9806 16.5913 15.0383 18.9108C14 19.7293 13 20.4999 12 20.4999C11 20.4999 10 19.7293 8.96173 18.9108Z"/>',
  heartOn:
    '<path fill="currentColor" d="M2 9.1371C2 14 6.01943 16.5914 8.96173 18.9109C10 19.7294 11 20.5 12 20.5C13 20.5 14 19.7294 15.0383 18.9109C17.9806 16.5914 22 14 22 9.1371C22 4.27416 16.4998 0.825464 12 5.50063C7.50016 0.825464 2 4.27416 2 9.1371Z"/>',
  cheer:
    '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"><path d="M5.70156 10.6933L4.01207 15.7618C3.09026 18.5272 2.62936 19.9099 3.35924 20.6398C4.08912 21.3697 5.47183 20.9088 8.23724 19.987L13.3057 18.2975C15.6038 17.5314 16.7528 17.1484 16.9667 16.2422C17.1807 15.3359 16.3242 14.4795 14.6114 12.7666L11.2324 9.38764C9.51953 7.67478 8.6631 6.81835 7.75684 7.03229C6.85059 7.24623 6.46758 8.39525 5.70156 10.6933Z"/><path d="M12.2351 18.3462C12.2351 18.3462 11.477 16.0651 11.477 14.5553C11.477 13.0456 12.2351 10.7644 12.2351 10.7644M8.06517 19.4834C8.06517 19.4834 7.42484 16.7316 7.307 14.9344C7.11229 11.9652 8.06517 7.35266 8.06517 7.35266"/><path d="M14.5093 10.0061L14.6533 9.28614C14.7986 8.55924 15.3224 7.96597 16.0256 7.73155C16.7289 7.49714 17.2526 6.90387 17.398 6.17697L17.542 5.45703"/><path d="M17.5688 12.2536L17.7817 12.3765C18.4388 12.7558 19.265 12.6722 19.8327 12.1688C20.3468 11.7129 21.0789 11.5973 21.7085 11.8725L22 12"/><path d="M10.5352 3C10.1977 3.55206 10.2823 4.26344 10.7399 4.72097L10.8377 4.81885C11.2309 5.21201 11.3759 5.78959 11.215 6.32182"/></g>',
  swords:
    '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M3.5 3.5h3l8 8M20.5 3.5h-3l-8 8"/><path d="M3.5 3.5v3l8 8M20.5 3.5v3l-8 8"/><path d="M8 15.5l-3.5 3.5M16 15.5l3.5 3.5M6.5 13.5l4 4M17.5 13.5l-4 4"/></g>',
  comment:
    '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"><path d="M22 12C22 17.5228 17.5228 22 12 22C10.4003 22 8.88837 21.6244 7.54753 20.9565C7.19121 20.7791 6.78393 20.72 6.39939 20.8229L4.17335 21.4185C3.20701 21.677 2.32295 20.793 2.58151 19.8267L3.17712 17.6006C3.28001 17.2161 3.22094 16.8088 3.04346 16.4525C2.37562 15.1116 2 13.5997 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12Z"/><path d="M8 10.5H16"/><path d="M8 14H13.5"/></g>',
  send: '<g fill="none"><path stroke="currentColor" stroke-width="1.5" d="m18.636 15.67l1.716-5.15c1.5-4.498 2.25-6.747 1.062-7.934s-3.436-.438-7.935 1.062L8.33 5.364C4.7 6.574 2.885 7.18 2.37 8.067a2.72 2.72 0 0 0 0 2.73c.515.888 2.33 1.493 5.96 2.704c.584.194.875.291 1.119.454c.236.158.439.361.597.597c.163.244.26.535.454 1.118c1.21 3.63 1.816 5.446 2.703 5.962a2.72 2.72 0 0 0 2.731 0c.887-.516 1.492-2.331 2.703-5.962Z"/><path fill="currentColor" d="M16.212 8.848a.75.75 0 0 0-1.055-1.066zm-5.55 5.488l5.55-5.488l-1.055-1.066l-5.55 5.488z"/></g>',
  more: '<path fill="currentColor" d="M7 12C7 13.1046 6.10457 14 5 14C3.89543 14 3 13.1046 3 12C3 10.8954 3.89543 10 5 10C6.10457 10 7 10.8954 7 12Z"/><path fill="currentColor" d="M14 12C14 13.1046 13.1046 14 12 14C10.8954 14 10 13.1046 10 12C10 10.8954 10.8954 10 12 10C13.1046 10 14 10.8954 14 12Z"/><path fill="currentColor" d="M21 12C21 13.1046 20.1046 14 19 14C17.8954 14 17 13.1046 17 12C17 10.8954 17.8954 10 19 10C20.1046 10 21 10.8954 21 12Z"/>',
  verified:
    '<path fill="#8DBBFF" d="M12 2.5l2.3 1.9 3-.2.9 2.9 2.6 1.6-1 2.8 1 2.8-2.6 1.6-.9 2.9-3-.2L12 21.5l-2.3-1.9-3 .2-.9-2.9-2.6-1.6 1-2.8-1-2.8 2.6-1.6.9-2.9 3 .2z"/><path d="M8.3 12.2l2.5 2.5 4.9-5.2" fill="none" stroke="#06121F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
} as const;

/** A reaction glyph from the Frost canvas (also used by the reel player's rail). */
export function Glyph({
  name,
  size = 21,
  color = '#FFFFFF',
}: {
  name: keyof typeof GLYPH;
  size?: number;
  color?: string;
}) {
  return (
    <View style={{ width: size, height: size }}>
      <SvgXml
        xml={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${GLYPH[name]}</svg>`}
        width={size}
        height={size}
        color={color}
      />
    </View>
  );
}

/** "Now", "5m", "2h", "3d", then a date: the compact time the design uses. */
function shortAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'Now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const PARTICLES = Array.from({ length: 8 }, (_, i) => (i * Math.PI * 2) / 8);

/** Eight sparks that fly out when a like is given. */
export function Burst({ trigger, color, reach = 20, size = 5 }: { trigger: number; color: string; reach?: number; size?: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      {PARTICLES.map((a, i) => (
        <Spark key={`${trigger}-${i}`} angle={a} active={trigger > 0} color={color} reach={reach} size={size} />
      ))}
    </View>
  );
}

function Spark({ angle, active, color, reach, size }: { angle: number; active: boolean; color: string; reach: number; size: number }) {
  const p = useSharedValue(0);
  // Each burst remounts its sparks (keyed by trigger), so this runs once per like.
  useEffect(() => {
    if (active) p.set(withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) }));
  }, [active, p]);
  const style = useAnimatedStyle(() => ({
    opacity: active ? 1 - p.get() : 0,
    transform: [{ translateX: Math.cos(angle) * reach * p.get() }, { translateY: Math.sin(angle) * reach * p.get() }, { scale: 1 - p.get() * 0.6 }],
  }));
  return <Animated.View style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]} />;
}

/**
 * One action in the bar under a post: its glyph, a count, and for Like a pop,
 * a spark burst and one haptic tap. `popKey` replays the pop from outside
 * (a double-tap on the photo).
 */
function BarAction({
  glyph,
  on,
  count,
  label,
  hint,
  onPress,
  disabled,
  burst = false,
  popKey = 0,
}: {
  glyph: keyof typeof GLYPH;
  on?: boolean;
  count?: number;
  label: string;
  hint?: string;
  onPress: () => void;
  disabled?: boolean;
  burst?: boolean;
  popKey?: number;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const [taps, setTaps] = useState(0);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  // A like given from the photo (double-tap) pops the heart here too.
  useEffect(() => {
    if (!popKey || reduce) return;
    scale.set(withSequence(withSpring(1.32, t.springs.bouncy), withSpring(1, t.springs.snappy)));
  }, [popKey, reduce, scale, t.springs]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled }}
      accessibilityLabel={label}
      accessibilityHint={hint}
      disabled={disabled}
      hitSlop={4}
      onPress={() => {
        if (burst && !on) {
          if (!reduce) {
            scale.set(withSequence(withSpring(1.32, t.springs.bouncy), withSpring(1, t.springs.snappy)));
            setTaps((b) => b + 1);
          }
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
        } else if (burst && !reduce) {
          scale.set(withSequence(withSpring(0.82, t.springs.snappy), withSpring(1, t.springs.snappy)));
        }
        onPress();
      }}
      style={({ pressed }) => [styles.action, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Animated.View style={[{ width: 23, height: 23 }, pop]}>
        <Glyph name={glyph} size={23} color={on ? VITAL : '#FFFFFF'} />
        {burst && !reduce ? <Burst trigger={taps + popKey} color={VITAL} /> : null}
      </Animated.View>
      {count != null && count > 0 ? <Text style={[styles.count, { fontFamily: t.font.family.metric }]}>{count > 9999 ? `${(count / 1000).toFixed(count > 99_999 ? 0 : 1)}k` : count}</Text> : null}
    </Pressable>
  );
}

/** Swipeable 4:5 photos with a tag, a "2/4" counter and page dots. Double-tap likes with a big heart. */
function Photos({
  urls,
  tag,
  onDoubleTap,
  width,
  bleed,
}: {
  urls: string[];
  tag: string | null;
  onDoubleTap: () => void;
  width: number;
  /** Edge to edge: no rounded frame, chips set in from the screen edge. */
  bleed?: boolean;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const [page, setPage] = useState(0);
  const [hearts, setHearts] = useState(0);
  const heart = useSharedValue(0);
  const heartStyle = useAnimatedStyle(() => ({
    opacity: heart.get(),
    transform: [{ scale: 0.6 + heart.get() * 0.6 }],
  }));
  const liked = () => {
    setHearts((n) => n + 1);
    onDoubleTap();
  };
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      heart.set(
        reduce
          ? withSequence(withTiming(1, { duration: 80 }), withDelay(420, withTiming(0, { duration: 160 })))
          : withSequence(withSpring(1, { damping: 10, stiffness: 220 }), withDelay(380, withTiming(0, { duration: 220 }))),
      );
      runOnJS(liked)();
    });
  const h = Math.round(width * 1.25);
  return (
    <GestureDetector gesture={doubleTap}>
      <View style={[bleed ? styles.photoBleed : styles.photo, { width, height: h, backgroundColor: t.colors.backgroundAlt }]}>
        <ScrollView
          horizontal
          pagingEnabled
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
          scrollEventThrottle={64}
        >
          {urls.map((u, i) => (
            <Image key={u} source={{ uri: u }} style={{ width, height: h }} contentFit="cover" transition={250} accessibilityLabel={`Photo ${i + 1} of ${urls.length}`} />
          ))}
        </ScrollView>
        {/* The like: a big white heart and a ring of soft blue sparks, the same burst as the Like button. */}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          {reduce ? null : <Burst trigger={hearts} color={VITAL} reach={86} size={9} />}
          <Animated.View style={heartStyle}>
            <Glyph name="heartOn" size={96} color="#FFFFFF" />
          </Animated.View>
        </View>
        {tag ? (
          <View pointerEvents="none" style={[styles.chip, { left: bleed ? 14 : 10 }]}>
            <Text style={{ fontSize: 13, lineHeight: 16, fontFamily: t.font.family.medium, color: '#FFFFFF' }}>{tag}</Text>
          </View>
        ) : null}
        {urls.length > 1 ? (
          <>
            <View pointerEvents="none" style={[styles.chip, { right: bleed ? 14 : 10, paddingHorizontal: 10 }]}>
              <Text style={{ fontSize: 13, lineHeight: 16, fontFamily: t.font.family.meta, color: '#FFFFFF', fontVariant: ['tabular-nums'] }}>
                {page + 1}/{urls.length}
              </Text>
            </View>
            <View pointerEvents="none" style={styles.dots}>
              {urls.map((u, i) => (
                <View key={u} style={{ width: i === page ? 14 : 5, height: 5, borderRadius: 3, backgroundColor: i === page ? '#FFFFFF' : 'rgba(255,255,255,0.5)' }} />
              ))}
            </View>
          </>
        ) : null}
      </View>
    </GestureDetector>
  );
}

const PACE_SPORTS = ['run', 'walk', 'hike', 'trail_run', 'treadmill'];

/** "6:46 /km" as its number and unit, for a stat with the unit on the baseline. */
function split(s: string): { value: string; unit?: string } {
  const i = s.indexOf(' ');
  return i > 0 ? { value: s.slice(0, i), unit: s.slice(i + 1) } : { value: s };
}

/**
 * A shared activity as one block: what it was (the sport and its title), its
 * three numbers, then the route. Tapping it opens the activity.
 */
function ActivityBlock({ linked, bleed, gutter }: { linked: NonNullable<Post['linked']>; bleed?: boolean; gutter: number }) {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const meta = linked.meta ?? {};
  const sport = String(meta.sport ?? 'other');
  const dist = Number(meta.distanceM ?? 0);
  const secs = Number(meta.movingSeconds ?? 0);
  const stats: { label: string; value: string; unit?: string }[] = [];
  if (dist > 0) stats.push({ label: 'Distance', value: distanceValue(dist, units), unit: distanceUnit(units) });
  if (secs > 0) stats.push({ label: 'Moving time', value: formatDuration(secs) });
  if (dist > 0 && secs > 0) {
    stats.push(
      PACE_SPORTS.includes(sport)
        ? { label: 'Pace', ...split(formatPace(Number(meta.paceSecPerKm ?? secs / (dist / 1000)), units)) }
        : { label: 'Speed', ...split(formatSpeed(dist / secs, units)) },
    );
  }
  const spoken = stats.map((s) => `${s.label} ${s.value}${s.unit ? ` ${s.unit}` : ''}`).join(', ');
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${sportLabel(sport)}: ${linked.title}${spoken ? `. ${spoken}` : linked.subtitle ? `, ${linked.subtitle}` : ''}`}
      accessibilityHint="Opens the activity"
      onPress={() => router.push(`/activity/${linked.id}`)}
      scaleTo={0.985}
      style={{ marginTop: 10, marginHorizontal: gutter }}
    >
      <GlassCard level="row" blur={false} radius={bleed ? 24 : 22}>
        <View style={styles.actHead}>
          <CardWell icon={SPORT_ICON[sport as Sport] ?? 'move'} tone="move" size={36} />
          {/* The sport is already in the post's meta line, so the block names only the session. */}
          <Text numberOfLines={2} style={{ flex: 1, minWidth: 0, fontFamily: t.font.family.semibold, fontSize: 16, lineHeight: 21, color: '#EEF3F9' }}>
            {linked.title}
          </Text>
          <Icon name="chevronRight" size={16} color="#7D8A9C" />
        </View>
        {stats.length ? (
          <View style={styles.actStats}>
            {stats.map((s) => (
              <StatBlock key={s.label} value={s.value} unit={s.unit} label={s.label} size={20} style={{ flex: 1 }} />
            ))}
          </View>
        ) : null}
        {linked.polyline ? (
          <View style={styles.actMap}>
            <RouteMap polyline={linked.polyline} height={bleed ? 190 : 160} accessibilityLabel={`Route of ${linked.title}`} style={styles.actMapInner} />
          </View>
        ) : null}
      </GlassCard>
    </PressableScale>
  );
}

/** A Vault moment in the feed: the sneaker's generated art, linking to its page. */
function SneakerLink({ linked }: { linked: NonNullable<Post['linked']> }) {
  const t = useTheme();
  const router = useRouter();
  const m = linked.meta ?? {};
  const cls = typeof m.class === 'string' ? (m.class as SneakerClass) : null;
  const rarity = typeof m.rarity === 'string' ? (m.rarity as SneakerRarity) : null;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`Sneaker: ${linked.title}${linked.subtitle ? `, ${linked.subtitle}` : ''}`}
      onPress={() => router.push(`/vault/sneakers/${linked.id}`)}
      scaleTo={0.98}
    >
      <LightGlass radius={24} style={styles.sneaker}>
        <SneakerArt seed={Number(m.seed ?? 1)} cls={cls} rarity={rarity} hatched={m.hatched !== false} width={150} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontFamily: t.font.family.label, fontSize: 13, lineHeight: 17, color: '#A3AEBD' }}>FitCraft Vault</Text>
          <Text variant="smallStrong" numberOfLines={2}>
            {linked.title}
          </Text>
          {linked.subtitle ? (
            <Text variant="caption" tone="subtle">
              {linked.subtitle}
            </Text>
          ) : null}
        </View>
        <Icon name="chevronRight" size={16} color={t.colors.textSubtle} />
      </LightGlass>
    </PressableScale>
  );
}

/** A reel in the Feed: its poster with a play mark and the length; tapping plays it full screen. */
function ReelPoster({ post, video, width, bleed }: { post: Post; video: NonNullable<Post['video']>; width: number; bleed?: boolean }) {
  const router = useRouter();
  const h = Math.round(width * 1.25);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Reel by ${post.author.displayName}, ${Math.round(video.durationSeconds)} seconds${post.body ? `. ${post.body}` : ''}`}
      accessibilityHint="Plays the reel full screen"
      onPress={() => router.push(`/reels/${post.id}`)}
      style={({ pressed }) => [bleed ? styles.photoBleed : styles.photo, { width, height: h, backgroundColor: TILE, opacity: pressed ? 0.9 : 1 }]}
    >
      {video.posterUrl ? <Image source={{ uri: video.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} recyclingKey={post.id} accessible={false} /> : null}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <PlayMark />
      </View>
      <DurationChip seconds={video.durationSeconds} style={{ position: 'absolute', right: bleed ? 14 : 10, bottom: 12 }} />
    </Pressable>
  );
}

/**
 * The challenge a post carries, once: what it is, who joined from this post,
 * and its one action (Join, See it, You're in, or View once it has ended).
 */
function ChallengeChip({ challenge, gutter, onOpen, onTake }: { challenge: NonNullable<Post['challenge']>; gutter: number; onOpen: () => void; onTake: () => void }) {
  const t = useTheme();
  const by = challenge.creator ? ` by ${challenge.creator.displayName}` : '';
  const joined = challenge.takenCount > 0 ? `${challenge.takenCount} joined from this post` : null;
  const line = [challenge.goalLabel, joined].filter(Boolean).join(' · ');
  const action = challenge.hasTaken ? 'You’re in' : !challenge.open ? 'View' : challenge.kind === 'personal' ? 'See it' : 'Join';
  const actionHint = challenge.hasTaken ? 'Opens the challenge' : !challenge.open ? 'This challenge has ended. Opens it' : challenge.kind === 'personal' ? 'Opens it, where you choose your starting point' : 'Joins the challenge';
  return (
    <LightGlass radius={20} style={[styles.challenge, { marginTop: 10, marginHorizontal: gutter }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Challenge: ${challenge.title}${by}${line ? `. ${line}` : ''}${challenge.open ? '' : '. Ended'}`} accessibilityHint="Opens the challenge" onPress={onOpen} style={styles.challengeMain}>
        <Glyph name="swords" size={18} color="#E3EAF6" />
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text variant="smallStrong" numberOfLines={1}>
            {challenge.title}
          </Text>
          {line ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {line}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <PressableScale accessibilityRole="button" accessibilityLabel={`${action}: ${challenge.title}`} accessibilityHint={actionHint} onPress={onTake} scaleTo={0.95} haptic="light" hitSlop={6} style={[styles.challengeAction, challenge.hasTaken || !challenge.open ? null : { backgroundColor: TONE.action.soft, borderColor: TONE.action.glow }]}>
        {challenge.hasTaken ? <Icon name="check" size={14} color={TONE.reward.ink} /> : null}
        <Text style={{ fontFamily: t.font.family.semibold, fontSize: 13, lineHeight: 17, color: challenge.hasTaken || !challenge.open ? '#C8D3E0' : TONE.action.ink }}>{action}</Text>
      </PressableScale>
    </LightGlass>
  );
}

/**
 * A post, always in the same order: who and when (one meta line), what they
 * shared (photos, a reel or words), a shared activity as one block, the
 * challenge it carries, Like · Comment · Share, then the caption.
 */
export const PostCard = memo(function PostCard({
  post,
  inDetail,
  bleed,
  width,
}: {
  post: Post;
  inDetail?: boolean;
  /** Edge to edge (the Feed): no card; photos and reels use the full width. */
  bleed?: boolean;
  /** The list's width, for edge-to-edge media. Defaults to the screen. */
  width?: number;
}) {
  const t = useTheme();
  const router = useRouter();
  const { width: screen } = useWindowDimensions();
  const kudos = useToggleKudos();
  const take = useTakeChallenge();
  const del = useDeletePost();
  const [menu, setMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [sending, setSending] = useState(false);
  const [likePop, setLikePop] = useState(0);
  // Page gutter 16 each side and card padding 12 each side, as in the design (358 card, 334 photo at 390).
  const mediaWidth = bleed ? (width ?? screen) : Math.min(screen, 520) - 32 - 24;
  // Edge to edge, text rows keep a 16 pt margin; in a card the card's padding does it.
  const gutter = bleed ? 16 : 0;
  const Wrap = bleed ? BleedWrap : CardWrap;

  const openDetail = () => router.push(`/post/${post.id}`);
  const openAuthor = () => router.push(`/users/${post.author.handle}`);
  const shareOutside = () =>
    void Share.share({
      message: `${post.author.displayName} on FitCraft${post.body ? `: “${post.body.slice(0, 180)}”` : ''}`,
    }).catch(() => undefined);
  // iOS shows one sheet at a time: let the share menu finish closing first.
  const sendInChat = () => setTimeout(() => setSending(true), Platform.OS === 'ios' ? 350 : 0);
  const like = () => kudos.mutate({ post });
  const likeFromPhoto = () => {
    if (post.hasKudos) return;
    setLikePop((n) => n + 1);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    like();
  };

  const actions: MenuAction[] = post.isMine
    ? [
        {
          label: 'Edit post',
          icon: 'edit',
          onPress: () => router.push({ pathname: '/post/compose', params: { editId: post.id } }),
        },
        {
          label: 'Delete post',
          icon: 'trash',
          destructive: true,
          onPress: () =>
            Alert.alert('Delete this post?', 'This cannot be undone. Linked activities are not deleted.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: () =>
                  del.mutate(post.id, {
                    onSuccess: () => inDetail && router.back(),
                    onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)),
                  }),
              },
            ]),
        },
      ]
    : [
        { label: `View ${post.author.displayName}'s profile`, icon: 'user', onPress: openAuthor },
        { label: 'Report post', icon: 'flag', destructive: true, onPress: () => setReporting(true) },
      ];

  const linkedActivity = post.linked?.type === 'activity' ? post.linked : null;
  const activitySport = linkedActivity?.meta?.sport ? sportLabel(String(linkedActivity.meta.sport)) : null;
  const place = post.club?.name ?? activitySport ?? TYPE_LABEL[post.type] ?? null;
  const media = post.mediaUrls.length > 0 || !!post.video;
  const visual = media || !!post.linked;
  const tag = post.body.match(/#[\p{L}\p{N}_]+/u)?.[0] ?? null;
  const first = post.author.displayName.split(' ')[0];
  const challenge = post.challenge;
  // One meta line: when, where or what, and why it's here.
  const meta = [
    shortAgo(post.createdAt),
    place,
    post.isSponsored ? 'Sponsored' : post.suggested ? 'Suggested for you' : null,
    post.visibility === 'only_me' ? 'Only you' : null,
    post.isDemo ? 'Sample' : null,
    post.editedAt ? 'edited' : null,
  ].filter(Boolean);

  // A member's own challenge opens its preview, where you accept it with your own starting point.
  const openPersonal = () => challenge && router.push({ pathname: '/challenges/join/[id]', params: { id: challenge.id, post: post.id } });
  const openChallenge = () => (challenge?.kind === 'personal' ? openPersonal() : challenge && router.push(`/challenges/${challenge.slug}`));

  const takeChallenge = () => {
    if (!challenge) return;
    if (challenge.kind === 'personal') return void openPersonal();
    if (challenge.hasTaken || !challenge.open) {
      router.push(`/challenges/${challenge.slug}`);
      return;
    }
    Alert.alert(`Take “${challenge.title}”?`, 'You’ll join the challenge and it starts counting your sessions.', [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Take it',
        onPress: () =>
          take.mutate(
            { post },
            {
              onSuccess: () => router.push(`/challenges/${challenge.slug}`),
              onError: (e) => Alert.alert("Couldn't join", errorMessage(e)),
            },
          ),
      },
    ]);
  };

  return (
    <Wrap>
      {/* 1. Who and when. */}
      <View style={[styles.head, bleed ? { paddingLeft: gutter, paddingRight: 6 } : null]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${post.author.displayName}${post.author.isVerifiedExpert ? ', verified expert' : ''}. ${meta.join(', ')}`} accessibilityHint="Opens their profile" onPress={openAuthor} style={styles.author}>
          <View style={styles.avatar}>
            <Avatar name={post.author.displayName} url={post.author.avatarUrl} size={33} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: '#FFFFFF' }}>
                {post.author.displayName}
              </Text>
              {post.author.isVerifiedExpert ? <Glyph name="verified" size={15} /> : null}
            </View>
            <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: META }}>
              {meta.join(' · ')}
            </Text>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Post options" onPress={() => setMenu(true)} hitSlop={4} style={styles.more}>
          <Glyph name="more" size={18} color="rgba(255,255,255,0.8)" />
        </Pressable>
      </View>

      {/* 2. What they shared: photos, a reel, or words. */}
      {post.video ? (
        <View style={{ marginTop: 10 }}>
          <ReelPoster post={post} video={post.video} width={mediaWidth} bleed={bleed} />
        </View>
      ) : post.mediaUrls.length ? (
        <View style={{ marginTop: 10 }}>
          <Photos urls={post.mediaUrls} tag={tag} bleed={bleed} width={mediaWidth} onDoubleTap={likeFromPhoto} />
        </View>
      ) : !visual && post.body ? (
        <Pressable
          accessibilityRole={inDetail ? 'text' : 'button'}
          accessibilityHint={inDetail ? undefined : 'Opens the post'}
          disabled={inDetail}
          onPress={openDetail}
          style={{ paddingHorizontal: 4 + gutter, marginTop: 10 }}
        >
          <Text numberOfLines={inDetail ? undefined : 6} style={{ fontSize: 17, lineHeight: 25, fontFamily: t.font.family.serif, color: 'rgba(255,255,255,0.92)' }}>
            {post.body}
          </Text>
        </Pressable>
      ) : null}

      {/* 3. A shared activity (one block) or another linked moment. */}
      {linkedActivity ? (
        <ActivityBlock linked={linkedActivity} bleed={bleed} gutter={gutter} />
      ) : post.linked?.type === 'sneaker' ? (
        <View style={{ marginTop: 10, marginHorizontal: gutter }}>
          <SneakerLink linked={post.linked} />
        </View>
      ) : post.linked && post.linked.type !== 'challenge' ? (
        <LightGlass radius={18} style={[styles.linked, { marginTop: 10, marginHorizontal: gutter }]}>
          <Icon name={post.linked.type === 'win' ? 'trophy' : 'award'} size={16} color="#E3EAF6" />
          <View style={{ flex: 1 }}>
            <Text variant="smallStrong">{post.linked.title}</Text>
            {post.linked.subtitle ? (
              <Text variant="caption" tone="muted">
                {post.linked.subtitle}
              </Text>
            ) : null}
          </View>
        </LightGlass>
      ) : null}

      {challenge ? <ChallengeChip challenge={challenge} gutter={gutter} onOpen={openChallenge} onTake={takeChallenge} /> : null}

      {/* 4. Like · Comment · Share. */}
      <BarWrap bleed={bleed}>
        <BarAction
          glyph={post.hasKudos ? 'heartOn' : 'heart'}
          on={post.hasKudos}
          count={post.kudosCount}
          burst
          popKey={likePop}
          label={`${post.hasKudos ? 'Liked' : 'Like'}, ${post.kudosCount} ${post.kudosCount === 1 ? 'like' : 'likes'}`}
          hint={post.hasKudos ? 'Removes your like' : undefined}
          onPress={like}
        />
        <BarAction glyph="comment" count={post.commentCount} label={`Comments, ${post.commentCount}`} hint={inDetail ? undefined : 'Opens the post and its comments'} disabled={inDetail} onPress={openDetail} />
        <BarAction glyph="send" label="Share" hint="Send it in a chat or share it outside FitCraft" onPress={() => setSharing(true)} />
      </BarWrap>

      {/* 5. The caption. */}
      {visual && post.body ? (
        <Pressable
          accessibilityRole={inDetail ? 'text' : 'button'}
          accessibilityHint={inDetail ? undefined : 'Opens the post'}
          disabled={inDetail}
          onPress={openDetail}
          style={{ marginTop: bleed ? 0 : 6, paddingHorizontal: 4 + gutter }}
        >
          <Text numberOfLines={inDetail ? undefined : 2} style={{ fontSize: 14.5, lineHeight: 21, fontFamily: t.font.family.serif, color: 'rgba(255,255,255,0.9)' }}>
            <Text style={{ fontSize: 14.5, lineHeight: 21, fontFamily: t.font.family.semibold, color: '#FFFFFF' }}>{first} </Text>
            {post.body}
          </Text>
        </Pressable>
      ) : null}

      <ActionMenu visible={menu} onClose={() => setMenu(false)} actions={actions} />
      <ActionMenu
        visible={sharing}
        onClose={() => setSharing(false)}
        title="Share this post"
        actions={[
          { label: 'Send in a chat', icon: 'send', onPress: sendInChat },
          { label: 'Share outside', icon: 'share', onPress: shareOutside },
        ]}
      />
      <ReportSheet visible={reporting} onClose={() => setReporting(false)} targetType="post" targetId={post.id} />
      <SendSheet visible={sending} onClose={() => setSending(false)} share={{ type: 'post', id: post.id }} what="this post" />
    </Wrap>
  );
});

function CardWrap({ children }: { children: ReactNode }) {
  return (
    <GlassCard radius={32} blur={false} style={styles.card}>
      {children}
    </GlassCard>
  );
}

function BleedWrap({ children }: { children: ReactNode }) {
  return <View>{children}</View>;
}

function BarWrap({ bleed, children }: { bleed?: boolean; children: ReactNode }) {
  return bleed ? <View style={styles.barBleed}>{children}</View> : <View style={styles.bar}>{children}</View>;
}

const styles = StyleSheet.create({
  card: { padding: 12 },
  head: { minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingLeft: 4 },
  author: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minHeight: 44 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  photo: { borderRadius: 24, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(255,255,255,0.12)' },
  photoBleed: { overflow: 'hidden' },
  chip: {
    position: 'absolute',
    top: 10,
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 14,
    justifyContent: 'center',
    backgroundColor: 'rgba(20,21,25,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  dots: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 5,
  },
  barBleed: { marginTop: 4, height: 48, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 4 },
  bar: { marginTop: 6, height: 48, flexDirection: 'row', alignItems: 'center', gap: 4 },
  action: {
    minWidth: 44,
    height: 44,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  count: { fontSize: 14, lineHeight: 18, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  actHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 12 },
  actStats: { flexDirection: 'row', gap: 12, paddingHorizontal: 14, paddingBottom: 14 },
  actMap: { marginHorizontal: 1, marginBottom: 1, borderBottomLeftRadius: 23, borderBottomRightRadius: 23, overflow: 'hidden' },
  // The route fills the foot of the block: no frame of its own, a hairline above it.
  actMapInner: { borderRadius: 0, borderWidth: 0, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
  linked: { flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12 },
  challenge: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 8, paddingVertical: 6 },
  challengeMain: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  challengeAction: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  sneaker: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    paddingVertical: 6,
    paddingRight: 12,
  },
});
