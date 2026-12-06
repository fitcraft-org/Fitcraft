import { decodePolyline } from '@fitcraft/geo';
import { Component, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent, type AccessibilityActionInfo } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { TONE } from '@/components/frost/Matte';
import { SvgRouteMap, type RouteMapProps } from '@/components/RouteMap';
import { useTheme } from '@/theme';

import { distanceMarks } from './geo';
import { LiveFallback } from './LiveFallback';
import { MapCredits, type MapCredit } from './MapCredits';
import { MapFrame, type MapFrameHandle } from './MapFrame';
import { mapHtml, pointAlong, routeCoords, type CameraMode, type LngLat, type MapCommand, type MapPadding } from './mapHtml';

export type { CameraMode, LngLat, MapPadding } from './mapHtml';
export type MapStatus = 'loading' | 'ready' | 'failed';
export type ReplayCommand = 'play' | 'pause' | 'reset' | 'still' | 'overview';
export interface ReplayEvent {
  /** 0–1 along the route. */
  progress: number;
  playing: boolean;
  done: boolean;
}
/** The point under the middle of the map's clear area (where the planner's crosshair sits). */
export interface MapCentre {
  p: LngLat;
  zoom: number;
  /** Metres per screen point there. */
  metresPerPx: number;
  /** The clear area's shorter side, in points. */
  viewPx: number;
}

export interface StreetMapHandle {
  /** Follow you (or fit the route) again after a pan. */
  recenter(): void;
  center(p: LngLat, zoom?: number): void;
  fitTo(points: readonly LngLat[]): void;
  /** The 3D replay: fly the route, pause, start over, or a still 3D view (Reduce Motion). */
  replay(cmd: ReplayCommand, opts?: { durationMs?: number }): void;
  /** The point under the middle of the clear area (inside `padding`); null when the map can't say. */
  getCenter(): Promise<MapCentre | null>;
  /** Move the map so `p` sits in the middle of the clear area (under the planner's crosshair). */
  centerAt(p: LngLat, zoom?: number | null, opts?: { animate?: boolean }): void;
  /** Zoom in (+) or out (−) around the middle of the clear area, at once. */
  zoomBy(delta: number): void;
}

export interface StreetMapProps extends Omit<RouteMapProps, 'height'> {
  /** Fixed height; leave out and pass a flex style to fill the space instead. */
  height?: number;
  /** Live recording: keep the camera on you (same as `camera="follow"`). */
  follow?: boolean;
  /** Pan and zoom (default off, so the page around it scrolls normally). */
  interactive?: boolean;
  /** A "you are here" dot; the map shows it even before there is a route. */
  here?: LngLat | null;
  /** GPS accuracy in metres: a soft ring round the dot. */
  hereAccuracyM?: number | null;
  /** Starting zoom when there is no route to fit. */
  zoom?: number;
  /** Where to start when there is no route and no location yet. */
  center?: LngLat | null;
  /** fit: frame the route; follow: stay on you; free: only moves when told to. */
  camera?: CameraMode;
  /** Route colour; apricot (movement) by default. */
  color?: string;
  /** Draw the route dashed (straight lines that don't follow paths). */
  dashed?: boolean;
  /** A planned route to follow: a quiet dashed line under yours. */
  guide?: readonly LngLat[] | null;
  /** Markers every kilometre (or mile): the unit length in metres. */
  markEveryM?: number | null;
  /** Heading-up: the map turns so this compass bearing points up; null is north-up. */
  headingDeg?: number | null;
  /** Many routes as one warm glow (the personal heatmap). */
  heat?: readonly LngLat[][] | null;
  /** 3D terrain (AWS Terrain Tiles). */
  terrain?: boolean;
  /** Rotate and tilt by hand. */
  rotate?: boolean;
  /** Draggable route-planner points. */
  waypoints?: readonly LngLat[] | null;
  /** Space kept clear for panels over the map, in points. */
  padding?: MapPadding;
  /** The location halo breathes (never while recording, never with Reduce Motion); turn it off when the screen is covered. */
  pulse?: boolean;
  /** Zoom while following you (defaults to `zoom` when it is close in, else 15.5). */
  followZoom?: number;
  /** A calm backdrop: darker, desaturated, labels dimmed (for a map that shows nothing of yours yet). */
  quiet?: boolean;
  /** Batch window for page updates: 1000 while recording (at most one update a second). */
  throttleMs?: number;
  /** Extra sources to credit beyond the map tiles. */
  credits?: MapCredit[];
  /** Where the credits button sits; bottom-right by default. */
  creditsPosition?: { top?: number; bottom?: number; left?: number; right?: number };
  /** Full-bleed: no rounded frame. */
  bare?: boolean;
  radius?: number;
  /** Shown when the map can't load; the drawn route by default. */
  fallback?: ReactNode;
  /** Controls drawn over the map. */
  children?: ReactNode;
  onTap?: (p: LngLat) => void;
  onDragWaypoint?: (i: number, p: LngLat) => void;
  /** You panned away while it was following you. */
  onUserMove?: () => void;
  onReplay?: (e: ReplayEvent) => void;
  onStatus?: (s: MapStatus) => void;
  /** Why the map failed (`fatal`), or what is missing while it works (tiles failing): for diagnostics. */
  onProblem?: (why: string, fatal: boolean) => void;
  /** For screen readers: what the map does, and actions on it (move, zoom, add a point). */
  accessibilityHint?: string;
  accessibilityActions?: readonly AccessibilityActionInfo[];
  onAccessibilityAction?: (e: AccessibilityActionEvent) => void;
  ref?: Ref<StreetMapHandle>;
}

interface PageEvent {
  t: 'tap' | 'drag' | 'moved' | 'replay' | 'elev' | 'center';
  p?: LngLat;
  i?: number;
  f?: number;
  done?: boolean;
  playing?: boolean;
  id?: number;
  z?: number;
  m?: number;
  v?: number;
}

/**
 * Coalesces page updates: the newest value of each kind wins, and they go to
 * the page together, at most once per `throttleMs` (and only once it's ready).
 */
function useBridge(frame: RefObject<MapFrameHandle | null>, ready: boolean, throttleMs: number) {
  const queue = useRef(new Map<string, MapCommand>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef(0);
  const live = useRef(ready);
  const flush = useCallback(() => {
    timer.current = null;
    if (!live.current || queue.current.size === 0) return;
    const cmds = [...queue.current.values()];
    queue.current.clear();
    last.current = Date.now();
    frame.current?.batch(cmds);
  }, [frame]);
  const schedule = useCallback(() => {
    if (!live.current || timer.current) return;
    timer.current = setTimeout(flush, Math.max(16, last.current + throttleMs - Date.now()));
  }, [flush, throttleMs]);
  useEffect(() => {
    live.current = ready;
    if (ready) schedule();
  }, [ready, schedule]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return useCallback(
    (key: string, cmd: MapCommand) => {
      queue.current.set(key, cmd);
      schedule();
    },
    [schedule],
  );
}

/** A map that throws while drawing shows the drawn route instead; recording and the page carry on. */
class MapBoundary extends Component<{ props: StreetMapProps; children: ReactNode }, { error: string | null }> {
  state: { error: string | null } = { error: null };
  static getDerivedStateFromError(e: unknown) {
    return { error: `the map crashed: ${e instanceof Error ? e.message : String(e)}` };
  }
  componentDidCatch(e: unknown) {
    if (__DEV__) console.log('[map]', e instanceof Error ? e.message : String(e));
  }
  render() {
    return this.state.error ? <DrawnFallback {...this.props.props} failed reason={this.state.error} /> : this.props.children;
  }
}

/**
 * A real street map (OpenStreetMap data through OpenFreeMap; MapLibre in a
 * WebView) with your route in apricot, start and finish dots, your location,
 * and whatever the screen asks for: a route to follow, distance markers, a
 * heatmap, 3D terrain, planner points. Falls back to the drawn route when the
 * map can't load (offline), so nothing that depends on it ever stops.
 */
export function StreetMap(props: StreetMapProps) {
  return (
    <MapBoundary props={props}>
      <LiveMap {...props} />
    </MapBoundary>
  );
}

/**
 * What shows without the street map: the screen's own `fallback`, or, on a live
 * map (your position, following you or a route to follow), your position and
 * route drawn on a grid; otherwise the drawn route.
 */
function DrawnFallback({ polyline, points, height, markers = true, accessibilityLabel, style, emptyText, bare, radius, fallback, here, hereAccuracyM, guide, camera, follow, padding, color, failed, reason }: StreetMapProps & { failed?: boolean; reason?: string | null }) {
  const coords = useMemo(() => routeCoords(polyline, points, decodePolyline), [polyline, points]);
  if (fallback !== undefined) return <View style={[{ height, overflow: 'hidden' }, bare ? null : { borderRadius: radius ?? 24 }, style]}>{fallback}</View>;
  if (here || (guide && guide.length > 1) || camera === 'follow' || follow) {
    return (
      <View style={[{ height, overflow: 'hidden' }, bare ? null : { borderRadius: radius ?? 24 }, style]}>
        <LiveFallback
          coords={coords}
          here={here}
          hereAccuracyM={hereAccuracyM}
          guide={guide}
          color={color}
          padding={padding}
          note={failed ? `The street map couldn't load. Your route is still drawn.${reason ? ` (${reason})` : ''}` : null}
          emptyText={emptyText ?? null}
          accessibilityLabel={accessibilityLabel}
        />
      </View>
    );
  }
  return (
    <SvgRouteMap
      polyline={polyline}
      points={points}
      height={height ?? 160}
      markers={markers}
      animate={false}
      accessibilityLabel={accessibilityLabel}
      style={[bare ? { borderRadius: 0, borderWidth: 0 } : null, style]}
      emptyText={emptyText ?? 'The map needs a connection'}
    />
  );
}

function LiveMap(props: StreetMapProps) {
  const {
    polyline,
    points,
    height,
    markers = true,
    accessibilityLabel,
    style,
    at,
    follow = false,
    interactive = false,
    here = null,
    hereAccuracyM = null,
    zoom,
    center = null,
    camera,
    color = TONE.move.ink,
    dashed = false,
    guide = null,
    markEveryM = null,
    headingDeg = null,
    heat = null,
    terrain = false,
    rotate = false,
    waypoints = null,
    padding = 0,
    pulse = false,
    quiet = false,
    followZoom,
    throttleMs = 0,
    credits,
    creditsPosition,
    bare = false,
    radius = 24,
    children,
    accessibilityHint,
    accessibilityActions,
    onAccessibilityAction,
    ref,
  } = props;
  const t = useTheme();
  const reduce = useReducedMotion();
  const coords = useMemo(() => routeCoords(polyline, points, decodePolyline), [polyline, points]);
  const mode: CameraMode = camera ?? (follow ? 'follow' : 'fit');
  const [state, setState] = useState<MapStatus>('loading');
  // The first reason the map gave up, shown small on the fallback so a screenshot says what went wrong.
  const [reason, setReason] = useState<string | null>(null);
  const frame = useRef<MapFrameHandle>(null);
  const send = useBridge(frame, state === 'ready', throttleMs);
  // Answers to getCenter, by request id; a page that doesn't answer in time gives null.
  const asks = useRef(new Map<number, (c: MapCentre | null) => void>());
  const askId = useRef(0);
  useEffect(() => {
    const waiting = asks.current;
    return () => {
      waiting.forEach((done) => done(null));
      waiting.clear();
    };
  }, []);

  // Built once, when there is first something to show (so it starts there, at the right zoom, rather
  // than on a view of the world); every later change goes to the page as an update instead of reloading it.
  const build = () =>
    mapHtml({
      center: mode === 'follow' ? (here ?? coords[coords.length - 1] ?? center) : (coords[0] ?? here ?? center),
      zoom: mode === 'follow' && (here || coords.length) ? (followZoom ?? (zoom != null && zoom >= 10 ? zoom : 15.5)) : (zoom ?? (coords.length || here ? 15 : 13)),
      camera: mode,
      color,
      markers,
      background: t.colors.backgroundAlt,
      motion: !reduce,
      pulse,
      tap: !!props.onTap,
      rotate,
      padding,
      followZoom: followZoom ?? (zoom != null && zoom >= 10 ? zoom : 15.5),
      quiet,
    });

  // The latest callbacks, without re-subscribing.
  const handlers = useRef(props);
  useEffect(() => {
    handlers.current = props;
  });
  const status = useRef(state);
  useEffect(() => {
    status.current = state;
    handlers.current.onStatus?.(state);
  }, [state]);

  // Once the map has something to show it stays mounted, so the page is never loaded twice.
  const nothing = coords.length < 2 && !here && !center && !heat && !waypoints && mode !== 'free';
  const [shown, setShown] = useState(!nothing);
  if (!nothing && !shown) setShown(true);
  const [html, setHtml] = useState<string | null>(null);
  if (shown && html == null) setHtml(build());
  useEffect(() => {
    if (!shown) return;
    const id = setTimeout(() => {
      if (status.current !== 'loading') return;
      handlers.current.onProblem?.('The map page did not answer in 25 s', true);
      setReason((r) => r ?? 'the map page did not answer in 25 s');
      setState('failed');
    }, 25_000);
    return () => clearTimeout(id);
  }, [shown]);

  const onMessage = useCallback((m: string) => {
    if (m === 'ready') setState('ready');
    else if (m === 'error') setState('failed');
    else if (m.startsWith('fail:')) {
      if (__DEV__) console.log('[map]', 'failed:', m.slice(5));
      handlers.current.onProblem?.(m.slice(5), true);
      setReason((r) => r ?? m.slice(5));
      setState('failed');
    } else if (m.startsWith('warn:')) {
      if (__DEV__) console.log('[map]', m.slice(5));
      handlers.current.onProblem?.(m.slice(5), false);
    }
    // Problems inside the map page go to the development log, so device issues can be diagnosed.
    else if (m.startsWith('log:')) {
      if (__DEV__) console.log('[map]', m.slice(4));
    } else if (m.startsWith('{')) {
      let e: PageEvent;
      try {
        e = JSON.parse(m) as PageEvent;
      } catch {
        return;
      }
      const h = handlers.current;
      if (e.t === 'tap' && e.p) h.onTap?.(e.p);
      else if (e.t === 'drag' && e.p && e.i != null) h.onDragWaypoint?.(e.i, e.p);
      else if (e.t === 'moved') h.onUserMove?.();
      else if (e.t === 'replay') h.onReplay?.({ progress: e.f ?? 0, playing: !!e.playing, done: !!e.done });
      else if (e.t === 'center' && e.id != null) {
        const done = asks.current.get(e.id);
        asks.current.delete(e.id);
        done?.(e.p ? { p: e.p, zoom: e.z ?? 0, metresPerPx: e.m ?? 0, viewPx: e.v ?? 0 } : null);
      }
    }
  }, []);
  const onFail = useCallback((why: string) => {
    if (__DEV__) console.log('[map]', 'failed:', why);
    handlers.current.onProblem?.(why, true);
    setReason((r) => r ?? why);
    setState('failed');
  }, []);

  // Each kind of update has its own key, so a newer one replaces an older one still waiting.
  useEffect(() => send('motion', ['motion', [!reduce]]), [send, reduce]);
  useEffect(() => send('pulse', ['pulse', [pulse]]), [send, pulse]);
  useEffect(() => send('quiet', ['quiet', [quiet]]), [send, quiet]);
  useEffect(() => send('padding', ['padding', [padding]]), [send, padding]);
  useEffect(() => send('camera', ['camera', [mode]]), [send, mode]);
  useEffect(() => send('route', ['route', [coords, dashed]]), [send, coords, dashed]);
  const hereKey = JSON.stringify([here, hereAccuracyM == null ? null : Math.round(hereAccuracyM)]);
  useEffect(() => send('here', ['here', JSON.parse(hereKey) as unknown[]]), [send, hereKey]);
  const atKey = JSON.stringify(at != null ? pointAlong(coords, at) : null);
  useEffect(() => send('at', ['at', [JSON.parse(atKey)]]), [send, atKey]);
  useEffect(() => send('guide', ['guide', [guide ?? []]]), [send, guide]);
  const marksKey = useMemo(() => JSON.stringify(markEveryM ? distanceMarks(coords, markEveryM) : []), [coords, markEveryM]);
  useEffect(() => send('marks', ['marks', [JSON.parse(marksKey)]]), [send, marksKey]);
  useEffect(() => send('heading', ['heading', [headingDeg == null ? null : Math.round(headingDeg)]]), [send, headingDeg]);
  useEffect(() => {
    if (heat) send('heat', ['heat', [heat]]);
  }, [send, heat]);
  useEffect(() => {
    if (waypoints) send('waypoints', ['waypoints', [waypoints]]);
  }, [send, waypoints]);
  useEffect(() => send('terrain', ['terrain', [terrain]]), [send, terrain]);

  useImperativeHandle(
    ref,
    () => ({
      recenter: () => send('recenter', ['recenter', []]),
      center: (p, z) => send('center', ['center', [p, z ?? null]]),
      fitTo: (pts) => send('fitTo', ['fitTo', [pts]]),
      replay: (cmd, opts) => send(`replay`, ['replay', [cmd, { duration: opts?.durationMs }]]),
      getCenter: () =>
        new Promise<MapCentre | null>((resolve) => {
          const id = ++askId.current;
          const timer = setTimeout(() => {
            if (asks.current.delete(id)) resolve(null);
          }, 3000);
          asks.current.set(id, (c) => {
            clearTimeout(timer);
            resolve(c);
          });
          send(`getCenter:${id}`, ['getCenter', [id]]);
        }),
      centerAt: (p, z, opts) => send('centerAt', ['centerAt', [p, z ?? null, !!opts?.animate]]),
      zoomBy: (d) => send('zoomBy', ['zoomBy', [d]]),
    }),
    [send],
  );

  if (!shown || state === 'failed' || html == null) return <DrawnFallback {...props} failed={state === 'failed'} reason={reason} />;

  return (
    <View style={[bare ? null : [styles.frame, { borderRadius: radius, borderColor: t.colors.hairline }], height ? { height } : null, { backgroundColor: t.colors.backgroundAlt, overflow: 'hidden' }, style]}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={accessibilityLabel ?? 'Route map'}
        accessibilityHint={accessibilityHint}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
        pointerEvents={interactive ? 'auto' : 'none'}
        style={StyleSheet.absoluteFill}
      >
        <MapFrame ref={frame} html={html} onMessage={onMessage} onFail={onFail} background={t.colors.backgroundAlt} />
      </View>
      {children}
      <MapCredits credits={credits} style={creditsPosition ?? { right: 4, bottom: 4 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderWidth: StyleSheet.hairlineWidth },
});
