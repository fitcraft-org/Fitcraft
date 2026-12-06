import type { Visibility } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { CardWell } from '@/components/frost/CardParts';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { QuietAction } from '@/components/record/Parts';
import { fitRoute, routePoints } from '@/components/route-photo/geometry';
import { Enter, Text } from '@/components/ui';
import type { AttachedRoutePhoto } from '@/features/record/routePhotoDraft';
import { useTheme } from '@/theme';

const INK = { title: '#EEF3F9', body: '#C8D3E0', muted: '#A9B6C6' } as const;
/** The preview is the photo's shape (4:5). */
const PREVIEW_W = 76;
const PREVIEW_H = 95;

/** Room for the route in the sketch; the distance sits beneath it, as on the photo. */
const SKETCH_ROUTE_H = 64;

/** A small preview of the photo before one is made: the route as it will be drawn, on the dark card, with the distance. */
function RouteSketch({ polyline, distance }: { polyline: string | null; distance: { value: string; unit?: string } | null }) {
  const t = useTheme();
  const inner = PREVIEW_W - 2;
  const d = useMemo(() => fitRoute(routePoints(polyline), { x: 0, y: 0, width: inner, height: SKETCH_ROUTE_H }, 11)?.d ?? null, [polyline, inner]);
  return (
    <View style={[styles.preview, { alignItems: 'center' }]} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {d ? (
        <Svg width={inner} height={SKETCH_ROUTE_H} style={{ marginTop: 4 }}>
          <Path d={d} stroke={TONE.move.ink} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      ) : null}
      {distance ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 2 }}>
          <Text style={{ fontFamily: t.font.family.dot, fontSize: 14, lineHeight: 18, color: '#F4F8FC', fontVariant: ['tabular-nums'] }}>{distance.value}</Text>
          {distance.unit ? <Text style={{ fontFamily: t.font.family.medium, fontSize: 13, lineHeight: 18, color: INK.muted }}>{distance.unit}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The save screen's one highlighted card: make a photo with the route before
 * saving. Without a photo it offers Create photo beside a sketch of the
 * route; with one it shows the photo, says where it will go, and offers
 * Change and Remove. If the activity changed after the photo was made (a new
 * name, sport or more recording), it says so and offers Update photo.
 */
export function RoutePhotoCard({
  polyline,
  distance,
  photo,
  stale,
  visibility,
  onCreate,
  onRemove,
}: {
  /** The privacy-trimmed route, for the sketch. */
  polyline: string | null;
  /** The distance in the member's units ("5.95" "km"), shown under the sketch. */
  distance: { value: string; unit?: string } | null;
  photo: AttachedRoutePhoto | null;
  /** Why the photo no longer matches the activity, or null. */
  stale: string | null;
  visibility: Visibility;
  onCreate: () => void;
  onRemove: () => void;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const line = !photo
    ? 'Put your route and stats on a photo. Share it, or post it with this activity.'
    : stale
      ? stale
      : visibility === 'only_me'
        ? 'Posts with this activity when you save, seen only by you'
        : 'Posts to your feed with this activity when you save';

  return (
    <GlassCard level="card" tone="move" radius={26} style={{ padding: 18, gap: photo ? 6 : 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 16 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 12 }}>
          <CardWell icon="camera" tone="move" size={44} />
          <View style={{ gap: 4 }} accessibilityLiveRegion="polite">
            <Text accessibilityRole="header" style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>
              Photo with your route
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
              {photo && stale ? (
                <View style={{ paddingTop: 2 }}>
                  <Icon name="info" size={15} color={INK.muted} />
                </View>
              ) : null}
              <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: photo && stale ? INK.body : INK.muted }}>{line}</Text>
            </View>
          </View>
        </View>
        <Enter key={photo?.uri ?? 'sketch'}>
          {photo ? (
            <Image source={{ uri: photo.uri }} style={styles.preview} contentFit="cover" transition={reduce ? 0 : 200} accessible accessibilityRole="image" accessibilityLabel="Your route photo" />
          ) : (
            <RouteSketch polyline={polyline} distance={distance} />
          )}
        </Enter>
      </View>
      {photo ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: -14, marginBottom: -6 }}>
          <QuietAction label={stale ? 'Update photo' : 'Change'} accessibilityLabel={stale ? 'Update the photo' : 'Change the photo'} onPress={onCreate} />
          <QuietAction label="Remove" accessibilityLabel="Remove the photo" onPress={onRemove} />
        </View>
      ) : (
        <NeuButton label="Create photo" icon="camera" accessibilityHint="Opens the photo maker with this route and your numbers" onPress={onCreate} />
      )}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  preview: { width: PREVIEW_W, height: PREVIEW_H, borderRadius: 14, overflow: 'hidden', backgroundColor: '#121822', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
});
