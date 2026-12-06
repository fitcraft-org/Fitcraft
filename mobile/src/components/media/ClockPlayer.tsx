import { useEvent, useEventListener } from 'expo';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { INK } from '@/components/activity/Parts';
import { ACCENT, NeuButton } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme';

export const mmss = (s: number) => {
  const v = Math.max(0, Math.floor(s));
  const h = Math.floor(v / 3600);
  const m = Math.floor((v % 3600) / 60);
  const r = String(v % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

export interface ClockChapter {
  title: string;
  atSeconds: number;
}

/**
 * The FitCraft player: a video, play/pause, ±15 s, a scrubber with chapter
 * marks and the chapter list. Time runs on the content's own length: a
 * full-length video follows it; a short clip (a demo loop) repeats as a
 * visual guide while the clock, chapters and resume keep the real time.
 */
export function ClockPlayer({
  videoUrl,
  durationSeconds,
  chapters,
  startAt = 0,
  aspect = 16 / 10,
  posterUrl,
  onTime,
  onPlayingChange,
  onEnd,
}: {
  videoUrl: string;
  durationSeconds: number;
  chapters: ClockChapter[];
  startAt?: number;
  aspect?: number;
  /** Shown until the video first plays, so the frame is never blank while it loads. */
  posterUrl?: string | null;
  onTime?: (seconds: number) => void;
  onPlayingChange?: (playing: boolean, at: number) => void;
  onEnd?: () => void;
}) {
  const t = useTheme();
  const [seeked, setSeeked] = useState(false);
  const [time, setTime] = useState(startAt);
  const [width, setWidth] = useState(1);
  const [played, setPlayed] = useState(false);
  const clock = useRef({ at: startAt, last: 0, ended: false });
  const player = useVideoPlayer(videoUrl, (p) => {
    p.timeUpdateEventInterval = 1;
    p.loop = true;
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const duration = Math.max(1, durationSeconds);
  const fullLength = () => player.duration >= duration * 0.8;

  const tick = (currentTime: number) => {
    const c = clock.current;
    const step = currentTime >= c.last ? currentTime - c.last : currentTime;
    c.last = currentTime;
    if (step > 0 && step < 3) c.at = Math.min(duration, c.at + step);
    setTime(c.at);
    onTime?.(c.at);
    if (c.at >= duration && !c.ended) {
      c.ended = true;
      player.pause();
      onEnd?.();
    }
  };
  const ready = () => {
    if (seeked) return;
    setSeeked(true);
    clock.current.last = player.currentTime;
    if (startAt > 0 && fullLength()) {
      player.seekBy(startAt - player.currentTime);
      clock.current.last = startAt;
    }
  };

  // Resume at the saved moment once the video is ready (seeking earlier is ignored on some phones).
  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'readyToPlay') ready();
  });
  useEventListener(player, 'timeUpdate', ({ currentTime }) => tick(currentTime));
  useEventListener(player, 'playingChange', ({ isPlaying: p }) => {
    if (p) setPlayed(true);
    onPlayingChange?.(p, clock.current.at);
  });

  const toggle = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    if (isPlaying) player.pause();
    else player.play();
  };
  const seek = (s: number) => {
    const to = Math.max(0, Math.min(duration - 1, s));
    clock.current.at = to;
    clock.current.ended = false;
    if (fullLength()) {
      player.seekBy(to - player.currentTime);
      clock.current.last = to;
    }
    setTime(to);
    onTime?.(to);
    void Haptics.selectionAsync().catch(() => undefined);
  };
  const onBar = (e: GestureResponderEvent) => seek((e.nativeEvent.locationX / width) * duration);
  const share = Math.min(1, time / duration);

  return (
    <View style={{ gap: 14 }}>
      <View style={{ borderRadius: 26, overflow: 'hidden', backgroundColor: '#0E0F12', aspectRatio: aspect }}>
        {/* Android: TextureView follows the rounded frame; SurfaceView draws square corners over it. */}
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} surfaceType="textureView" />
        {posterUrl && !played ? <Image source={{ uri: posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : null}
        <Pressable accessibilityRole="button" accessibilityLabel={isPlaying ? 'Pause' : 'Play'} onPress={toggle} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          {!isPlaying ? (
            <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={styles.bigPlay}>
              <Icon name="play" size={28} color={INK.title} filled />
            </Animated.View>
          ) : null}
        </Pressable>
      </View>

      <View style={{ gap: 2 }}>
        <Pressable accessibilityRole="adjustable" accessibilityLabel={`Position ${mmss(time)} of ${mmss(duration)}`} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} onPress={onBar} style={{ height: 44, justifyContent: 'center' }}>
          <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.1)' }}>
            <View style={{ width: `${share * 100}%`, height: 5, borderRadius: 3, backgroundColor: ACCENT.ink }} />
          </View>
          {chapters.map((c) =>
            c.atSeconds > 0 ? <View key={c.atSeconds} pointerEvents="none" style={{ position: 'absolute', left: `${(c.atSeconds / duration) * 100}%`, width: 2, height: 9, top: 17.5, borderRadius: 1, backgroundColor: 'rgba(238,243,249,0.55)' }} /> : null,
          )}
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.muted, fontVariant: ['tabular-nums'] }}>{mmss(time)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <NeuButton round={44} icon="refresh" accessibilityLabel="Back 15 seconds" onPress={() => seek(time - 15)} />
            <NeuButton round={52} icon={isPlaying ? 'pause' : 'play'} accessibilityLabel={isPlaying ? 'Pause' : 'Play'} onPress={toggle} />
            <NeuButton round={44} icon="skip" accessibilityLabel="Forward 15 seconds" onPress={() => seek(time + 15)} />
          </View>
          <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.muted, fontVariant: ['tabular-nums'] }}>{mmss(duration)}</Text>
        </View>
      </View>

      {chapters.length ? (
        <View style={{ marginTop: 6, paddingHorizontal: 2 }}>
          {chapters.map((c, i) => {
            const next = chapters[i + 1]?.atSeconds ?? Infinity;
            const on = time >= c.atSeconds && time < next;
            return (
              <PressableScale key={c.atSeconds} accessibilityRole="button" accessibilityLabel={`${c.title}, at ${mmss(c.atSeconds)}${on ? ', playing now' : ''}`} accessibilityState={{ selected: on }} onPress={() => seek(c.atSeconds)} scaleTo={0.985} style={{ minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderTopColor: 'rgba(255,255,255,0.06)' }}>
                <Text style={{ width: 48, fontSize: 13, fontFamily: t.font.family.meta, color: on ? ACCENT.ink : INK.meta, fontVariant: ['tabular-nums'] }}>{mmss(c.atSeconds)}</Text>
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, lineHeight: 21, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? INK.title : INK.body }}>
                  {c.title}
                </Text>
              </PressableScale>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bigPlay: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,21,25,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
});
