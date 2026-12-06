import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { ACCENT } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Skeleton, Text } from '@/components/ui';
import { reelLength } from '@/features/reels/format';
import { canMakePosters, videoFrames } from '@/lib/media';

const COUNT = 6;

/** Evenly spaced moments of the kept part to offer as covers, away from its very first and last frames. */
export function coverTimes(start: number, end: number): number[] {
  const d = Math.max(0.5, end - start);
  return Array.from({ length: COUNT }, (_, i) => Math.round((start + ((i + 0.5) / COUNT) * d) * 10) / 10);
}

/**
 * Choose the cover: six frames from the part of the video you keep, the
 * chosen one outlined. The web preview can't read frames, so it says the app
 * picks the cover there.
 */
export function CoverPicker({ uri, start, end, value, onChange, width }: { uri: string; start: number; end: number; value: number; onChange: (t: number) => void; width: number }) {
  const [frames, setFrames] = useState<{ key: string; list: VideoThumbnail[] } | null>(null);
  const times = coverTimes(start, end);
  const key = `${uri}|${times.join(',')}`;
  const tile = Math.floor((width - (COUNT - 1) * 8) / COUNT);

  useEffect(() => {
    if (!canMakePosters) return;
    let alive = true;
    void videoFrames(uri, coverTimes(start, end), 220).then((list) => alive && setFrames({ key, list }));
    return () => {
      alive = false;
    };
  }, [uri, start, end, key]);

  if (!canMakePosters) {
    return (
      <View style={{ gap: 8 }}>
        <SectionLabel title="Cover" style={{ marginHorizontal: 2 }} />
        <Text style={{ marginHorizontal: 2, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>The FitCraft app picks a cover frame for you.</Text>
      </View>
    );
  }

  const list = frames?.key === key ? frames.list : null;
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel title="Choose a cover" right={reelLength(Math.max(0, value - start))} style={{ marginHorizontal: 2 }} />
      <View accessibilityRole="radiogroup" accessibilityLabel="Cover frame" style={{ flexDirection: 'row', gap: 8 }}>
        {times.map((t, i) => {
          const on = Math.abs(t - value) < 0.05;
          const frame = list?.[i];
          return (
            <Pressable
              key={t}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`Cover frame at ${reelLength(Math.max(0, t - start))}`}
              onPress={() => onChange(t)}
              style={[styles.frame, { width: tile, height: Math.round(tile * 1.6) }, on ? { borderColor: ACCENT.ink, borderWidth: 2 } : null]}
            >
              {frame ? <Image source={frame} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /> : list ? null : <Skeleton height={Math.round(tile * 1.6)} radius={12} />}
            </Pressable>
          );
        })}
      </View>
      {list && !list.length ? (
        <Text style={{ marginHorizontal: 2, fontFamily: font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>Frames couldn&apos;t be shown here, but the cover is still taken from the moment you choose.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: 12, overflow: 'hidden', backgroundColor: '#16171B', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
});
