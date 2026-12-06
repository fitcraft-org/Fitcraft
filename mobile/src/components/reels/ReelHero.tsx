import type { Reel, Units } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, Pill } from '@/components/activity/Parts';
import { Avatar, PressableScale, Text } from '@/components/ui';
import { useMayAutoplay } from '@/features/explore/prefs';
import { reelLabel } from '@/features/reels/format';
import { IS_WEB, keepInTrim, reelLog, trimOf, useAppActive } from '@/features/reels/playback';

import { DurationChip, StatsText, TILE } from './Parts';

/**
 * The one hero on Explore › Reels: the best recent reel at 4:5. It moves,
 * silently, only when the member's autoplay setting, the connection and
 * Reduce Motion allow it, and only while Explore is on screen; otherwise it
 * shows the poster.
 */
export function ReelHero({ reel, width, units, onPress }: { reel: Reel; width: number; units: Units; onPress: () => void }) {
  const mayAutoplay = useMayAutoplay();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const play = !IS_WEB && mayAutoplay && focused && appActive;
  const height = Math.round(width * 1.25);
  const [firstFrame, setFirstFrame] = useState(false);
  const player = useVideoPlayer(
    play ? { uri: reel.video.url, useCaching: true } : null,
    (p) => {
      p.loop = true;
      p.muted = true;
      p.keepScreenOnWhilePlaying = false;
      p.timeUpdateEventInterval = 0.2;
    },
  );

  useEffect(() => {
    if (play) player.play();
    else player.pause();
  }, [play, player]);

  // Soft trim: only the part the creator kept plays, on a loop.
  const trim = trimOf(reel.video);
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    keepInTrim(player, currentTime, trim);
  });

  const [shownFor, setShownFor] = useState(reel.id);
  if (shownFor !== reel.id) {
    setShownFor(reel.id);
    setFirstFrame(false);
  }

  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={reelLabel(reel, units)} accessibilityHint="Plays the reel with its controls" onPress={onPress} haptic="light" scaleTo={0.985}>
      <View style={[styles.frame, { height }]}>
        {play ? (
          <VideoView
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            nativeControls={false}
            // Android: TextureView follows the rounded frame and scrolls with the list; SurfaceView does neither.
            surfaceType="textureView"
            onFirstFrameRender={() => {
              reelLog(reel.id, 'hero first frame');
              setFirstFrame(true);
            }}
            accessible={false}
          />
        ) : null}
        {reel.video.posterUrl && !(play && firstFrame) ? <Image source={{ uri: reel.video.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : null}
        <LinearGradient pointerEvents="none" colors={['rgba(10,11,14,0)', 'rgba(10,11,14,0.2)', 'rgba(10,11,14,0.86)']} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
        <View style={styles.top} pointerEvents="none">
          {reel.isDemo ? <Pill label="Sample" onPhoto /> : <View />}
          <DurationChip seconds={reel.video.durationSeconds} />
        </View>
        <View style={styles.bottom} pointerEvents="none">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar name={reel.author.displayName} url={reel.author.avatarUrl} size={30} />
            <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.family.medium, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              {reel.author.displayName}
            </Text>
          </View>
          {reel.caption ? (
            <Text numberOfLines={2} style={{ fontFamily: font.family.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.2, color: INK.title }}>
              {reel.caption}
            </Text>
          ) : null}
          {reel.stats ? <StatsText stats={reel.stats} units={units} color={INK.body} /> : null}
        </View>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: 32, overflow: 'hidden', backgroundColor: TILE, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  top: { position: 'absolute', top: 14, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bottom: { position: 'absolute', left: 20, right: 20, bottom: 20, gap: 8 },
});
