import type { Activity } from '@fitcraft/shared';
import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { ACCENT, NeuButton } from '@/components/frost/Matte';
import { StreetMap, type MapStatus, type StreetMapHandle } from '@/components/map/StreetMap';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useUnits } from '@/features/me/queries';
import { useRoutes } from '@/features/routes/queries';
import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';
import { formatDistance, formatElevation, sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

interface Source {
  title: string;
  polyline: string | null;
  distanceM: number;
  climbM: number | null;
  sub: string | null;
}

/**
 * 3D replay: the camera flies along your route over real terrain (AWS Terrain
 * Tiles), and the part covered lights up. With Reduce Motion it is a still 3D
 * view you can turn by hand. Opened with `?activity=` or `?route=`.
 */
export default function Replay() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const units = useUnits();
  const reduce = useReducedMotion();
  const { activity, route } = useLocalSearchParams<{ activity?: string; route?: string }>();
  const act = useQuery({ queryKey: qk.activity(activity ?? ''), queryFn: () => api.get<Activity>(`/activities/${activity}`), enabled: !!activity });
  const routes = useRoutes();
  const saved = route ? (routes.data?.find((r) => r.id === route) ?? null) : null;
  const map = useRef<StreetMapHandle>(null);
  const [status, setStatus] = useState<MapStatus>('loading');
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);

  const src: Source | null = activity
    ? act.data
      ? { title: act.data.title, polyline: act.data.polyline, distanceM: act.data.distanceM, climbM: act.data.elevationGainM ?? null, sub: sportLabel(act.data.sport) }
      : null
    : saved
      ? { title: saved.name, polyline: saved.polyline, distanceM: saved.distanceM, climbM: saved.climbM, sub: saved.source === 'planned' ? 'Planned route' : 'Saved route' }
      : null;
  const loading = activity ? act.isLoading : routes.isLoading;
  const error = activity ? act.error : routes.error;
  // A calm pace: about 3.5 s a kilometre, between 18 s and a minute.
  const durationMs = Math.round(Math.min(60_000, Math.max(18_000, ((src?.distanceM ?? 0) / 1000) * 3500)));

  // Once the map is ready: fly the route, or with Reduce Motion show a still 3D view.
  const hasLine = !!src?.polyline;
  useEffect(() => {
    if (status !== 'ready' || !hasLine) return;
    if (reduce) map.current?.replay('still');
    else map.current?.replay('play', { durationMs });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the map first becomes ready
  }, [status, hasLine]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/routes'));
  const header = (
    <>
      <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0.85), canvasFade('base', 0)]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 90 }} />
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 10, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <LiquidButton icon="close" accessibilityLabel="Close the replay" onPress={close} />
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          <LiquidGlass radius={22} style={{ height: 44, justifyContent: 'center', paddingHorizontal: 18 }}>
            <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              3D replay
            </Text>
          </LiquidGlass>
        </View>
        <View style={{ width: 44 }} />
      </View>
    </>
  );

  if (!src || !src.polyline) {
    return (
      <View style={{ flex: 1, backgroundColor: canvasBase('base'), paddingTop: insets.top + 80, paddingHorizontal: 20 }}>
        {loading ? (
          <SkeletonOut style={{ gap: 16, paddingTop: 40 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading the route">
            <Skeleton height={320} radius={28} />
            <Skeleton width="60%" height={24} />
          </SkeletonOut>
        ) : error ? (
          <ErrorState error={error} onRetry={() => void (activity ? act.refetch() : routes.refetch())} title="Couldn't load this route" />
        ) : src ? (
          <EmptyState icon="eyeOff" title="This route's map is hidden" body="There's no route to replay for this activity." action={{ label: 'Close', onPress: close }} />
        ) : (
          <EmptyState icon="navigation" title="Route not found" body="It may have been deleted." action={{ label: 'Close', onPress: close }} />
        )}
        {header}
      </View>
    );
  }

  const facts = [formatDistance(src.distanceM, units, { decimals: 1 }), src.climbM != null ? `${formatElevation(src.climbM, units)} climb` : null, src.sub].filter(Boolean).join(' · ');
  const panel = reduce ? 150 : 196;

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <StreetMap
        ref={map}
        bare
        interactive
        rotate
        terrain
        camera="fit"
        polyline={src.polyline}
        padding={{ top: insets.top + 70, right: 24, bottom: panel + insets.bottom, left: 24 }}
        credits={['terrain']}
        creditsPosition={{ right: 10, top: insets.top + 62 }}
        onStatus={setStatus}
        onReplay={(e) => {
          setProgress(e.progress);
          setPlaying(e.playing && !e.done);
          if (e.playing) setStarted(true);
        }}
        style={{ flex: 1 }}
        accessibilityLabel={`3D map of ${src.title}`}
      />
      {header}

      {/* The panel rises in under the 3D map (instant with Reduce Motion); the map itself stays still. */}
      <Enter style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: canvasBase('base'), borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.06)', paddingTop: 20, paddingHorizontal: 20, paddingBottom: insets.bottom + 14, gap: 14 }}>
        <View style={{ gap: 3 }}>
          <Text numberOfLines={1} style={{ fontSize: 20, lineHeight: 26, fontFamily: t.font.family.semibold, color: INK.title }}>
            {src.title}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.muted }}>
            {facts}
          </Text>
        </View>
        {status === 'failed' ? (
          <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta }}>3D needs a connection for the map and terrain. This is your route as a drawing.</Text>
        ) : reduce ? (
          <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta }}>A still 3D view, because Reduce Motion is on. Drag to look around; pinch to zoom.</Text>
        ) : (
          <>
            <View accessible accessibilityRole="progressbar" accessibilityLabel="Replay progress" accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }} style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
              <View style={{ height: 4, width: `${Math.round(progress * 1000) / 10}%`, backgroundColor: ACCENT.ink }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <NeuButton
                label={playing ? 'Pause' : progress >= 1 ? 'Play again' : started ? 'Resume' : 'Play'}
                icon={playing ? 'pause' : 'play'}
                wellIcon
                height={50}
                disabled={status !== 'ready'}
                style={{ flex: 1 }}
                onPress={() => map.current?.replay(playing ? 'pause' : 'play', { durationMs })}
              />
              <NeuButton label="Start over" icon="refresh" height={50} disabled={status !== 'ready' || progress === 0} onPress={() => map.current?.replay('reset')} />
            </View>
          </>
        )}
      </Enter>
    </View>
  );
}
