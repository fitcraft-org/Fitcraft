import type { Reel, ReelExploreState, ReelStats, Units } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, Pill } from '@/components/activity/Parts';
import { TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { PressableScale, Skeleton, Text } from '@/components/ui';
import { firstName, reelLabel, reelLength, statsLine } from '@/features/reels/format';

/** The dark block under a poster while it loads (or when there is none). */
export const TILE = '#16171B';

/** "0:42" in Sora on a dark chip, readable on any poster. */
export function DurationChip({ seconds, style }: { seconds: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.chip, style]} accessible={false}>
      <Text style={styles.chipText}>{reelLength(seconds)}</Text>
    </View>
  );
}

/** A small sage tick: the stats on this reel were checked (GPS or a device, no proof flags). */
export function CheckedMark({ size = 22 }: { size?: number }) {
  return (
    <View style={[styles.check, { width: size, height: size, borderRadius: size / 2 }]} accessible={false}>
      <Icon name="check" size={Math.round(size * 0.58)} color={TONE.reward.ink} />
    </View>
  );
}

/** A round play mark for posters in the Feed and on profiles. */
export function PlayMark({ size = 56 }: { size?: number }) {
  return (
    <View style={[styles.play, { width: size, height: size, borderRadius: size / 2 }]} accessible={false}>
      <Icon name="play" size={Math.round(size * 0.42)} color="#F4F8FC" filled />
    </View>
  );
}

/** "✓ Run · 5.2 km · 28:14 · checks passed": the proof line on a reel. */
export function StatsText({ stats, units, size = 14, color = INK.body, lines = 1 }: { stats: ReelStats; units: Units; size?: number; color?: string; lines?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
      {stats.checksPassed ? <Icon name="check" size={size + 1} color={TONE.reward.ink} /> : <Icon name="move" size={size} color={color} />}
      <Text numberOfLines={lines} style={{ flexShrink: 1, fontFamily: font.family.meta, fontSize: size, lineHeight: Math.round(size * 1.35), color, fontVariant: ['tabular-nums'] }}>
        {statsLine(stats, units)}
        {stats.checksPassed ? ' · checks passed' : ''}
      </Text>
    </View>
  );
}

/**
 * One reel in the Explore grid: its poster at 9:16 (4:5 in the one-column
 * Simple grid), the length in Sora, the creator's first name and a tick when
 * the stats were checked.
 */
export const ReelTile = memo(function ReelTile({ reel, width, aspect = 9 / 16, units, onPress }: { reel: Reel; width: number; aspect?: number; units: Units; onPress: () => void }) {
  const height = Math.round(width / aspect);
  const big = aspect > 0.7;
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={reelLabel(reel, units)} accessibilityHint="Plays the reel" onPress={onPress} haptic="light" scaleTo={0.97} style={{ width }}>
      <View style={[styles.tile, { width, height }]}>
        {reel.video.posterUrl ? <Image source={{ uri: reel.video.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={reel.id} accessibilityIgnoresInvertColors /> : null}
        <LinearGradient pointerEvents="none" colors={['rgba(10,11,14,0)', 'rgba(10,11,14,0.72)']} locations={[0.55, 1]} style={StyleSheet.absoluteFill} />
        <View style={styles.tileTop} pointerEvents="none">
          {reel.isDemo ? <Pill label="Sample" onPhoto /> : <View />}
          {reel.stats?.checksPassed ? <CheckedMark /> : null}
        </View>
        <View style={[styles.tileBottom, big ? { left: 16, right: 16, bottom: 14 } : null]} pointerEvents="none">
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: font.family.medium, fontSize: big ? 16 : 14, lineHeight: big ? 21 : 19, color: '#F4F8FC' }}>
            {firstName(reel.author.displayName)}
          </Text>
          <Text style={[styles.chipText, { fontSize: big ? 14 : 13 }]}>{reelLength(reel.video.durationSeconds)}</Text>
        </View>
      </View>
      {big && reel.caption ? (
        <Text numberOfLines={2} style={{ marginTop: 10, marginHorizontal: 2, fontFamily: font.family.regular, fontSize: 15, lineHeight: 21, color: INK.body }}>
          {reel.caption}
        </Text>
      ) : null}
    </PressableScale>
  );
});

/** Short words for your own reel's Explore state on a small tile (the player says it in full). */
export const REEL_STATE_SHORT: Record<Exclude<ReelExploreState, 'approved'>, { text: string; label: string }> = {
  pending: { text: 'In review', label: 'Followers can see it now. It joins Explore after a quick check' },
  held: { text: 'Not in Explore', label: 'Not shown in Explore' },
};

/** The bottom line of your own reel's profile tile while it is not in Explore: in review, or held. */
export function ReelStateBand({ state }: { state: ReelExploreState | null }) {
  if (!state || state === 'approved') return null;
  const s = REEL_STATE_SHORT[state];
  return (
    <View pointerEvents="none" style={styles.band} accessible={false}>
      <Icon name={state === 'held' ? 'eyeOff' : 'clock'} size={12} color={state === 'held' ? '#FF7A45' : '#F4F8FC'} />
      <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.family.medium, fontSize: 13, lineHeight: 17, color: '#F4F8FC' }}>
        {s.text}
      </Text>
    </View>
  );
}

/** Grid rows of reels: two columns, or one larger column in Simple. */
export function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

/** Poster tiles while the reels load. */
export function TileSkeletons({ columns, width, rows = 2 }: { columns: number; width: number; rows?: number }) {
  const aspect = columns === 1 ? 4 / 5 : 9 / 16;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading reels" style={{ gap: 12 }}>
      {Array.from({ length: rows }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 12 }}>
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} width={width} height={Math.round(width / aspect)} radius={22} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { height: 24, paddingHorizontal: 8, borderRadius: 12, justifyContent: 'center', backgroundColor: 'rgba(14,15,18,0.66)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  chipText: { fontFamily: font.family.metric, fontSize: 13, lineHeight: 17, color: '#F4F8FC', fontVariant: ['tabular-nums'] },
  check: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(14,15,18,0.66)', borderWidth: 1, borderColor: 'rgba(163,221,180,0.45)' },
  play: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(14,15,18,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.24)' },
  tile: { borderRadius: 22, overflow: 'hidden', backgroundColor: TILE, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  tileTop: { position: 'absolute', top: 10, left: 10, right: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileBottom: { position: 'absolute', left: 12, right: 12, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  band: { position: 'absolute', left: 6, right: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 4 },
});
