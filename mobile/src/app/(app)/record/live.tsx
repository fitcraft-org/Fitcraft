import { decodePolyline } from '@fitcraft/geo';
import { useKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuSegment } from '@/components/frost/Matte';
import { toLngLat, type LngLat } from '@/components/map/mapHtml';
import { StreetMap, type MapStatus, type StreetMapHandle } from '@/components/map/StreetMap';
import { GpsDetails } from '@/components/record/GpsDetails';
import { GpsPill, HAIRLINE, LeadMetric, MetricRow, RecordControls, StateLine, type Metric } from '@/components/record/Parts';
import { ActionMenu, PressableScale, Text } from '@/components/ui';
import { useBle } from '@/features/devices/ble';
import { stopLive, useLiveShare } from '@/features/live/queries';
import { useMeData, useUnits } from '@/features/me/queries';
import { recEvent } from '@/features/record/diagnostics';
import { discardRecording, pauseRecording, resumeRecording, startLocationSource } from '@/features/record/engine';
import { recordingDb, type StoredPoint } from '@/features/record/recordingDb';
import { useLiveRecording, type GpsQuality } from '@/features/record/useLiveRecording';
import { useFollowedRoute } from '@/features/routes/follow';
import { makeGuide, offRouteHaptic, type Guidance } from '@/features/routes/guidance';
import { distanceUnit, distanceValue, formatDistance, formatDuration, formatElevation, formatPace, formatSpeed, splitLengthM, sportLabel, usesSpeed } from '@/lib/format';
import { useTheme } from '@/theme';

/** What to do about the signal, said only when there is none. */
const GPS_HELP: Partial<Record<GpsQuality, string>> = {
  searching: 'Looking for satellites. Open sky helps. Your time is already counting.',
  lost: 'Open sky helps. Your route picks up again when the signal returns.',
};

type Mode = 'map' | 'stats';

/** "5:32 /km" as the number and its unit. */
function split2(formatted: string): { value: string; unit?: string } {
  const [value, unit] = formatted.split(' ');
  return { value: value && value !== '—' ? value : '—', unit };
}

/**
 * Live GPS recording, map first: the street map fills the screen and follows
 * you; a compact header says the sport, whether it's recording and how good
 * the GPS is; a glass panel at the foot holds the distance and three numbers
 * that go with it, above lock, pause and finish. Stats switches to big numbers
 * for a glance mid-run. The map is only a view on the recording: if it can't
 * load, your position and route are still drawn and the recording goes on.
 */
export default function LiveRecording() {
  const ble = useBle();
  useKeepAwake();
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const units = useUnits();

  const followed = useFollowedRoute();
  const guideCoords = useMemo<LngLat[] | null>(() => {
    if (!followed) return null;
    try {
      const c = toLngLat(decodePolyline(followed.polyline));
      return c.length > 1 ? c : null;
    } catch {
      return null;
    }
  }, [followed]);
  const [guide] = useState(() => (guideCoords ? makeGuide(guideCoords) : null));
  const [guidance, setGuidance] = useState<Guidance | null>(null);

  // Every new fix (whoever stored it) moves your place on the route you're following.
  const onPoints = useCallback(
    (added: StoredPoint[]) => {
      if (!guide) return;
      for (const p of added.slice(-5)) {
        const r = guide.update([p.lng, p.lat], p.acc, p.t);
        if (r) {
          setGuidance(r.guidance);
          if (r.buzz) offRouteHaptic();
        }
      }
    },
    [guide],
  );
  const { row, stats, refreshRow } = useLiveRecording(units, onPoints);
  const me = useMeData();
  // Followers and club-mates see you moving now, unless you've switched that off.
  useLiveShare(
    row ? { sport: row.sport, startedAt: row.started_at, movingSeconds: stats.summary?.movingSeconds ?? 0, distanceM: stats.summary?.distanceM ?? 0, recording: row.state === 'recording' } : null,
    me.shareLive,
  );
  const [menu, setMenu] = useState(false);
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);

  // The map is a view on the recording, never part of it.
  const map = useRef<StreetMapHandle>(null);
  const [mode, setMode] = useState<Mode>('map');
  const [moved, setMoved] = useState(false);
  const [headingUp, setHeadingUp] = useState(false);
  const [heading, setHeading] = useState<number | null>(null);
  const [mapStatus, setMapStatus] = useState<MapStatus | null>(null);
  const [mapProblem, setMapProblem] = useState<string | null>(null);
  const [headerH, setHeaderH] = useState(insets.top + 110);
  const [footH, setFootH] = useState(360);
  // Before the first fix, the map opens where the phone last knew you were, so it never waits on a blank view.
  const [lastKnown, setLastKnown] = useState<LngLat | null>(null);
  const hasFix = !!stats.last;
  useEffect(() => {
    if (hasFix) return;
    let alive = true;
    void Location.getLastKnownPositionAsync()
      .then((l) => {
        if (alive && l) setLastKnown([l.coords.longitude, l.coords.latitude]);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  // Heading-up: the compass turns the map (only when asked; it costs battery).
  useEffect(() => {
    if (!headingUp || Platform.OS === 'web') return;
    let alive = true;
    let sub: Location.LocationSubscription | null = null;
    let last = -999;
    let at = 0;
    void Location.watchHeadingAsync((h) => {
      const d = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
      const now = Date.now();
      if (Math.abs(((d - last + 540) % 360) - 180) < 4 || now - at < 500) return;
      last = d;
      at = now;
      if (alive) setHeading(d);
    })
      .then((s) => {
        if (alive) sub = s;
        else s.remove();
      })
      .catch(() => {
        if (alive) setHeadingUp(false);
      });
    return () => {
      alive = false;
      sub?.remove();
    };
  }, [headingUp]);

  // After a relaunch, make sure the GPS source is running again.
  useEffect(() => {
    if (row?.kind === 'indoor') return;
    if (row?.state === 'recording') {
      void startLocationSource().then((m) => {
        if (!m) setSourceError("GPS couldn't restart. Check location permission.");
        else {
          recordingDb.setMode(row.id, m);
          refreshRow();
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on mount
  }, []);

  useEffect(() => {
    if (!row) router.replace('/record');
    else if (row.kind === 'indoor') router.replace('/record/indoor');
  }, [row, router]);

  // The clear area between header and panel; the follow camera keeps you in its middle.
  const mapPadding = useMemo(() => ({ top: headerH + 8, right: 16, bottom: footH + 8, left: 16 }), [headerH, footH]);

  const onMapProblem = useCallback((why: string, fatal: boolean) => {
    setMapProblem(why);
    recEvent(fatal ? `Map couldn't load: ${why}` : `Map: ${why}`, true);
  }, []);

  if (!row || row.kind === 'indoor') return null;

  const paused = row.state === 'paused';
  const s = stats.summary;
  const speedSport = usesSpeed(row.sport);
  const current = speedSport ? formatSpeed(stats.currentSpeedMps, units) : formatPace(stats.currentSpeedMps > 0 ? 1000 / stats.currentSpeedMps : null, units);
  const average = s ? (speedSport ? formatSpeed(s.avgSpeedMps, units) : formatPace(s.avgSpeedMps > 0 ? 1000 / s.avgSpeedMps : null, units)) : '—';

  const togglePause = async () => {
    setBusy(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    if (paused) {
      const m = await resumeRecording(row.id);
      setSourceError(m ? null : "GPS couldn't restart. Check location permission.");
    } else {
      await pauseRecording(row.id);
    }
    refreshRow();
    setBusy(false);
  };

  const finish = async () => {
    if (!paused) await pauseRecording(row.id);
    stopLive();
    refreshRow();
    router.replace('/record/save');
  };

  const discard = () =>
    Alert.alert('Discard this recording?', 'Your GPS track will be deleted from this phone. This cannot be undone.', [
      { text: 'Keep recording', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          stopLive();
          void discardRecording(row.id).then(() => router.replace('/record'));
        },
      },
    ]);

  const live = !paused && !stats.autoPaused;
  const pace = stats.autoPaused || paused ? { value: '—', unit: split2(current).unit } : split2(current);
  const avg = split2(average);
  const splitPace = stats.currentSplit && stats.currentSplit.distanceM > 0 ? split2(formatPace(stats.currentSplit.paceSecPerKm, units)).value : '—';
  const hr = ble.connected && ble.reading.heartRate && !ble.stale ? ble.reading.heartRate : null;
  const gpsHelp = paused ? undefined : GPS_HELP[stats.gps];
  const onMap = mode === 'map';
  const distance = s ? distanceValue(s.distanceM, units) : distanceValue(0, units);
  const here: LngLat | null = stats.last ? [stats.last.lng, stats.last.lat] : null;

  // The route you're following, in one line: what's left, or how far off it you are.
  const routeLine = !followed || !guideCoords ? null : guidance ? (guidance.off ? { text: `Off your route · ${formatElevation(guidance.offM, units)} away`, warn: true } : guidance.remainingM < 40 ? { text: `${followed.name} · route finished`, warn: false } : { text: `${formatDistance(guidance.remainingM, units, { decimals: 1 })} to go · ${followed.name}`, warn: false }) : { text: `Following ${followed.name} · ${formatDistance(followed.distanceM, units, { decimals: 1 })}`, warn: false };

  const state = paused ? { icon: 'pause' as const, text: 'Paused' } : stats.autoPaused ? { icon: 'pause' as const, text: 'Auto-paused, not moving' } : { icon: 'record' as const, text: 'Recording' };
  const secondary: Metric[] = [
    { label: 'Time', value: formatDuration(stats.elapsedMs / 1000) },
    { label: speedSport ? 'Speed' : 'Pace', value: pace.value, unit: pace.unit },
    { label: speedSport ? 'Avg speed' : 'Avg pace', value: avg.value, unit: avg.unit },
  ];
  const facts = (
    <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', columnGap: 18, rowGap: 4 }}>
      <View accessible accessibilityLabel={`Split ${stats.currentSplit?.index ?? 1}: ${splitPace === '—' ? 'no pace yet' : splitPace}`}>
        <StateLine icon="timer" text={`Split ${stats.currentSplit?.index ?? 1} · ${splitPace}`} />
      </View>
      {hr && ble.connected ? (
        <View accessible accessibilityLabel={`Heart rate ${hr} beats per minute from ${ble.connected.name}`} style={{ flexShrink: 1 }}>
          <StateLine icon="heart" text={`${hr} bpm · ${ble.connected.name}`} />
        </View>
      ) : null}
    </View>
  );

  const switchTo = (v: Mode) => {
    setMode(v);
    if (v === 'map' && moved) {
      map.current?.recenter();
      setMoved(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      {/* The map fills the screen behind everything; its padding keeps you in the clear area between header and panel. */}
      <View style={StyleSheet.absoluteFill} pointerEvents={onMap && !locked ? 'auto' : 'none'}>
        <StreetMap
          ref={map}
          bare
          polyline={s?.polyline ?? null}
          camera="follow"
          here={here}
          hereAccuracyM={stats.last?.acc ?? null}
          center={lastKnown}
          guide={guideCoords}
          markEveryM={splitLengthM(units)}
          headingDeg={headingUp ? heading : null}
          throttleMs={1000}
          interactive={onMap && !locked}
          onUserMove={() => setMoved(true)}
          onStatus={setMapStatus}
          onProblem={onMapProblem}
          padding={mapPadding}
          style={{ flex: 1 }}
          emptyText={paused ? 'Your route shows here once GPS has a fix' : 'Finding your location…'}
          accessibilityLabel={guideCoords ? 'Map of your route so far and the route you are following' : 'Map of your route so far'}
          creditsPosition={{ left: 12, bottom: footH + 10 }}
        />
      </View>

      {/* Stats: the big numbers over the map, for a glance mid-run. The map stays loaded underneath. */}
      {onMap ? null : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: canvasBase('base') }]}>
          <Canvas scene="base" />
          <View pointerEvents="none" style={{ flex: 1, paddingTop: headerH + 8, paddingBottom: footH + 8, paddingHorizontal: 20, justifyContent: 'center', gap: 30 }}>
            <LeadMetric label="Distance" value={distance} unit={distanceUnit(units)} note={gpsHelp} dim={!live} />
            <MetricRow items={secondary} />
            {facts}
          </View>
        </View>
      )}

      <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0.94), canvasFade('base', 0.7), canvasFade('base', 0)]} locations={[0, 0.6, 1]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: headerH + 36 }} />

      {/* Header: the sport, its state and the GPS. While locked nothing up here takes a touch. */}
      <View
        onLayout={(e: LayoutChangeEvent) => setHeaderH(Math.round(e.nativeEvent.layout.height))}
        pointerEvents={locked ? 'none' : 'box-none'}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 8, gap: 10 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }} accessibilityLiveRegion="polite">
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontSize: 22, lineHeight: 28, fontFamily: t.font.family.semibold, color: INK.title }}>
              {sportLabel(row.sport)}
            </Text>
            <StateLine strong icon={state.icon} text={state.text} />
          </View>
          <LiquidButton icon="more" accessibilityLabel="Recording options" disabled={locked} onPress={() => setMenu(true)} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <GpsPill quality={stats.gps} accuracyM={stats.lastAccuracyM} onOpen={() => setDetails(true)} />
          <View style={{ width: 148 }}>
            <NeuSegment
              height={38}
              accessibilityLabel="Show the map or big numbers"
              options={[
                { key: 'map', label: 'Map' },
                { key: 'stats', label: 'Stats' },
              ]}
              value={mode}
              onChange={switchTo}
            />
          </View>
        </View>
        {row.mode === 'foreground' || sourceError || locked ? (
          <View style={{ gap: 2 }} accessibilityLiveRegion="polite">
            {sourceError ? (
              <PressableScale accessibilityRole="button" accessibilityLabel={`${sourceError} Opens GPS details`} onPress={() => setDetails(true)} haptic="light">
                <StateLine icon="alert" text={sourceError} warn />
              </PressableScale>
            ) : null}
            {row.mode === 'foreground' && !sourceError ? (
              <PressableScale accessibilityRole="button" accessibilityLabel="Records only while FitCraft is open. Opens GPS details" onPress={() => setDetails(true)} haptic="light">
                <StateLine icon="alert" text="Records only while FitCraft is open" warn />
              </PressableScale>
            ) : null}
            {locked ? <StateLine icon="lock" text="Screen locked" /> : null}
          </View>
        ) : null}
      </View>

      {/* Map controls sit just above the panel, on the right. */}
      {onMap && !locked ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', right: 16, bottom: footH + 14, gap: 10, alignItems: 'flex-end' }}>
          {Platform.OS === 'web' ? null : (
            <LiquidButton
              icon="compass"
              variant="clear"
              tone={headingUp ? 'move' : undefined}
              accessibilityLabel={headingUp ? 'Heading up. Switch to north up' : 'North up. Switch to heading up'}
              onPress={() => {
                setHeadingUp((h) => !h);
                setHeading(null);
              }}
            />
          )}
          {moved ? (
            <LiquidButton
              icon="target"
              variant="clear"
              accessibilityLabel="Follow me again"
              onPress={() => {
                map.current?.recenter();
                setMoved(false);
              }}
            />
          ) : null}
        </View>
      ) : null}

      {/* The foot: the stats panel (on the map) and the controls. */}
      <View onLayout={(e: LayoutChangeEvent) => setFootH(Math.round(e.nativeEvent.layout.height))} pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
        <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0), canvasFade('base', 0.82), canvasFade('base', 0.97)]} locations={[0, 0.3, 1]} style={StyleSheet.absoluteFill} />
        {onMap ? (
          <View pointerEvents={locked ? 'none' : 'auto'} style={{ paddingHorizontal: 14 }}>
            <GlassCard level="hero" radius={28} style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 14, gap: 12 }}>
              {routeLine ? (
                <View accessibilityLiveRegion="polite">
                  <StateLine center icon="navigation" text={routeLine.text} warn={routeLine.warn} />
                </View>
              ) : null}
              <View accessible accessibilityLabel={`Distance ${distance} ${distanceUnit(units)}${gpsHelp ? `. ${gpsHelp}` : ''}`} style={{ alignItems: 'center' }}>
                <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.muted }}>Distance</Text>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: t.font.family.dot, fontSize: 54, lineHeight: 62, color: live ? INK.title : INK.meta, fontVariant: ['tabular-nums'] }}>
                    {distance}
                  </Text>
                  <Text style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.muted }}>{distanceUnit(units)}</Text>
                </View>
                {gpsHelp ? <Text style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted, textAlign: 'center' }}>{gpsHelp}</Text> : null}
              </View>
              <View style={{ height: 1, backgroundColor: HAIRLINE }} />
              <MetricRow items={secondary} />
              {facts}
            </GlassCard>
          </View>
        ) : null}
        <RecordControls
          compact={onMap}
          noun="recording"
          paused={paused}
          busy={busy}
          locked={locked}
          live={live}
          note="Pause to finish or discard."
          onLock={() => setLocked(true)}
          onUnlock={() => setLocked(false)}
          onToggle={() => void togglePause()}
          onFinish={() => void finish()}
          onDiscard={discard}
        />
      </View>

      <GpsDetails visible={details} onClose={() => setDetails(false)} mapStatus={mapStatus} mapProblem={mapProblem} />
      <ActionMenu
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: 'Minimise (keeps recording)', icon: 'chevronDown', onPress: () => router.replace('/record') },
          // iOS can't open one sheet while the menu's is still closing.
          { label: 'GPS details', icon: 'navigation', onPress: () => setTimeout(() => setDetails(true), Platform.OS === 'ios' ? 450 : 0) },
          { label: 'Discard recording', icon: 'trash', destructive: true, onPress: discard },
        ]}
      />
    </View>
  );
}
