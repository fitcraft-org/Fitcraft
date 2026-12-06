import { decodePolyline } from '@fitcraft/geo';
import type { RouteProfile, Units } from '@fitcraft/shared';
import * as Location from 'expo-location';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, ScrollView, View, type AccessibilityActionEvent, type AccessibilityActionInfo } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BigNumber, INK } from '@/components/activity/Parts';
import { canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { ACCENT, MatteGlass, NeuButton, NeuSegment } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { ElevationProfile, type ElevationData } from '@/components/map/ElevationProfile';
import { cumulative, dist, project, straightLine, type LngLat } from '@/components/map/geo';
import { toLngLat } from '@/components/map/mapHtml';
import { cityForTimeZone } from '@/components/map/places';
import { routeError } from '@/components/map/RouteParts';
import { StreetMap, type MapCentre, type StreetMapHandle } from '@/components/map/StreetMap';
import { QuietAction } from '@/components/record/Parts';
import { Button, InlineMessage, PressableScale, Sheet, Text, TextField } from '@/components/ui';
import { useMyActivities } from '@/features/activities/queries';
import { useToday, useUnits } from '@/features/me/queries';
import { followRoute } from '@/features/routes/follow';
import { planRoute, useSaveRoute, type Plan } from '@/features/routes/queries';
import { distanceUnit, distanceValue, formatDistance, formatElevation } from '@/lib/format';
import { announce, useScreenReader } from '@/lib/useScreenReader';
import { useTheme } from '@/theme';

const MAX_POINTS = 25;
const WEB = Platform.OS === 'web';
const NOT_READY = "The map isn't ready yet. Try again in a moment.";

/** Distances as they are best heard: "350 m", "1.2 km", "800 ft", "0.6 mi". */
function spoken(m: number, units: Units): string {
  const one = (x: number) => x.toFixed(1).replace(/\.0$/, '');
  if (units === 'imperial') {
    const ft = m * 3.28084;
    return ft < 1000 ? `${ft < 100 ? Math.round(ft) : Math.round(ft / 10) * 10} ft` : `${one(m / 1609.344)} mi`;
  }
  return m < 1000 ? `${m < 100 ? Math.round(m) : Math.round(m / 10) * 10} m` : `${one(m / 1000)} km`;
}

/** One "move the map" step: a round distance about a third of the clear map, so zooming changes it. */
const STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000];
function stepFor(c: MapCentre): number {
  const want = (c.viewPx / 3) * c.metresPerPx;
  return STEPS.reduce((s, x) => (x <= want ? x : s), STEPS[0]!);
}

/** `p` moved some metres north and east. */
function shift(p: LngLat, northM: number, eastM: number): LngLat {
  const lat = Math.max(-85, Math.min(85, p[1] + northM / 111_320));
  const lng = p[0] + eastM / (111_320 * Math.max(0.01, Math.cos((p[1] * Math.PI) / 180)));
  return [((((lng + 180) % 360) + 360) % 360) - 180, lat];
}

/** What each point is called: Start, Point 2…, Finish. */
function pointName(i: number, n: number): string {
  return i === 0 ? 'Start' : i === n - 1 ? 'Finish' : `Point ${i + 1}`;
}
function countPoints(n: number): string {
  return n === 0 ? 'No points' : n === 1 ? '1 point' : `${n} points`;
}

/** Metres from the start to each point: along the found paths when they belong to these points, else in straight lines. */
function fromStart(points: readonly LngLat[], coords: readonly LngLat[] | null): number[] {
  const straight = cumulative(points);
  if (!coords || coords.length < 2 || points.length < 2) return straight;
  const cum = cumulative(coords);
  const out = [0];
  let near = 0;
  for (let i = 1; i < points.length; i++) {
    const pr = project(coords, cum, points[i]!, near);
    if (!pr || pr.offM > 200 || pr.alongM < near) return straight;
    near = pr.alongM;
    out.push(pr.alongM);
  }
  return out;
}

/** Centres the map on a point: under the crosshair when adding from the centre, else in the middle of the screen as before. */
function focusMap(map: StreetMapHandle | null, crosshair: boolean, p: LngLat, zoom: number) {
  if (crosshair) map?.centerAt(p, zoom, { animate: true });
  else map?.center(p, zoom);
}

/** Screen-reader actions on the map: double-tap adds a point at the crosshair; the rest move it. */
const MAP_ACTIONS: AccessibilityActionInfo[] = [
  { name: 'activate', label: 'Add a point here' },
  { name: 'north', label: 'Move the map north' },
  { name: 'east', label: 'Move the map east' },
  { name: 'south', label: 'Move the map south' },
  { name: 'west', label: 'Move the map west' },
  { name: 'zoomIn', label: 'Zoom in' },
  { name: 'zoomOut', label: 'Zoom out' },
];

/** A small on/off pill: raised when on, like the chosen sport on Record. Round with only an icon when there's no label. */
function TogglePill({ label, icon, accessibilityLabel, accessibilityHint, on, onPress }: { label?: string; icon: IconName; accessibilityLabel: string; accessibilityHint?: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  const inner = (
    <>
      <Icon name={icon} size={16} color={on ? ACCENT.ink : INK.meta} />
      {label ? <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? INK.title : INK.muted }}>{label}</Text> : null}
    </>
  );
  const box = label
    ? ({ height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 } as const)
    : ({ height: 44, width: 44, alignItems: 'center', justifyContent: 'center' } as const);
  return (
    <PressableScale accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} onPress={onPress} haptic="selection">
      {on ? (
        <MatteGlass radius={22} style={box}>
          {inner}
        </MatteGlass>
      ) : (
        <View style={[box, { borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }]}>{inner}</View>
      )}
    </PressableScale>
  );
}

/** A small crosshair in the middle of the clear map: where "Add a point here" puts the next point. */
function Crosshair() {
  const bar = { position: 'absolute', backgroundColor: '#EEF3F9', borderRadius: 1, boxShadow: '0 0 2px rgba(0,0,0,0.85)' } as const;
  return (
    <View style={{ width: 24, height: 24 }}>
      <View style={[bar, { left: 11, top: 0, width: 2, height: 8 }]} />
      <View style={[bar, { left: 11, bottom: 0, width: 2, height: 8 }]} />
      <View style={[bar, { top: 11, left: 0, width: 8, height: 2 }]} />
      <View style={[bar, { top: 11, right: 0, width: 8, height: 2 }]} />
    </View>
  );
}

/** One point in the list: its name and distance from the start; screen readers get move earlier, move later and remove. */
function PointRow({ i, n, metres, units, onShow, onMove, onRemove }: { i: number; n: number; metres: number; units: Units; onShow: () => void; onMove: (to: number) => void; onRemove: () => void }) {
  const t = useTheme();
  const name = pointName(i, n);
  const where = i === 0 ? 'where the route begins' : `${spoken(metres, units)} from the start`;
  const actions: AccessibilityActionInfo[] = [
    ...(i > 0 ? [{ name: 'earlier', label: 'Move earlier' }] : []),
    ...(i < n - 1 ? [{ name: 'later', label: 'Move later' }] : []),
    { name: 'remove', label: 'Remove' },
  ];
  const onAction = (e: AccessibilityActionEvent) => {
    const a = e.nativeEvent.actionName;
    if (a === 'earlier') onMove(i - 1);
    else if (a === 'later') onMove(i + 1);
    else if (a === 'remove') onRemove();
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`${name}, point ${i + 1} of ${n}, ${where}`}
        accessibilityHint="Centres the map on this point"
        accessibilityActions={actions}
        onAccessibilityAction={onAction}
        onPress={onShow}
        haptic="selection"
        scaleTo={0.985}
        style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
      >
        <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.title }}>
          {name}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.meta }}>
          {formatDistance(metres, units, { decimals: 1 })}
        </Text>
      </PressableScale>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`Remove ${i === 0 || i === n - 1 ? `the ${name.toLowerCase()}` : name.toLowerCase()}`}
        onPress={onRemove}
        haptic="selection"
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="trash" size={18} color={INK.muted} />
      </PressableScale>
    </View>
  );
}

/**
 * The route planner: tap the map to add points, drag a point to move it,
 * undo, loop back to the start, on foot or by bike. Points are snapped to real
 * paths by the server (Valhalla); without it the line is straight and says so.
 *
 * With a screen reader on (or "Add points from the centre" switched on) a
 * crosshair marks the middle of the map, "Add a point here" adds a point
 * under it, the map can be moved and zoomed through its accessibility
 * actions, and the points are listed with move and remove actions.
 */
export default function PlanRoute() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const units = useUnits();
  const map = useRef<StreetMapHandle>(null);
  const [points, setPoints] = useState<LngLat[]>([]);
  const [history, setHistory] = useState<LngLat[][]>([]);
  const [profile, setProfile] = useState<RouteProfile>('foot');
  const [loop, setLoop] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [elev, setElev] = useState<ElevationData | null>(null);
  const [here, setHere] = useState<LngLat | null>(null);
  const [locating, setLocating] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [limit, setLimit] = useState(false);

  // Adding from the centre: always with a screen reader, or when the member turns it on.
  const reader = useScreenReader();
  const [centreOn, setCentreOn] = useState(false);
  const centreMode = reader || centreOn;
  const crosshair = useRef(centreMode);
  useEffect(() => {
    crosshair.current = centreMode;
  }, [centreMode]);
  // Which request the plan answered, so a plan for older points is never read out or measured against.
  const [planFor, setPlanFor] = useState<object | null>(null);
  const [panelH, setPanelH] = useState(0);
  // The web has no announcer, so the same words go to an aria-live text there.
  const [heard, setHeard] = useState('');
  const say = useCallback((m: string) => {
    announce(m);
    if (WEB) setHeard(m);
  }, []);

  // Start where you are (only if you've already allowed location), else where you last recorded, else your time zone's city.
  const recent = useMyActivities();
  const { timeZone } = useToday();
  const zoneCity = useMemo(() => cityForTimeZone(timeZone), [timeZone]);
  const lastArea = useMemo<LngLat | null>(() => {
    const a = (recent.data?.pages ?? []).flatMap((p) => p.items).find((x) => x.polyline);
    if (!a?.polyline) return null;
    try {
      const first = decodePolyline(a.polyline)[0];
      return first ? [first.lng, first.lat] : null;
    } catch {
      return null;
    }
  }, [recent.data]);
  // Your location wins over where you last recorded, and nothing moves the map once you've started placing points.
  const placed = useRef<'none' | 'area' | 'here'>('none');
  const started = useRef(false);
  const latest = useRef<LngLat[]>(points);
  useEffect(() => {
    started.current = points.length > 0;
    latest.current = points;
  }, [points]);
  useEffect(() => {
    let alive = true;
    void Location.getForegroundPermissionsAsync()
      .then(async (perm) => {
        if (!perm.granted) return;
        const loc = (await Location.getLastKnownPositionAsync().catch(() => null)) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        if (!alive || !loc) return;
        const p: LngLat = [loc.coords.longitude, loc.coords.latitude];
        setHere(p);
        if (placed.current !== 'here' && !started.current) {
          placed.current = 'here';
          focusMap(map.current, crosshair.current, p, 15);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (lastArea && placed.current === 'none' && !started.current) {
      placed.current = 'area';
      focusMap(map.current, crosshair.current, lastArea, 14);
    }
  }, [lastArea]);

  const locate = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Location is off for FitCraft', 'Move the map to your area instead, or allow location in your phone settings.');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const p: LngLat = [loc.coords.longitude, loc.coords.latitude];
      setHere(p);
      placed.current = 'here';
      focusMap(map.current, crosshair.current, p, 15);
      say(crosshair.current ? 'The crosshair is on where you are.' : 'The map shows where you are.');
    } catch {
      Alert.alert("Couldn't find you", 'Move the map to your area instead.');
    } finally {
      setLocating(false);
    }
  };

  // Snap to paths a moment after the last change; a newer change cancels the older request.
  const request = useMemo(() => (points.length >= 2 ? { points, profile, loop } : null), [points, profile, loop]);
  useEffect(() => {
    if (!request) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setPlanning(true);
      planRoute(request, ctrl.signal)
        .then((p) => {
          if (ctrl.signal.aborted) return;
          setPlan(p);
          setPlanFor(request);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!ctrl.signal.aborted) setPlanning(false);
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [request]);

  const shown = request ? plan : null;
  const straight = useMemo(() => (request ? straightLine(request.points, request.loop) : null), [request]);
  const coords = useMemo<LngLat[]>(() => {
    if (shown) {
      try {
        return toLngLat(decodePolyline(shown.polyline));
      } catch {
        return straight?.coords ?? [];
      }
    }
    return straight?.coords ?? [];
  }, [shown, straight]);
  const line = useMemo(() => coords.map(([lng, lat]) => ({ lat, lng })), [coords]);
  const distanceM = shown?.distanceM ?? straight?.distanceM ?? 0;
  const climb = shown?.climbM ?? elev?.climbM ?? null;
  const busy = planning && !!request;
  const current = !!shown && planFor === request;
  const along = useMemo(() => fromStart(points, current && shown?.snapped ? coords : null), [points, current, shown, coords]);

  // Read the route out once it's found for these points: distance and climb, or why the lines are straight.
  const told = useRef<{ plan: Plan | null; elev: ElevationData | null; done: boolean }>({ plan: null, elev: null, done: true });
  useEffect(() => {
    if (!shown || !current) return;
    if (told.current.plan !== shown) told.current = { plan: shown, elev, done: false };
    const said = told.current;
    if (said.done) return;
    const km = formatDistance(shown.distanceM, units, { decimals: 1 });
    // The climb comes with the route, or from the terrain a moment later; an older profile never counts.
    const measured = elev && elev !== said.elev ? elev.climbM : null;
    const c = shown.snapped ? (shown.climbM ?? measured) : null;
    const message = shown.snapped ? `Route found: ${km}${c != null ? `, ${formatElevation(c, units)} climb` : ''}.` : `${shown.note ?? 'Straight lines between your points.'} ${km}.`;
    // Said from a timer: at once when it's all known, else after a short wait for the climb.
    const timer = setTimeout(
      () => {
        said.done = true;
        say(message);
      },
      !shown.snapped || c != null ? 0 : 4000,
    );
    return () => clearTimeout(timer);
  }, [shown, current, elev, units, say]);

  const setLine = (next: LngLat[]) => {
    setPoints(next);
    setLimit(false);
    // A plan for other points must never flash back when a new line starts.
    if (next.length < 2) {
      setPlan(null);
      setElev(null);
    }
  };
  const change = (next: LngLat[]) => {
    setHistory((h) => [...h.slice(-40), points]);
    setLine(next);
  };
  const add = (p: LngLat, fromCentre = false) => {
    if (points.length >= MAX_POINTS) {
      setLimit(true);
      say(`That's ${MAX_POINTS} points, the most a route can have. Remove one to add another.`);
      return;
    }
    const last = points[points.length - 1];
    if (fromCentre && last && dist(last, p) < 5) {
      say(`The ${points.length === 1 ? 'start' : 'last point'} is already here. Move the map first.`);
      return;
    }
    change([...points, p]);
    const n = points.length + 1;
    say(last ? `Point ${n} added, ${spoken(dist(last, p), units)} from ${n === 2 ? 'the start' : `point ${n - 1}`}.` : 'Start added.');
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) {
      say('Nothing to undo.');
      return;
    }
    setHistory((h) => h.slice(0, -1));
    setLine(prev);
    say(`Undone. ${countPoints(prev.length)}.`);
  };
  const clear = () => {
    if (!points.length) {
      say('There are no points to remove.');
      return;
    }
    change([]);
    say('All points removed.');
  };
  const removeAt = (i: number) => {
    const n = points.length;
    change(points.filter((_, k) => k !== i));
    say(`${pointName(i, n)} removed. ${countPoints(n - 1)} left.`);
  };
  const moveTo = (i: number, j: number) => {
    const n = points.length;
    if (j < 0 || j >= n || i === j) return;
    const next = [...points];
    next[i] = points[j]!;
    next[j] = points[i]!;
    change(next);
    say(`Moved to ${j + 1} of ${n}${j === 0 ? ', the start' : j === n - 1 ? ', the finish' : ''}.`);
  };
  const showPoint = (i: number) => {
    const p = points[i];
    if (!p) return;
    map.current?.centerAt(p, null, { animate: true });
    say(`The crosshair is on ${pointName(i, points.length).toLowerCase()}.`);
  };

  // The map answers asynchronously, so these act on the newest points, not the ones from when they were pressed.
  const addNow = useRef(add);
  useEffect(() => {
    addNow.current = add;
  });
  const addHere = async () => {
    const c = await map.current?.getCenter();
    if (!c) {
      say(NOT_READY);
      return;
    }
    addNow.current(c.p, true);
  };
  const moveMap = async (north: number, east: number, word: string) => {
    const c = await map.current?.getCenter();
    if (!c) {
      say(NOT_READY);
      return;
    }
    const step = stepFor(c);
    const next = shift(c.p, north * step, east * step);
    map.current?.centerAt(next);
    const pts = latest.current;
    const last = pts[pts.length - 1];
    say(`Moved ${spoken(step, units)} ${word}.${last ? ` ${spoken(dist(last, next), units)} from ${pts.length === 1 ? 'the start' : 'the last point'}.` : ''}`);
  };
  const zoomMap = async (d: number) => {
    map.current?.zoomBy(d);
    const c = await map.current?.getCenter();
    say(`Zoomed ${d > 0 ? 'in' : 'out'}.${c ? ` Each move is now ${spoken(stepFor(c), units)}.` : ''}`);
  };
  const onMapAction = (e: AccessibilityActionEvent) => {
    const a = e.nativeEvent.actionName;
    if (a === 'activate') void addHere();
    else if (a === 'north') void moveMap(1, 0, 'north');
    else if (a === 'east') void moveMap(0, 1, 'east');
    else if (a === 'south') void moveMap(-1, 0, 'south');
    else if (a === 'west') void moveMap(0, -1, 'west');
    else if (a === 'zoomIn') void zoomMap(1);
    else if (a === 'zoomOut') void zoomMap(-1);
  };
  const toggleCentre = () => {
    if (reader) {
      say('Adding from the centre stays on while a screen reader is running.');
      return;
    }
    setCentreOn(!centreOn);
  };

  const status = limit
    ? centreMode
      ? `Up to ${MAX_POINTS} points. Remove one to add another.`
      : `Up to ${MAX_POINTS} points. Drag one to change the route.`
    : points.length === 0
      ? centreMode
        ? 'Move the map so the crosshair is on your start, then add it.'
        : 'Tap the map to add your start.'
      : points.length === 1
        ? centreMode
          ? 'Move the map to where you go next, then add a point.'
          : 'Tap where you want to go next.'
        : busy && !shown
          ? 'Finding paths…'
          : shown?.note
            ? shown.note
            : busy
              ? 'Finding paths…'
              : 'Follows real paths. Drag a point to move it.';

  const panel = points.length >= 2 ? 308 : 196;
  // The clear map between the top bar and the panel; its middle is where the crosshair sits.
  const padBottom = centreMode && panelH > 0 ? panelH : panel + insets.bottom;
  const padding = useMemo(() => ({ top: insets.top + 70, right: 24, bottom: padBottom, left: 24 }), [insets.top, padBottom]);

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <StreetMap
        ref={map}
        bare
        interactive
        camera="free"
        center={here ?? lastArea ?? zoneCity ?? [10, 25]}
        zoom={here || lastArea ? 14 : zoneCity ? 12 : 1.3}
        here={here}
        points={line}
        waypoints={points}
        dashed={!shown?.snapped}
        padding={padding}
        onTap={add}
        onDragWaypoint={(i, p) => change(points.map((x, k) => (k === i ? p : x)))}
        credits={['routing', 'terrain']}
        creditsPosition={{ left: 10, top: insets.top + 60 }}
        style={{ flex: 1 }}
        accessibilityLabel={
          centreMode
            ? `Map for planning a route. ${points.length ? `${countPoints(points.length)} placed.` : 'No points yet.'} The crosshair in the middle marks where the next point goes.`
            : 'Map for planning a route. Tap to add a point.'
        }
        accessibilityHint={centreMode ? 'Double-tap to add a point at the crosshair. Use the actions to move or zoom the map.' : undefined}
        accessibilityActions={centreMode ? MAP_ACTIONS : undefined}
        onAccessibilityAction={centreMode ? onMapAction : undefined}
        fallback={
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 }}>
            <Icon name="navigation" size={28} color={INK.meta} />
            <Text style={{ fontSize: 16, lineHeight: 23, fontFamily: t.font.family.regular, color: INK.body, textAlign: 'center' }}>The planner needs a connection to load the map.</Text>
          </View>
        }
      />

      {centreMode ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', top: padding.top, bottom: padding.bottom, left: padding.left, right: padding.right, alignItems: 'center', justifyContent: 'center' }}
        >
          <Crosshair />
        </View>
      ) : null}

      <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0.9), canvasFade('base', 0)]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 80 }} />
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 10, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <LiquidButton icon="close" accessibilityLabel="Close the planner" onPress={() => (router.canGoBack() ? router.back() : router.replace('/routes'))} />
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          <LiquidGlass radius={22} style={{ height: 44, justifyContent: 'center', paddingHorizontal: 18 }}>
            <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              Plan a route
            </Text>
          </LiquidGlass>
        </View>
        <LiquidButton icon="target" variant="clear" accessibilityLabel={locating ? 'Finding you' : 'Show where I am'} disabled={locating} onPress={() => void locate()} />
      </View>

      {/* The panel rises in as the planner opens (instant with Reduce Motion); the map behind it stays still. */}
      <Animated.View
        entering={FadeInDown.duration(300).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System)}
        onLayout={(e) => setPanelH(Math.round(e.nativeEvent.layout.height))}
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: canvasBase('base'), borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.06)', paddingTop: 18, paddingHorizontal: 20, paddingBottom: insets.bottom + 14, gap: 16 }}
      >
        {/* With a screen reader the announcements below say it once; the live region stays for everyone else (and the web). */}
        <Text accessibilityLiveRegion={reader ? 'none' : 'polite'} numberOfLines={2} style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: limit ? t.colors.warning : INK.muted }}>
          {status}
        </Text>

        {centreMode ? <NeuButton label="Add a point here" icon="plus" height={44} accessibilityHint="Adds a point where the crosshair is, in the middle of the map" onPress={() => void addHere()} /> : null}

        {centreMode && points.length > 0 ? (
          <ScrollView style={{ maxHeight: 132 }} nestedScrollEnabled accessibilityLabel="Your points">
            {points.map((_, i) => (
              <PointRow key={i} i={i} n={points.length} metres={along[i] ?? 0} units={units} onShow={() => showPoint(i)} onMove={(j) => moveTo(i, j)} onRemove={() => removeAt(i)} />
            ))}
          </ScrollView>
        ) : null}

        {points.length >= 2 ? (
          <Animated.View entering={FadeIn.duration(220).reduceMotion(ReduceMotion.System)} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <View style={{ flex: 1 }} accessible accessibilityLabel={`Distance ${formatDistance(distanceM, units)}`}>
                <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.muted }}>Distance</Text>
                <BigNumber value={distanceValue(distanceM, units)} unit={distanceUnit(units)} size={30} />
              </View>
              <View style={{ flex: 1 }} accessible accessibilityLabel={`Climb ${climb != null ? formatElevation(climb, units) : 'being measured'}`}>
                <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.muted }}>Climb</Text>
                <BigNumber value={climb != null ? formatElevation(climb, units).split(' ')[0]! : '—'} unit={climb != null ? formatElevation(climb, units).split(' ')[1] : undefined} size={30} />
              </View>
            </View>
            {coords.length > 1 ? <ElevationProfile coords={coords} elevation={shown?.elevation} units={units} onData={setElev} height={56} compact /> : null}
          </Animated.View>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <NeuSegment
              accessibilityLabel="On foot or by bike"
              options={[
                { key: 'foot', label: 'On foot' },
                { key: 'bike', label: 'By bike' },
              ]}
              value={profile}
              onChange={setProfile}
            />
          </View>
          <TogglePill label="Loop" icon="refresh" accessibilityLabel="Loop: come back to the start" on={loop} onPress={() => setLoop((l) => !l)} />
          <TogglePill
            icon="scan"
            accessibilityLabel="Add points from the centre"
            accessibilityHint={reader ? 'Stays on while a screen reader is running' : 'Shows a crosshair and an Add a point here button instead of tapping the map'}
            on={centreMode}
            onPress={toggleCentre}
          />
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <QuietAction label="Undo" accessibilityLabel="Undo the last change" onPress={undo} />
          <QuietAction label="Clear" accessibilityLabel="Remove all points" onPress={clear} />
          <View style={{ flex: 1 }} />
          <NeuButton label="Save route" icon="check" wellIcon height={50} disabled={points.length < 2 || busy} onPress={() => setSaveOpen(true)} />
        </View>
      </Animated.View>

      {WEB ? (
        <Text accessibilityLiveRegion="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 }}>
          {heard}
        </Text>
      ) : null}

      {saveOpen && coords.length > 1 ? (
        <SaveSheet
          onClose={() => setSaveOpen(false)}
          polyline={shown?.polyline ?? straight?.polyline ?? ''}
          distanceM={distanceM}
          bike={profile === 'bike'}
          loop={loop}
          elevation={elev?.elevation ?? shown?.elevation ?? null}
          units={units}
          onSaved={(id) => router.replace(`/routes/${id}`)}
          onFollow={(name) => {
            followRoute({ id: null, name, polyline: shown?.polyline ?? straight?.polyline ?? '', distanceM });
            router.navigate('/record');
          }}
        />
      ) : null}
    </View>
  );
}

function SaveSheet({
  onClose,
  polyline,
  distanceM,
  bike,
  loop,
  elevation,
  units,
  onSaved,
  onFollow,
}: {
  onClose: () => void;
  polyline: string;
  distanceM: number;
  bike: boolean;
  loop: boolean;
  elevation: number[] | null;
  units: ReturnType<typeof useUnits>;
  onSaved: (id: string) => void;
  onFollow: (name: string) => void;
}) {
  const t = useTheme();
  const save = useSaveRoute();
  const [name, setName] = useState(() => `${formatDistance(distanceM, units, { decimals: 1 })} ${bike ? 'ride' : loop ? 'loop' : 'route'}`);
  return (
    <Sheet visible onClose={onClose} title="Save route">
      <View style={{ gap: t.space[3] }}>
        <TextField label="Name" value={name} onChangeText={setName} maxLength={60} autoFocus returnKeyType="done" />
        {save.isError ? <InlineMessage text={`${routeError(save.error)} You can still follow it on your next recording.`} /> : null}
        <Button
          label="Save route"
          icon="check"
          loading={save.isPending}
          disabled={!name.trim() || !polyline}
          onPress={() =>
            save.mutate(
              { name: name.trim(), source: 'planned', polyline, sport: bike ? 'ride' : undefined, elevation: elevation && elevation.length <= 4000 ? elevation : undefined },
              { onSuccess: (r) => onSaved(r.id) },
            )
          }
        />
        <Button label="Follow without saving" variant="ghost" disabled={!polyline} onPress={() => onFollow(name.trim() || 'Planned route')} />
      </View>
    </Sheet>
  );
}
