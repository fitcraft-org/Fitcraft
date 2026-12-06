import { decodePolyline } from '@fitcraft/geo';
import { SPORTS, profitRatePerMinute, type Activity, type Sport } from '@fitcraft/shared';
import * as Location from 'expo-location';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK, ProgressLine, Section } from '@/components/activity/Parts';
import { canvasBase, canvasFade } from '@/components/frost/Canvas';
import { FrostPage } from '@/components/frost/FrostPage';
import { HoldToStart } from '@/components/frost/HoldToStart';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import {
  ACCENT,
  GlassCard,
  MatteGlass,
  NeuButton,
  TONE,
  type Tone,
} from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { toLngLat, type LngLat } from '@/components/map/mapHtml';
import { cityForTimeZone } from '@/components/map/places';
import { StreetMap, type StreetMapHandle } from '@/components/map/StreetMap';
import { OutboxBanner } from '@/components/OutboxBanner';
import { Hairline, QuietAction, StateLine } from '@/components/record/Parts';
import { SportPicker } from '@/components/SportPicker';
import { formatToken, sneakerName } from '@/components/vault/VaultUi';
import { Enter, PressableScale, Text } from '@/components/ui';
import { useMyActivities } from '@/features/activities/queries';
import { useBle } from '@/features/devices/ble';
import { useToday, useUnits } from '@/features/me/queries';
import { followRoute, useFollowedRoute } from '@/features/routes/follow';
import { useRoutes } from '@/features/routes/queries';
import { useJoinMarathon, useMarathons, useVault } from '@/features/vault/queries';
import { errorMessage } from '@/lib/api';
import { checkLocation, discardRecording, openAppSettings, turnOnLocation } from '@/features/record/engine';
import { activeElapsedMs, recordingDb, type RecordingRow } from '@/features/record/recordingDb';
import { useStartSession } from '@/features/record/useStartSession';
import {
  formatDistance,
  formatDuration,
  formatPaceOrSpeed,
  formatRelative,
  sportLabel,
} from '@/lib/format';
import { recordingProfile } from '@/lib/recordingProfiles';
import { recentSports, SPORT_ICON } from '@/lib/sports';
import { useTheme } from '@/theme';

/** The quick picks after your recent sports: GPS, gym, mind-body, court and machine sports. Every other sport is under All sports. */
const DEFAULT_SPORTS: Sport[] = [
  'run',
  'walk',
  'ride',
  'gym',
  'yoga',
  'badminton',
  'treadmill',
  'football',
];
const QUICK_PICKS = 8;

/** One sport in the picker row; the chosen one rises off the page with the accent on its icon. */
function SportChip({
  sport,
  selected,
  onPress,
}: {
  sport: Sport;
  selected: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const inner = (
    <>
      <Icon name={SPORT_ICON[sport]} size={18} color={selected ? ACCENT.ink : INK.meta} />
      <Text
        style={{
          fontSize: 15,
          lineHeight: 20,
          fontFamily: selected ? t.font.family.semibold : t.font.family.regular,
          color: selected ? INK.title : INK.muted,
        }}
      >
        {sportLabel(sport)}
      </Text>
    </>
  );
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={sportLabel(sport)}
      onPress={onPress}
      haptic="selection"
    >
      {selected ? (
        <MatteGlass radius={23} style={chip}>
          {inner}
        </MatteGlass>
      ) : (
        <View
          style={[
            chip,
            { borderRadius: 23, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
          ]}
        >
          {inner}
        </View>
      )}
    </PressableScale>
  );
}

const chip = {
  height: 46,
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  paddingHorizontal: 16,
} as const;

/** A status before you start: an icon and plain words. Only something that needs attention takes the warning colour, and the words say what to do. */
function StatusRow({
  icon,
  title,
  detail,
  warn,
  onPress,
  label,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  warn?: boolean;
  onPress?: () => void;
  label?: string;
}) {
  const t = useTheme();
  const body = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        minHeight: 52,
        paddingVertical: 10,
      }}
    >
      <Icon name={icon} size={18} color={warn ? t.colors.warning : INK.meta} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text
          style={{
            fontSize: 15,
            lineHeight: 20,
            fontFamily: t.font.family.medium,
            color: warn ? t.colors.warning : INK.body,
          }}
        >
          {title}
        </Text>
        {detail ? (
          <Text
            style={{
              fontSize: 13.5,
              lineHeight: 19,
              fontFamily: t.font.family.regular,
              color: INK.meta,
            }}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {onPress ? <Icon name="chevronRight" size={16} color={INK.faint} /> : null}
    </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={`${title}${detail ? `. ${detail}` : ''}`}>
        {body}
      </View>
    );
  }
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      onPress={onPress}
      haptic="light"
      scaleTo={0.985}
    >
      {body}
    </PressableScale>
  );
}

/** A row you tap as a unit: a tinted icon well, a title, one or two quiet lines. */
function LinkRow({
  icon,
  tone,
  title,
  lines,
  label,
  onPress,
}: {
  icon: IconName;
  tone: Tone;
  title: string;
  lines: string[];
  label: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      haptic="light"
      scaleTo={0.985}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        minHeight: 72,
        paddingVertical: 12,
      }}
    >
      <View
        style={{
          width: 46,
          height: 46,
          borderRadius: 23,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: TONE[tone].soft,
        }}
      >
        <Icon name={icon} size={20} color={TONE[tone].ink} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          numberOfLines={1}
          style={{
            fontSize: 16,
            lineHeight: 21,
            fontFamily: t.font.family.medium,
            color: INK.title,
          }}
        >
          {title}
        </Text>
        {lines.map((l) => (
          <Text
            key={l}
            numberOfLines={2}
            style={{
              fontSize: 13.5,
              lineHeight: 19,
              fontFamily: t.font.family.regular,
              color: INK.meta,
            }}
          >
            {l}
          </Text>
        ))}
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/** What this session earns with the equipped sneaker, and your last effort in this sport to race against. */
function SessionExtras({ sport, timed }: { sport: Sport; timed: boolean }) {
  const router = useRouter();
  const units = useUnits();
  const v = useVault().data;
  const q = useMyActivities();
  const last: Activity | undefined = (q.data?.pages ?? [])
    .flatMap((p) => p.items)
    .find((a) => a.sport === sport);
  if (!v && !last) return null;

  let earn = null;
  if (v && !v.starterClaimed) {
    earn = (
      <LinkRow
        icon="sneaker"
        tone="reward"
        title="Earn while you move"
        lines={[
          'Claim a free sneaker in the Vault. Verified minutes earn $ProFit and BurnCredits.',
        ]}
        label="Claim a free sneaker to earn while you move"
        onPress={() => router.navigate('/vault')}
      />
    );
  } else if (v) {
    const s = v.equipped;
    const { rate, factors } = profitRatePerMinute({
      sport,
      sneaker:
        s && s.class && s.stats
          ? { class: s.class, level: s.level, stats: s.stats, durability: s.durability }
          : null,
      boosted: v.boosts.length > 0,
      stakeMultiplier: v.multiplier,
      timed,
    });
    const left = Math.max(0, v.today.profitCap - v.today.profit);
    const why = [
      s ? sneakerName(s) : 'No sneaker equipped',
      factors.classFit < 1 ? 'half rate for this sport' : null,
      factors.booster > 1 ? '×1.5 booster' : null,
      factors.stake > 1 ? `×${factors.stake} stake` : null,
      factors.evidence < 1 ? '×0.6 without a sensor, no BurnCredits' : null,
    ]
      .filter(Boolean)
      .join(' · ');
    earn = (
      <LinkRow
        icon="sneaker"
        tone="reward"
        title={`Earns about ${rate.toFixed(2)} $ProFit a minute`}
        lines={[
          why,
          `30 min ≈ ${formatToken(Math.min(left, rate * 30))} $ProFit · ${formatToken(left)} left today`,
        ]}
        label={`Earning about ${rate.toFixed(2)} ProFit a minute. Open the Vault`}
        onPress={() => router.navigate('/vault')}
      />
    );
  }

  const stats = last
    ? [
        { label: 'Distance', value: formatDistance(last.distanceM, units) },
        { label: 'Time', value: formatDuration(last.movingSeconds) },
        {
          label: sport === 'ride' ? 'Speed' : 'Pace',
          value: formatPaceOrSpeed(sport, last.avgSpeedMps, units),
        },
      ]
    : [];

  return (
    <Enter index={1}>
      <Section title="This session">
        <View>
          {earn}
          {earn && last ? <Hairline inset={60} /> : null}
          {last ? (
            <LinkRow
              icon={SPORT_ICON[sport]}
              tone="move"
              title={`Beat your last ${sportLabel(sport).toLowerCase()}`}
              lines={[
                `${last.title} · ${formatRelative(last.startedAt)}`,
                stats.map((x) => `${x.label} ${x.value}`).join(' · '),
              ]}
              label={`Your last ${sportLabel(sport).toLowerCase()}: ${stats.map((x) => `${x.label} ${x.value}`).join(', ')}`}
              onPress={() => router.push(`/activity/${last.id}`)}
            />
          ) : null}
        </View>
      </Section>
    </Enter>
  );
}

/** Progress in the live free Missions (TGIF, Mandala), or an invitation to join. */
function MissionStrip() {
  const t = useTheme();
  const router = useRouter();
  const q = useMarathons();
  const join = useJoinMarathon();
  const missions = (q.data ?? []).filter((m) => m.tier === 'mission' && m.status === 'live');
  if (!missions.length) return null;
  return (
    <Enter index={2}>
      <Section title="Missions">
        <View>
          {missions.map((m, i) => {
            const tgif = m.format === 'tgif';
            const p = m.progress;
            const goal = p ? (p.kind === 'tgif' ? p.target : p.requiredDays) : tgif ? 5 : 16;
            const score = p
              ? p.kind === 'tgif'
                ? Math.round(p.accepted * 10) / 10
                : p.qualifyingDays
              : (m.me?.score ?? 0);
            const joining = join.isPending && join.variables === m.id;
            return (
              <View key={m.id}>
                {i ? <Hairline inset={60} /> : null}
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={`${m.title}: ${m.joined ? `${score} of ${goal} ${tgif ? 'km' : 'days'}` : 'not joined'}`}
                  onPress={() => router.push(`/challenges/marathon/${m.id}`)}
                  haptic="light"
                  scaleTo={0.985}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 14,
                    minHeight: 72,
                    paddingVertical: 12,
                  }}
                >
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 23,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: TONE.action.soft,
                    }}
                  >
                    <Icon name={tgif ? 'zap' : 'refresh'} size={20} color={TONE.action.ink} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 16,
                        lineHeight: 21,
                        fontFamily: t.font.family.medium,
                        color: INK.title,
                      }}
                    >
                      {m.title}
                    </Text>
                    <Text
                      style={{
                        fontSize: 13.5,
                        lineHeight: 18,
                        fontFamily: t.font.family.regular,
                        color: INK.meta,
                      }}
                    >
                      {m.joined
                        ? m.me?.completed
                          ? 'Done'
                          : `${Math.min(score, goal)} of ${goal} ${tgif ? 'km' : 'days'}`
                        : 'Free entry'}
                    </Text>
                    {m.joined ? <ProgressLine share={Math.min(1, score / goal)} /> : null}
                  </View>
                  {!m.joined ? (
                    <NeuButton
                      label={joining ? 'Joining…' : 'Join'}
                      height={44}
                      disabled={joining}
                      accessibilityLabel={`Join ${m.title}`}
                      onPress={() =>
                        join.mutate(m.id, {
                          onError: (e) => Alert.alert("Couldn't join", errorMessage(e)),
                        })
                      }
                    />
                  ) : (
                    <Icon name="chevronRight" size={16} color={INK.faint} />
                  )}
                </PressableScale>
              </View>
            );
          })}
        </View>
      </Section>
    </Enter>
  );
}

/** ready: allowed and precise; coarse: allowed, approximate only; ask: not allowed yet; off: location is off for the phone. */
type Gps = 'ready' | 'coarse' | 'ask' | 'off' | null;

/** A location fix for the map: where, how accurate (metres), and whether it is a fresh one or the phone's last known. */
interface Fix {
  p: LngLat;
  acc: number | null;
  fresh: boolean;
}

const toFix = (loc: Location.LocationObject, fresh: boolean): Fix => ({
  p: [loc.coords.longitude, loc.coords.latitude],
  acc: loc.coords.accuracy ?? null,
  fresh,
});

/** The GPS chip on the map, in plain words. Only what needs attention takes the warning colour. */
function gpsWords(
  gps: Gps,
  fix: Fix | null,
): { text: string; warn?: boolean; label?: string } | null {
  if (gps === 'off')
    return {
      text: 'Location is off',
      warn: true,
      label: 'Location is off for your phone. Turn it on',
    };
  if (gps === 'ask') return { text: 'GPS starts when you start' };
  if (gps === 'coarse')
    return {
      text: 'Approximate location only',
      warn: true,
      label: 'FitCraft has only approximate location, so routes will be rough. Opens settings to allow precise location',
    };
  if (gps !== 'ready') return null;
  if (!fix || !fix.fresh) return { text: 'Finding GPS…' };
  if (fix.acc != null && fix.acc > 25) return { text: 'Weak GPS — try open sky', warn: true };
  return { text: `GPS ready · ±${Math.max(1, Math.round(fix.acc ?? 5))} m` };
}

function GpsChip({ gps, fix }: { gps: Gps; fix: Fix | null }) {
  const t = useTheme();
  const w = gpsWords(gps, fix);
  if (!w) return <View />;
  const body = (
    <LiquidGlass
      radius={20}
      variant="clear"
      style={{
        height: 40,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 14,
      }}
    >
      {gps === 'ready' && !fix?.fresh ? (
        <AnimatedIcon preset="gps" active size={16} color={TONE.move.ink} />
      ) : (
        <Icon
          name={w.warn ? 'alert' : 'navigation'}
          size={15}
          color={w.warn ? t.colors.warning : gps === 'ready' && fix?.fresh ? TONE.action.ink : INK.muted}
        />
      )}
      <Text
        numberOfLines={1}
        style={{
          fontSize: 14,
          lineHeight: 19,
          fontFamily: t.font.family.medium,
          color: w.warn ? t.colors.warning : '#F4F8FC',
        }}
      >
        {w.text}
      </Text>
    </LiquidGlass>
  );
  if (gps === 'off' || gps === 'coarse') {
    return (
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={w.label}
        onPress={() => (gps === 'off' ? void turnOnLocation() : openAppSettings())}
        haptic="light"
        style={{ flexShrink: 1 }}
      >
        {body}
      </PressableScale>
    );
  }
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={w.text.replace('±', 'accurate to ')}
      accessibilityLiveRegion="polite"
      style={{ flexShrink: 1 }}
    >
      {body}
    </View>
  );
}

/** "Follow a route" (or the one you chose) and "Plan a route". */
function RouteRows() {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const followed = useFollowedRoute();
  const q = useRoutes();
  const n = q.data?.length ?? 0;
  const saved = q.isSuccess
    ? n
      ? `${n} saved ${n === 1 ? 'route' : 'routes'}`
      : 'Save one from an activity, or plan one'
    : 'Your saved routes';
  return (
    <Enter index={1}>
      <Section title="Routes" action="All routes" onAction={() => router.push('/routes')}>
        <View>
          {followed ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                minHeight: 72,
                paddingVertical: 12,
              }}
            >
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Following ${followed.name}, ${formatDistance(followed.distanceM, units)}. Choose another route`}
                onPress={() => router.push({ pathname: '/routes', params: { pick: '1' } })}
                haptic="light"
                scaleTo={0.985}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 }}
              >
                <View
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 23,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: TONE.move.soft,
                  }}
                >
                  <Icon name="navigation" size={20} color={TONE.move.ink} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 16,
                      lineHeight: 21,
                      fontFamily: t.font.family.medium,
                      color: INK.title,
                    }}
                  >
                    {followed.name}
                  </Text>
                  <Text
                    numberOfLines={2}
                    style={{
                      fontSize: 13.5,
                      lineHeight: 19,
                      fontFamily: t.font.family.regular,
                      color: INK.meta,
                    }}
                  >
                    {formatDistance(followed.distanceM, units)} · on your map while you record
                  </Text>
                </View>
              </PressableScale>
              <QuietAction
                label="Stop"
                accessibilityLabel={`Stop following ${followed.name}`}
                onPress={() => followRoute(null)}
              />
            </View>
          ) : (
            <LinkRow
              icon="navigation"
              tone="move"
              title="Follow a route"
              lines={[saved]}
              label={`Follow a route. ${saved}`}
              onPress={() => router.push({ pathname: '/routes', params: { pick: '1' } })}
            />
          )}
          <Hairline inset={60} />
          <LinkRow
            icon="pin"
            tone="action"
            title="Plan a route"
            lines={['Tap points on the map and FitCraft finds the paths']}
            label="Plan a route"
            onPress={() => router.push('/routes/plan')}
          />
        </View>
      </Section>
    </Enter>
  );
}

/** Record: the map around you, the sport, hold to start; then routes, sensors and what this session earns. */
export default function RecordTab() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const [sport, setSport] = useState<Sport>(() => recentSports()[0] ?? 'run');
  // Recent sports first, topped up with the usual picks; fixed for the visit so chips don't jump about.
  const [quick] = useState<Sport[]>(() =>
    [...new Set([...recentSports(), ...DEFAULT_SPORTS])].slice(0, QUICK_PICKS),
  );
  const [picker, setPicker] = useState(false);
  const [gps, setGps] = useState<Gps>(null);
  const [fix, setFix] = useState<Fix | null>(null);
  // The map's breathing halo only runs while Record is on screen (not under a recording).
  const [focused, setFocused] = useState(true);
  const bleConnected = useBle((b) => b.connected);
  const sports = quick.includes(sport) ? quick : [sport, ...quick];
  const [unfinished, setUnfinished] = useState<RecordingRow | null>(null);
  const map = useRef<StreetMapHandle>(null);
  const followed = useFollowedRoute();
  const guide = useMemo<LngLat[] | null>(() => {
    if (!followed) return null;
    try {
      return toLngLat(decodePolyline(followed.polyline));
    } catch {
      return null;
    }
  }, [followed]);

  // Before a fix: the start of your latest route (privacy-trimmed, no marker), else a dimmed view of your
  // time zone's city, else no map at all, only a soft gradient.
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

  // Your latest route can arrive after the map has started on the quieter view; move there while there is no fix.
  useEffect(() => {
    if (lastArea && !fix) map.current?.center(lastArea, 13);
  }, [lastArea, fix]);

  // Your dot shows as soon as location is allowed: the phone's last known position at once, then a watch.
  // Only while Record is on screen, and only with permission you already gave: never a prompt here.
  // Coming back from Settings (location turned on, precise allowed) checks again.
  useFocusEffect(
    useCallback(() => {
      setUnfinished(recordingDb.getActive());
      setFocused(true);
      let alive = true;
      let watch: Location.LocationSubscription | null = null;
      const begin = () =>
        void checkLocation()
          .then(async (r) => {
            if (!alive) return;
            const allowed = r.foreground === 'granted';
            setGps(!r.services ? 'off' : !allowed ? 'ask' : r.precise === false ? 'coarse' : 'ready');
            if (!r.services || !allowed || watch) return;
            const last = await Location.getLastKnownPositionAsync().catch(() => null);
            if (alive && last) setFix((f) => f ?? toFix(last, false));
            const sub = await Location.watchPositionAsync(
              { accuracy: Location.Accuracy.High, timeInterval: 2000, distanceInterval: 2 },
              (loc) => {
                if (alive) setFix(toFix(loc, true));
              },
              () => undefined,
            );
            if (alive && !watch) watch = sub;
            else sub.remove();
          })
          .catch(() => setGps(null));
      begin();
      const sub = AppState.addEventListener('change', (st) => {
        if (st === 'active') begin();
      });
      return () => {
        alive = false;
        sub.remove();
        watch?.remove();
        setFocused(false);
      };
    }, []),
  );

  const profile = recordingProfile(sport);
  const startSession = useStartSession();
  const start = () => startSession(sport);
  const name = sportLabel(sport);
  const records =
    profile.mode === 'watch'
      ? `Recorded on your watch: ${profile.hint.toLowerCase()}`
      : `Records ${profile.hint.toLowerCase()}`;
  const outdoor = profile.mode === 'gps';

  // The map fills the top of the screen behind the header; the sport and Hold to start sit on its fade.
  const top = insets.top + 72;
  const mapArea = Math.round(Math.min(380, Math.max(240, winH * 0.36)));
  const under = 250;
  const startAt = fix?.p ?? lastArea ?? zoneCity;
  const quiet = !fix && !lastArea && !!zoneCity;

  return (
    <FrostPage
      title="Record"
      titleIcon="record"
      fallback="/"
      right={
        <LiquidButton
          icon={bleConnected ? 'bluetoothOn' : 'watch'}
          accessibilityLabel="Watches and sensors"
          onPress={() => router.push('/devices')}
        />
      }
      contentStyle={{ gap: 34 }}
    >
      <View style={{ marginTop: -top, marginHorizontal: -20 }}>
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          {startAt ? (
            <StreetMap
              ref={map}
              bare
              camera="follow"
              here={fix?.p ?? null}
              hereAccuracyM={fix?.fresh ? fix.acc : null}
              center={startAt}
              zoom={fix ? 15 : lastArea ? 13 : 11.5}
              followZoom={15}
              quiet={quiet}
              guide={guide}
              pulse={focused}
              padding={{ top, right: 20, bottom: under + 20, left: 20 }}
              style={{ flex: 1 }}
              accessibilityLabel={fix ? 'Map of where you are now' : 'Map'}
              creditsPosition={{ right: 8, top: top + mapArea - 52 }}
              fallback={<View style={{ flex: 1 }} />}
            />
          ) : (
            <LinearGradient
              pointerEvents="none"
              colors={['#202228', canvasBase('base')]}
              locations={[0, 0.85]}
              style={{ flex: 1 }}
            />
          )}
        </View>
        <LinearGradient
          pointerEvents="none"
          colors={[canvasFade('base', 0), canvasFade('base', 0.86), canvasFade('base', 1)]}
          locations={[0, 0.42, 1]}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: under + 90 }}
        />
        <View pointerEvents="box-none" style={{ height: top + mapArea }}>
          <View
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              top: insets.top + 66,
              left: 20,
              right: 20,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            {outdoor ? <GpsChip gps={gps} fix={fix} /> : <View />}
            {fix ? (
              <LiquidButton
                icon="target"
                variant="clear"
                accessibilityLabel="Centre the map on you"
                onPress={() => {
                  map.current?.recenter();
                  void Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
                    .then((loc) => setFix(toFix(loc, true)))
                    .catch(() => undefined);
                }}
              />
            ) : null}
          </View>
        </View>

        <View style={{ gap: 22, paddingBottom: 4 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
            accessibilityRole="radiogroup"
            accessibilityLabel="Sport"
          >
            {sports.map((s) => (
              <SportChip key={s} sport={s} selected={s === sport} onPress={() => setSport(s)} />
            ))}
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`All sports, ${SPORTS.length} in all`}
              haptic="selection"
              onPress={() => setPicker(true)}
              style={chip}
            >
              <Icon name="grid" size={18} color={ACCENT.ink} />
              <Text
                style={{
                  fontSize: 15,
                  lineHeight: 20,
                  fontFamily: t.font.family.medium,
                  color: ACCENT.ink,
                }}
              >
                All sports
              </Text>
            </PressableScale>
          </ScrollView>
          <View style={{ alignItems: 'center', gap: 22, paddingHorizontal: 20 }}>
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Text
                accessibilityRole="header"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  fontSize: 32,
                  lineHeight: 38,
                  letterSpacing: -0.4,
                  fontFamily: t.font.family.semibold,
                  color: INK.title,
                }}
              >
                {name}
              </Text>
              <Text
                style={{
                  fontSize: 15,
                  lineHeight: 21,
                  fontFamily: t.font.family.regular,
                  color: INK.body,
                  textAlign: 'center',
                }}
              >
                {records}
              </Text>
            </View>
            <View style={{ alignItems: 'center', gap: 12 }}>
              <HoldToStart
                label={`Start ${name.toLowerCase()}`}
                hint={
                  profile.mode === 'gps'
                    ? 'Opens location permission, then starts recording'
                    : profile.mode === 'watch'
                      ? 'Explains how to record this on a watch'
                      : 'Starts a live workout without GPS'
                }
                disabled={!!unfinished}
                onStart={start}
              />
              {unfinished ? (
                <Text
                  style={{
                    fontSize: 14,
                    lineHeight: 20,
                    fontFamily: t.font.family.regular,
                    color: INK.muted,
                    textAlign: 'center',
                  }}
                >
                  Finish or discard the open recording first.
                </Text>
              ) : null}
            </View>
          </View>
        </View>
      </View>
      <SportPicker
        visible={picker}
        value={sport}
        onChange={setSport}
        onClose={() => setPicker(false)}
        title="Choose a sport"
      />

      <OutboxBanner />

      {unfinished ? (
        <Enter>
          <GlassCard radius={28} style={{ padding: 20, gap: 14 }}>
            <StateLine
              strong
              icon={unfinished.state === 'recording' ? 'record' : 'pause'}
              text={unfinished.state === 'recording' ? 'Recording in progress' : 'Paused'}
            />
            <View style={{ gap: 4 }}>
              <Text
                style={{
                  fontSize: 22,
                  lineHeight: 28,
                  fontFamily: t.font.family.semibold,
                  color: INK.title,
                }}
              >
                {sportLabel(unfinished.sport)}
              </Text>
              <Text
                style={{
                  fontSize: 14,
                  lineHeight: 20,
                  fontFamily: t.font.family.regular,
                  color: INK.muted,
                }}
              >
                Started {new Date(unfinished.started_at).toLocaleString()} ·{' '}
                {formatDuration(activeElapsedMs(unfinished) / 1000)} ·{' '}
                {recordingDb.pointCount(unfinished.id)} GPS points saved on this phone
              </Text>
            </View>
            <NeuButton
              label={unfinished.state === 'recording' ? 'Open' : 'Resume'}
              icon="play"
              wellIcon
              height={54}
              onPress={() =>
                router.push(unfinished.kind === 'indoor' ? '/record/indoor' : '/record/live')
              }
            />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <QuietAction label="Finish and save" onPress={() => router.push('/record/save')} />
              <QuietAction
                label="Discard"
                danger
                onPress={() =>
                  Alert.alert(
                    'Discard this recording?',
                    'The GPS track saved on this phone will be deleted. This cannot be undone.',
                    [
                      { text: 'Keep', style: 'cancel' },
                      {
                        text: 'Discard',
                        style: 'destructive',
                        onPress: () =>
                          void discardRecording(unfinished.id).then(() => setUnfinished(null)),
                      },
                    ],
                  )
                }
              />
            </View>
          </GlassCard>
        </Enter>
      ) : null}

      {outdoor ? <RouteRows /> : null}

      <Enter index={1}>
        <View style={{ gap: 20 }}>
          <View>
            {outdoor ? null : (
              <>
                <StatusRow icon="check" title="No GPS needed" />
                <Hairline inset={32} />
              </>
            )}
            <StatusRow
              icon={bleConnected ? 'heartbeat' : 'watch'}
              title={bleConnected ? `${bleConnected.name} connected` : 'No sensor connected'}
              detail={
                bleConnected ? 'Heart rate is saved with your recording.' : `${profile.sensors}.`
              }
              label={
                bleConnected
                  ? `${bleConnected.name} connected. Watches and sensors`
                  : 'No sensor connected. Watches and sensors'
              }
              onPress={() => router.push('/devices')}
            />
            {profile.mode === 'watch' ? null : <Hairline inset={32} />}
            {outdoor ? (
              <StatusRow icon="lock" title="Keeps recording when your phone is locked" />
            ) : profile.mode === 'watch' ? null : (
              <StatusRow icon="info" title="Keep FitCraft open for sensor data" />
            )}
          </View>

          {outdoor ? (
            <Text
              style={{
                fontSize: 13.5,
                lineHeight: 19,
                fontFamily: t.font.family.regular,
                color: INK.meta,
                textAlign: 'center',
                paddingHorizontal: 8,
              }}
            >
              Your route stays private until you share it. Recorded routes count as verified proof
              of movement.
            </Text>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NeuButton
              label="Sessions"
              icon="lotus"
              height={50}
              onPress={() => router.push('/move')}
              style={{ flex: 1 }}
            />
            <NeuButton
              label="Log manually"
              icon="edit"
              height={50}
              onPress={() => router.push('/record/manual')}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </Enter>

      <SessionExtras sport={sport} timed={profile.mode !== 'gps' && !bleConnected} />
      <MissionStrip />
    </FrostPage>
  );
}
