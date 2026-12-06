import type { PublicProfile, Reel, Units } from '@fitcraft/shared';
import { useQuery } from '@tanstack/react-query';
import { useEvent, useEventListener } from 'expo';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { memo, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { LiquidButton } from '@/components/frost/Liquid';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { FollowPill } from '@/components/PersonRow';
import { Burst, Glyph } from '@/components/PostCard';
import { Avatar, SampleTag, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { exploreStateText, firstName, nextStepHref, recordLabel, statsLabel } from '@/features/reels/format';
import { addWatchSeconds, IS_WEB, keepInTrim, reelLog, seekTo, trimOf } from '@/features/reels/playback';
import { sendReelView, useSaveReel, useToggleReelCheer, useToggleReelKudos } from '@/features/reels/queries';
import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';

import { StatsText } from './Parts';

export type ReelSheet = 'comments' | 'send' | 'more' | 'save' | 'formChecks';

/** Verified experts may answer a reel that asked for a form check (not their own, and not another check). */
export const canReplyWithFormCheck = (reel: Reel, me: { isVerifiedExpert: boolean }) => reel.askFormCheck && !reel.isMine && !reel.replyTo && me.isVerifiedExpert;

const STEP_ICON: Record<string, IconName> = {
  challenge: 'swords',
  personal_challenge: 'target',
  club: 'users',
  course: 'play',
  lesson: 'play',
  live_class: 'live',
  routine: 'dumbbell',
};

/** A given like: soft blue, as on every post. */
const LIKED = TONE.action.ink;

const SPARKS = Array.from({ length: 10 }, (_, i) => (i * Math.PI * 2) / 10);

/** The double-tap like: a white heart swells in the middle and soft blue sparks fly out, as on a Feed photo. */
function LikeBurst({ trigger }: { trigger: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (!trigger) return;
    p.set(0);
    p.set(withSequence(withTiming(1, { duration: 620, easing: Easing.out(Easing.cubic) }), withDelay(120, withTiming(1.4, { duration: 220 }))));
  }, [trigger, p]);
  const pop = useAnimatedStyle(() => {
    const v = p.get();
    return {
      opacity: v <= 0 ? 0 : v < 1 ? Math.min(1, v * 3) : Math.max(0, 1 - (v - 1) * 2.5),
      transform: [{ scale: 0.5 + Math.min(1, v) * 0.7 }],
    };
  });
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      {SPARKS.map((a) => (
        <Spark key={`${trigger}-${a}`} angle={a} p={p} />
      ))}
      <Animated.View style={pop}>
        <Glyph name="heartOn" size={104} color="#FFFFFF" />
      </Animated.View>
    </View>
  );
}

function Spark({ angle, p }: { angle: number; p: ReturnType<typeof useSharedValue<number>> }) {
  const style = useAnimatedStyle(() => {
    const v = Math.min(1, p.get());
    return {
      opacity: v <= 0 || p.get() > 1.2 ? 0 : 1 - v,
      transform: [{ translateX: Math.cos(angle) * 96 * v }, { translateY: Math.sin(angle) * 96 * v }, { scale: 1 - v * 0.5 }],
    };
  });
  return <Animated.View style={[styles.spark, style]} />;
}

/** The rail's heart: pops and sparks when a like is given (from the rail or a double-tap). */
function LikeGlyph({ on, popKey, reduceMotion }: { on: boolean; popKey: number; reduceMotion: boolean }) {
  const scale = useSharedValue(1);
  useEffect(() => {
    if (!popKey || reduceMotion) return;
    scale.set(withSequence(withSpring(1.3, { damping: 8, stiffness: 320 }), withSpring(1, { damping: 14, stiffness: 260 })));
  }, [popKey, reduceMotion, scale]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View style={[{ width: 30, height: 30 }, pop]}>
      <Glyph name={on ? 'heartOn' : 'heart'} size={30} color={on ? LIKED : '#FFFFFF'} />
      {reduceMotion ? null : <Burst trigger={popKey} color={LIKED} reach={24} />}
    </Animated.View>
  );
}

/** One button in the right rail: a 44-pt target, a label for screen readers and an optional count under it. */
function RailButton({ children, label, count, onPress, selected }: { children: React.ReactNode; label: string; count?: number | null; onPress: () => void; selected?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.rail, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.railIcon}>{children}</View>
      {count != null ? <Text style={styles.railCount}>{count > 9999 ? `${Math.round(count / 1000)}k` : count}</Text> : null}
    </Pressable>
  );
}

const WARNING = '#FF7A45';

/** A quiet line over the video: an icon and a few words, tappable when it leads somewhere. */
function OverlayLine({ icon, text, iconColor, onPress, hint }: { icon: IconName; text: string; iconColor?: string; onPress?: () => void; hint?: string }) {
  const color = '#E6EDF5';
  const body = (
    <>
      <Icon name={icon} size={16} color={iconColor ?? color} />
      <Text
        numberOfLines={1}
        style={{
          flexShrink: 1,
          fontFamily: font.family.medium,
          fontSize: 14,
          lineHeight: 19,
          color,
        }}
      >
        {text}
      </Text>
      {onPress ? <Icon name="chevronRight" size={13} color={color} /> : null}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={text} accessibilityHint={hint} onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.line, { opacity: pressed ? 0.7 : 1 }]}>
      {body}
    </Pressable>
  ) : (
    <View style={styles.line} accessible accessibilityLabel={text}>
      {body}
    </View>
  );
}

/** On your own reel shared with Everyone: whether it is in Explore yet, and why not when it is held. */
export function ExploreStateNote({ reel }: { reel: Reel }) {
  const info = exploreStateText(reel);
  if (!info) return null;
  return (
    <View style={styles.state} accessible accessibilityLabel={[info.title, info.body].filter(Boolean).join('. ')}>
      <Icon name={info.held ? 'eyeOff' : 'clock'} size={17} color={info.held ? WARNING : INK.muted} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          style={{
            fontFamily: info.held ? font.family.semibold : font.family.regular,
            fontSize: 14,
            lineHeight: 19,
            color: '#F4F8FC',
          }}
        >
          {info.title}
        </Text>
        {info.body ? (
          <Text
            numberOfLines={3}
            style={{
              fontFamily: font.family.regular,
              fontSize: 13,
              lineHeight: 18,
              color: INK.body,
            }}
          >
            {info.body}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** The author's follow state, only fetched for the reel on screen (the reel carries a plain summary). */
function useFollowStatus(handle: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.user(handle),
    queryFn: () => api.get<PublicProfile>(`/users/${encodeURIComponent(handle)}`),
    enabled,
    staleTime: 60_000,
  });
}

export interface ReelPageProps {
  reel: Reel;
  width: number;
  height: number;
  /** The page on screen. */
  active: boolean;
  /** On screen or one either side: holds a player, so the next reel is ready. */
  near: boolean;
  /** The screen is focused, the app is in front and no sheet or card covers the reel. */
  canPlay: boolean;
  muted: boolean;
  /** False for reels reached by scrolling when Reduce Motion is on: they wait for a tap. */
  autoStart: boolean;
  reduceMotion: boolean;
  /** Overlay hidden while the member holds a finger on the video. */
  overlayHidden: boolean;
  bottomInset: number;
  units: Units;
  onHold: (holding: boolean) => void;
  onSheet: (sheet: ReelSheet, reel: Reel) => void;
  onReport: (reel: Reel) => void;
  /** Called with each second of watching, for the "Ready to move?" card. */
  onWatched: () => void;
  /**
   * The moderators' review (`/reels/{id}?review=1`): no view is counted, and
   * Cheer, Save and the next step are hidden. Comments, Send, More (Report) stay.
   */
  review?: boolean;
}

/**
 * One full-screen reel: the video (poster until the first frame), tap to
 * pause, double-tap to like, hold to hide the overlay. The creator, caption,
 * checked stats and one next step sit at the bottom; like, cheer, comments,
 * save, send and more on the right.
 */
export const ReelPage = memo(function ReelPage(props: ReelPageProps) {
  const { reel, width, height, active, near, canPlay, muted, autoStart, reduceMotion, overlayHidden, bottomInset, units, onHold, onSheet, onReport, onWatched, review = false } = props;
  const router = useRouter();
  const cheer = useToggleReelCheer();
  const kudos = useToggleReelKudos();
  const save = useSaveReel();
  const me = useMeData();
  const follow = useFollowStatus(reel.author.handle, active && !reel.isMine);
  // Soft trim: the reel plays from startSeconds and loops back before endSeconds.
  const trim = trimOf(reel.video);

  const player = useVideoPlayer(
    near ? { uri: reel.video.url, useCaching: !IS_WEB } : null,
    (p) => {
      p.loop = true;
      p.muted = true;
      p.timeUpdateEventInterval = trim.start > 0.1 || trim.end != null ? 0.1 : 0.25;
      p.keepScreenOnWhilePlaying = true;
    },
  );
  const { status, error } = useEvent(player, 'statusChange', {
    status: player.status,
    error: undefined,
  });
  const [paused, setPaused] = useState(!autoStart);
  const [firstFrame, setFirstFrame] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [burst, setBurst] = useState(0);
  const [likePop, setLikePop] = useState(0);
  const [cheerPlay, setCheerPlay] = useState(0);
  const progress = useSharedValue(0);

  // Each time a reel comes on screen it starts again from the beginning.
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (active) setPaused(!autoStart);
    else setExpanded(false);
  }
  const [hadSource, setHadSource] = useState(near);
  if (hadSource !== near) {
    setHadSource(near);
    if (!near) setFirstFrame(false);
  }

  const shouldPlay = active && canPlay && !paused;
  const shouldPlayRef = useRef(shouldPlay);
  useEffect(() => {
    shouldPlayRef.current = shouldPlay;
  }, [shouldPlay]);

  useEffect(() => {
    // expo-video's player is a native object configured by assignment (the documented API).
    // eslint-disable-next-line react-hooks/immutability
    player.muted = IS_WEB || muted;
  }, [muted, player]);

  useEffect(() => {
    if (shouldPlay) player.play();
    else player.pause();
  }, [shouldPlay, near, player]);

  useEffect(() => {
    if (active) return;
    seekTo(player, trim.start);
    progress.set(0);
  }, [active, player, progress, trim.start]);

  useEventListener(player, 'statusChange', ({ status: s, error: e }) => {
    reelLog(reel.id, 'status', s, e?.message ?? '', active ? 'active' : near ? 'near' : 'far');
    if (s !== 'readyToPlay') return;
    if (trim.start > 0.1 && player.currentTime < trim.start - 0.3) seekTo(player, trim.start);
    if (shouldPlayRef.current) player.play();
  });

  // Views: counted after about 3 s on screen, then reported once more when the reel is left.
  const view = useRef({ watched: 0, last: 0, counted: false, finished: false });
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const stop = trim.end ?? (player.duration > 0 ? player.duration : trim.start + reel.video.durationSeconds);
    const length = Math.max(0.5, stop - trim.start);
    const looped = keepInTrim(player, currentTime, trim);
    progress.set(looped ? 0 : Math.min(1, Math.max(0, (currentTime - trim.start) / length)));
    if (!active) return;
    const v = view.current;
    if (looped) {
      // Back to the start of the trim: watched to the end.
      v.finished = true;
      v.last = trim.start;
      return;
    }
    const prev = v.last;
    const step = currentTime - prev;
    v.last = currentTime;
    // A loop back to the start means it was watched to the end.
    if (step < -1 && prev >= stop - 1.5) v.finished = true;
    if (step > 0 && step < 1.5 && player.playing) {
      v.watched += step;
      if (review) return;
      addWatchSeconds(step);
      onWatched();
      if (!v.counted && v.watched >= 3) {
        v.counted = true;
        sendReelView(reel.id, { watchedSeconds: Math.round(v.watched), finished: false });
      }
    }
  });
  useEventListener(player, 'playToEnd', () => {
    if (active) view.current.finished = true;
  });
  useEffect(() => {
    if (!active) return;
    view.current = { watched: 0, last: trim.start, counted: false, finished: false };
    const id = reel.id;
    return () => {
      const v = view.current;
      if (v.counted)
        sendReelView(id, {
          watchedSeconds: Math.min(3600, Math.round(v.watched)),
          finished: v.finished,
        });
    };
  }, [active, reel.id, trim.start]);

  const barStyle = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));

  const toggle = () => {
    void Haptics.selectionAsync().catch(() => undefined);
    setPaused((p) => !p);
  };
  const liked = reel.hasKudos ?? false;
  const likes = reel.kudosCount ?? 0;
  /** Like, as on every post: double-tap only ever adds a like; the rail's heart toggles it. */
  const doLike = (fromDoubleTap: boolean) => {
    if (review) return;
    if (fromDoubleTap) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      if (!reduceMotion) setBurst((b) => b + 1);
      if (liked) return;
    } else if (!liked) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    }
    if (!liked) setLikePop((n) => n + 1);
    kudos.mutate({ reel: { ...reel, hasKudos: liked, kudosCount: likes } });
  };
  const doCheer = () => {
    if (review) return;
    if (!reel.hasCheered) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      setCheerPlay((n) => n + 1);
    }
    cheer.mutate({ reel });
  };
  const retry = () => {
    setFirstFrame(false);
    void player.replaceAsync({ uri: reel.video.url, useCaching: !IS_WEB }).catch(() => undefined);
  };

  const single = Gesture.Tap()
    .runOnJS(true)
    .maxDuration(260)
    .onEnd((_e, ok) => {
      if (ok) toggle();
    });
  const double = Gesture.Tap()
    .runOnJS(true)
    .numberOfTaps(2)
    .maxDelay(260)
    .onEnd((_e, ok) => {
      if (ok) doLike(true);
    });
  const hold = Gesture.LongPress()
    .runOnJS(true)
    .minDuration(320)
    .onStart(() => onHold(true))
    .onFinalize(() => onHold(false));
  const gesture = Gesture.Race(hold, Gesture.Exclusive(double, single));

  const failed = status === 'error';
  const loading = near && !failed && (status === 'loading' || (status === 'idle' && !firstFrame));
  const first = firstName(reel.author.displayName);
  const step = reel.nextStep;
  const stepLabel = review ? null : step ? step.label : reel.stats ? recordLabel(reel.stats.sport) : null;
  const canReply = !review && canReplyWithFormCheck(reel, me);
  const openSave = () => {
    // Tapping Save saves at once (to All saved); the sheet then offers your collections.
    if (!reel.isSaved) save.mutate({ reel });
    onSheet('save', reel);
  };
  const reply = () => router.push({ pathname: '/reels/new', params: { replyTo: reel.id } });
  const formChecks =
    reel.formCheckCount > 0
      ? {
          text: `Form checks · ${reel.formCheckCount}`,
          onPress: () => onSheet('formChecks', reel),
          hint: 'Shows the experts’ replies',
        }
      : reel.askFormCheck && canReply
        ? {
            text: 'Asked for a form check · Reply',
            onPress: reply,
            hint: 'Records your form check',
          }
        : reel.askFormCheck && reel.isMine
          ? {
              text: 'Form check asked · no replies yet',
              onPress: () => onSheet('formChecks', reel),
              hint: 'Shows the experts’ replies',
            }
          : null;

  const a11yActions = [
    { name: 'activate', label: shouldPlay ? 'Pause' : 'Play' },
    ...(review
      ? []
      : [
          { name: 'like', label: liked ? 'Remove like' : 'Like' },
          { name: 'cheer', label: reel.hasCheered ? 'Remove cheer' : 'Cheer' },
          { name: 'save', label: reel.isSaved ? 'Saved. Choose collections' : 'Save' },
        ]),
    ...(reel.allowComments ? [{ name: 'comment', label: 'Comments' }] : []),
    { name: 'send', label: 'Send in a chat' },
    ...(reel.isMine ? [] : [{ name: 'report', label: 'Report' }]),
  ];
  const onA11yAction = (e: AccessibilityActionEvent) => {
    switch (e.nativeEvent.actionName) {
      case 'activate':
        return toggle();
      case 'like':
        return doLike(false);
      case 'cheer':
        return doCheer();
      case 'save':
        return openSave();
      case 'comment':
        return onSheet('comments', reel);
      case 'send':
        return onSheet('send', reel);
      case 'report':
        return onReport(reel);
    }
  };

  return (
    <View style={{ width, height, backgroundColor: '#000' }}>
      <GestureDetector gesture={gesture}>
        <View
          style={StyleSheet.absoluteFill}
          accessible
          accessibilityRole="button"
          accessibilityLabel={`Reel by ${reel.author.displayName}${reel.isDemo ? ', sample' : ''}. ${reel.caption}`}
          accessibilityHint="Double-tap to play or pause. Like, cheer, save, comments and more are in the actions."
          accessibilityActions={a11yActions}
          onAccessibilityAction={onA11yAction}
        >
          {near ? (
            <VideoView
              player={player}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              nativeControls={false}
              // Android: several video views are mounted at once (this reel and its neighbours); TextureView stacks, clips and fades correctly.
              surfaceType="textureView"
              onFirstFrameRender={() => {
                reelLog(reel.id, 'first frame');
                setFirstFrame(true);
              }}
              accessible={false}
            />
          ) : null}
          {reel.video.posterUrl && !(near && firstFrame) ? <Image source={{ uri: reel.video.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={reel.id} accessible={false} /> : null}
        </View>
      </GestureDetector>

      {active && loading && !failed ? <ActivityIndicator color="#F4F8FC" style={styles.center} accessibilityLabel="Loading the reel" /> : null}
      {active && paused && !failed ? (
        <View pointerEvents="none" style={styles.center}>
          <View style={styles.bigPlay}>
            <Icon name="play" size={30} color="#F4F8FC" filled />
          </View>
        </View>
      ) : null}
      <LikeBurst trigger={burst} />

      {failed ? (
        <View style={[StyleSheet.absoluteFill, styles.failed]}>
          <Text
            accessibilityRole="header"
            style={{
              textAlign: 'center',
              fontFamily: font.family.semibold,
              fontSize: 19,
              lineHeight: 25,
              color: INK.title,
            }}
          >
            This reel can&apos;t play right now
          </Text>
          <Text
            style={{
              textAlign: 'center',
              fontFamily: font.family.regular,
              fontSize: 15,
              lineHeight: 21,
              color: INK.muted,
              maxWidth: 300,
            }}
          >
            {error?.message ? 'Check your connection and try again.' : 'Please try again in a moment.'}
          </Text>
          <NeuButton label="Try again" icon="refresh" onPress={retry} />
        </View>
      ) : null}

      {overlayHidden ? null : (
        <>
          <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.78)']} locations={[0, 0.4, 1]} style={[styles.shade, { height: Math.min(380, height * 0.5) }]} />

          <View style={[styles.info, { bottom: bottomInset + 22 }]} pointerEvents="box-none">
            <ExploreStateNote reel={reel} />
            {reel.replyTo ? (
              <OverlayLine icon="userCheck" text={`Form check for ${firstName(reel.replyTo.authorName)}'s reel`} iconColor={TONE.action.ink} onPress={() => router.push(`/reels/${reel.replyTo!.id}`)} hint="Opens the reel it answers" />
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${reel.author.displayName}, view profile`}
                onPress={() => router.push(`/users/${reel.author.handle}`)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  flexShrink: 1,
                  minHeight: 44,
                }}
              >
                <Avatar name={reel.author.displayName} url={reel.author.avatarUrl} size={36} />
                <Text
                  numberOfLines={1}
                  style={{
                    flexShrink: 1,
                    fontFamily: font.family.semibold,
                    fontSize: 16,
                    lineHeight: 21,
                    color: '#F4F8FC',
                  }}
                >
                  {reel.isMine ? 'Your reel' : reel.author.displayName}
                </Text>
              </Pressable>
              {reel.isDemo ? <SampleTag /> : null}
              {!reel.isMine && follow.data && follow.data.followStatus != null ? <FollowPill key={follow.data.followStatus} userId={reel.author.id} status={follow.data.followStatus} isPrivate={follow.data.isPrivate} /> : null}
            </View>

            {reel.caption ? (
              <Pressable accessibilityRole="button" accessibilityLabel={reel.caption} accessibilityHint={expanded ? 'Shows less' : 'Shows the whole caption'} onPress={() => setExpanded((x) => !x)}>
                <Text
                  numberOfLines={expanded ? undefined : 2}
                  style={{
                    fontFamily: font.family.regular,
                    fontSize: 15,
                    lineHeight: 21,
                    color: 'rgba(244,248,252,0.94)',
                  }}
                >
                  {reel.caption}
                </Text>
              </Pressable>
            ) : null}

            {reel.stats ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={statsLabel(reel.stats, units)}
                onPress={() => router.push(`/activity/${reel.stats!.activityId}`)}
                hitSlop={8}
                style={{ minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' }}
              >
                <StatsText stats={reel.stats} units={units} color="#E6EDF5" />
              </Pressable>
            ) : null}

            {formChecks ? <OverlayLine icon="userCheck" text={formChecks.text} onPress={formChecks.onPress} hint={formChecks.hint} /> : null}

            {stepLabel ? (
              <View style={{ flexDirection: 'row', marginTop: 4 }}>
                <LiquidButton
                  variant="clear"
                  size={44}
                  icon={step ? (STEP_ICON[step.type] ?? 'arrowRight') : 'record'}
                  label={stepLabel}
                  accessibilityHint={step ? `Opens ${step.title}` : 'Opens Record'}
                  onPress={() => router.push(step ? nextStepHref(step, reel.id) : '/record')}
                />
              </View>
            ) : null}
          </View>

          <View style={[styles.railCol, { bottom: bottomInset + 22 }]} pointerEvents="box-none">
            {review ? null : (
              <RailButton label={`${liked ? 'Liked' : 'Like'}, ${likes} ${likes === 1 ? 'like' : 'likes'}`} count={likes > 0 ? likes : null} selected={liked} onPress={() => doLike(false)}>
                <LikeGlyph on={liked} popKey={likePop} reduceMotion={reduceMotion} />
              </RailButton>
            )}
            {review ? null : (
              <RailButton
                label={reel.cheerCount != null ? `Cheers, ${reel.cheerCount}` : reel.hasCheered ? `You cheered ${first}. Tap to remove` : `Cheer ${first}`}
                count={reel.cheerCount}
                selected={reel.hasCheered}
                onPress={doCheer}
              >
                <AnimatedIcon preset="cheer" size={28} playKey={cheerPlay} color={reel.hasCheered ? TONE.move.ink : '#FFFFFF'} />
              </RailButton>
            )}
            {reel.allowComments ? (
              <RailButton label={`Comments, ${reel.commentCount}`} count={reel.commentCount} onPress={() => onSheet('comments', reel)}>
                <Glyph name="comment" size={27} />
              </RailButton>
            ) : null}
            {review ? null : (
              <RailButton label={reel.isSaved ? 'Saved. Choose collections or remove' : 'Save'} selected={reel.isSaved} onPress={openSave}>
                <Icon name="bookmark" size={27} color="#FFFFFF" filled={reel.isSaved} />
              </RailButton>
            )}
            <RailButton label="Send in a chat" onPress={() => onSheet('send', reel)}>
              <Glyph name="send" size={26} />
            </RailButton>
            <RailButton label="More options" onPress={() => onSheet('more', reel)}>
              <Glyph name="more" size={24} />
            </RailButton>
          </View>
        </>
      )}

      <View pointerEvents="none" style={[styles.track, { bottom: bottomInset + 6 }]}>
        <Animated.View style={[styles.fill, barStyle]} />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigPlay: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(14,15,18,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
  },
  spark: {
    position: 'absolute',
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: LIKED,
  },
  failed: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 32,
    backgroundColor: 'rgba(0,0,0,0.72)',
  },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  info: { position: 'absolute', left: 16, right: 84, gap: 8 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 32,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  state: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    alignSelf: 'stretch',
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 4,
    borderRadius: 16,
    backgroundColor: 'rgba(14,15,18,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  railCol: { position: 'absolute', right: 10, alignItems: 'center', gap: 12 },
  rail: { minWidth: 56, alignItems: 'center', gap: 2 },
  railIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  railCount: {
    fontFamily: font.family.metric,
    fontSize: 13,
    lineHeight: 17,
    color: '#F4F8FC',
    fontVariant: ['tabular-nums'],
  },
  track: {
    position: 'absolute',
    left: 16,
    right: 16,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  fill: { height: 2, backgroundColor: 'rgba(255,255,255,0.88)' },
});
