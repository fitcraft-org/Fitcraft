import { decodePolyline } from '@fitcraft/geo';
import type { Achievement, AchievementKey, Activity, PersonalRecordKey, Post, ProfileInsights } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { INK } from '@/components/activity/Parts';
import { ACCENT, GlassCard, TONE, type Tone } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { sportPhoto } from '@/components/frost/SessionDial';
import { Icon } from '@/components/Icon';
import { REEL_STATE_SHORT, ReelStateBand } from '@/components/reels/Parts';
import { PressableScale, Text } from '@/components/ui';
import { reelLength } from '@/features/reels/format';
import { useOwnReelExploreState } from '@/features/reels/queries';
import { clock, RECORD_LABEL, recordDelta, recordValue, shortDate, spokenRecord } from '@/features/profile/insights';
import { sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

const DAY = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * Simple view: the last 7 days as large dots and one sentence. Reads at a
 * glance, and tapping it explains what the dots mean.
 */
export function SimpleWeek({
  insights,
  self,
  firstName,
  onExplain,
  tone,
  inset = true,
}: {
  insights: ProfileInsights;
  self: boolean;
  firstName: string;
  onExplain: (k: string) => void;
  /** Set where this card is the hero of its screen. */
  tone?: Tone;
  /** Keeps the page margin; off when the parent already has one. */
  inset?: boolean;
}) {
  const t = useTheme();
  const last7 = insights.orbit.slice(-7);
  const active = last7.filter(Boolean).length;
  const weekly = insights.momentum.weekly;
  const thisWeek = weekly.at(-1) ?? 0;
  const prev = weekly.slice(-5, -1);
  const usual = prev.length ? Math.round(prev.reduce((s, v) => s + v, 0) / prev.length) : 0;
  const diff = thisWeek - usual;
  const today = new Date();
  // Weekday letters for the last 7 days, ending today.
  const letters = Array.from({ length: 7 }, (_, i) => DAY[(new Date(today.getTime() - (6 - i) * 86_400_000).getDay() + 6) % 7]!);
  const who = self ? 'You' : firstName;
  const compare = usual === 0 ? '' : Math.abs(diff) < Math.max(10, usual * 0.1) ? ', about the same as a usual week' : diff > 0 ? `, ${diff} more than a usual week` : `, ${-diff} fewer than a usual week`;
  return (
    <Pressable accessibilityRole="button" accessibilityHint="Explains this card" onPress={() => onExplain('week')} style={({ pressed }) => ({ marginHorizontal: inset ? 20 : 0, transform: [{ scale: pressed ? 0.99 : 1 }] })}>
      <GlassCard radius={28} tone={tone} style={{ padding: 22 }}>
        {/* The label stays neutral; the card's corner light and the day ticks carry the tone. */}
        <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: '#A9B6C6' }}>This week</Text>
        <Text style={{ marginTop: 6, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: '#F4F8FC' }}>
          {active === 0 ? `${who} had a quiet week` : `${who} moved on ${active} ${active === 1 ? 'day' : 'days'}`}
        </Text>
        <View style={{ marginTop: 20, flexDirection: 'row', justifyContent: 'space-between' }}>
          {last7.map((on, i) => (
            <View key={i} style={{ alignItems: 'center', gap: 6 }}>
              <View style={[styles.dayDot, on ? { backgroundColor: TONE.move.ink, borderColor: TONE.move.ink } : null, i === 6 && !on ? { borderColor: TONE.move.ink } : null]}>
                {on ? <Icon name="check" size={13} color="#141519" /> : null}
              </View>
              <Text style={{ fontSize: 13, lineHeight: 16, fontFamily: i === 6 ? t.font.family.semibold : t.font.family.regular, color: i === 6 ? '#F4F8FC' : '#9AA8BA' }}>{letters[i]}</Text>
            </View>
          ))}
        </View>
        <Text style={{ marginTop: 18, fontSize: 16, lineHeight: 23, fontFamily: t.font.family.regular, color: '#D6DEE8' }}>
          {thisWeek} minutes of movement{compare}.
        </Text>
      </GlassCard>
    </Pressable>
  );
}

// ---------------------------------------------------------------- tabs

export type ProfileTab = 'posts' | 'activities' | 'records';
const TABS: { key: ProfileTab; label: string }[] = [
  { key: 'posts', label: 'Posts' },
  { key: 'activities', label: 'Activities' },
  { key: 'records', label: 'Records' },
];

/** Posts · Activities · Records, with a short underline on the open one. */
export function ProfileTabs({ value, onChange, large }: { value: ProfileTab; onChange: (t: ProfileTab) => void; large?: boolean }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'center', gap: 4 }}>
      {TABS.map((tab) => {
        const on = tab.key === value;
        return (
          <Pressable key={tab.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(tab.key)} style={[styles.tab, large ? { height: 52 } : null]}>
            <Text style={{ fontSize: large ? 16 : 15, lineHeight: large ? 21 : 20, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? INK.title : INK.meta }}>{tab.label}</Text>
            <View style={[styles.underline, { opacity: on ? 1 : 0 }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------- posts grid

/** A route drawn small, fitted to the tile. */
function RouteTile({ polyline, size, color }: { polyline: string; size: number; color: string }) {
  const d = useMemo(() => {
    try {
      const pts = decodePolyline(polyline);
      if (pts.length < 2) return null;
      const lats = pts.map((p) => p.lat);
      const lngs = pts.map((p) => p.lng);
      const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
      const span = Math.max(maxLat - minLat, maxLng - minLng) || 1;
      const pad = size * 0.2;
      const scale = (size - pad * 2) / span;
      const ox = (size - (maxLng - minLng) * scale) / 2;
      const oy = (size - (maxLat - minLat) * scale) / 2;
      return pts.map((p, i) => `${i ? 'L' : 'M'}${(ox + (p.lng - minLng) * scale).toFixed(1)} ${(oy + (maxLat - p.lat) * scale).toFixed(1)}`).join(' ');
    } catch {
      return null;
    }
  }, [polyline, size]);
  if (!d) return null;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Svg width={size} height={size}>
        <Path d={d} fill="none" stroke={color} strokeOpacity={0.25} strokeWidth={6} strokeLinejoin="round" strokeLinecap="round" />
        <Path d={d} fill="none" stroke={color} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

const Tile = memo(function Tile({ post, size }: { post: Post; size: number }) {
  const t = useTheme();
  const router = useRouter();
  const video = post.video ?? null;
  const photo = video ? (video.posterUrl ?? undefined) : post.mediaUrls[0];
  const route = !video && !photo && post.linked?.polyline ? post.linked.polyline : null;
  // Your own reel that isn't in Explore yet (in review, or held) says so on its tile.
  const reelState = useOwnReelExploreState(post);
  const stateWords = reelState && reelState !== 'approved' ? REEL_STATE_SHORT[reelState].label : null;
  const label = video
    ? `Reel, ${reelLength(video.durationSeconds)}${stateWords ? `. ${stateWords}` : ''}${post.body ? `: ${post.body}` : ''}`
    : photo
      ? `Photo post${post.body ? `: ${post.body}` : ''}`
      : route
        ? `Activity: ${post.linked?.title ?? ''}`
        : `Post: ${post.body}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push(video ? `/reels/${post.id}` : `/post/${post.id}`)} style={({ pressed }) => [{ width: size, height: size, opacity: pressed ? 0.85 : 1 }]}>
      {video ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#16171B' }]}>
          {photo ? <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={post.id} /> : null}
          <LinearGradient pointerEvents="none" colors={['rgba(10,11,14,0)', 'rgba(10,11,14,0.6)']} locations={[0.6, 1]} style={StyleSheet.absoluteFill} />
          <View pointerEvents="none" style={{ position: 'absolute', right: 8, top: 8 }}>
            <Icon name="play" size={16} color="#FFFFFF" filled />
          </View>
          {stateWords ? (
            <ReelStateBand state={reelState} />
          ) : (
            <Text pointerEvents="none" style={{ position: 'absolute', left: 8, bottom: 6, fontFamily: t.font.family.metric, fontSize: 13, lineHeight: 17, color: '#FFFFFF', fontVariant: ['tabular-nums'] }}>
              {reelLength(video.durationSeconds)}
            </Text>
          )}
        </View>
      ) : photo ? (
        <>
          <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={post.id} />
          {post.mediaUrls.length > 1 ? (
            <View style={{ position: 'absolute', right: 8, top: 8 }}>
              <Svg width={16} height={16} viewBox="0 0 24 24">
                <Path d="M10 7h7a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3z" fill="none" stroke="#FFFFFF" strokeWidth={1.6} />
                <Path d="M4 16V7a3 3 0 0 1 3-3h9" fill="none" stroke="#FFFFFF" strokeOpacity={0.7} strokeWidth={1.6} />
              </Svg>
            </View>
          ) : null}
        </>
      ) : route ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#1C1E23' }]}>
          <LinearGradient colors={['rgba(255,255,255,0.06)', 'rgba(255,255,255,0)']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
          <RouteTile polyline={route} size={size} color={ACCENT.ink} />
          <Text style={{ position: 'absolute', left: 10, right: 10, bottom: 8, fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: '#C8D3E0' }} numberOfLines={1}>
            {(post.linked?.subtitle ?? '').split(' · ')[0]}
          </Text>
        </View>
      ) : (
        <View style={[StyleSheet.absoluteFill, { padding: 12, justifyContent: 'space-between', backgroundColor: '#1C1E23' }]}>
          <LinearGradient colors={['rgba(255,255,255,0.06)', 'rgba(255,255,255,0)']} style={StyleSheet.absoluteFill} />
          <Text numberOfLines={3} style={{ fontFamily: t.font.family.medium, fontSize: 15, lineHeight: 20, color: INK.title }}>
            {post.body}
          </Text>
          <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: '#A9B6C6' }}>{post.kudosCount} likes</Text>
        </View>
      )}
    </Pressable>
  );
});

/** Three columns, edge to edge inside the margins, with the outer corners rounded. */
export function PostGrid({ posts }: { posts: Post[] }) {
  const { width } = useWindowDimensions();
  const size = Math.floor((Math.min(width, 520) - 40 - 6) / 3);
  return (
    <View style={{ borderRadius: 22, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', gap: 3, alignSelf: 'center', width: size * 3 + 6 }}>
      {posts.map((p) => (
        <Tile key={p.id} post={p} size={size} />
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- activities

/** Sessions grouped by month: a photo, a title, the day and the main number in white. */
export function ActivityList({ activities, simple }: { activities: Activity[]; simple?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const groups = useMemo(() => {
    const out: { month: string; items: Activity[] }[] = [];
    for (const a of activities) {
      const month = new Date(a.startedAt).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
      const last = out[out.length - 1];
      if (last && last.month === month) last.items.push(a);
      else out.push({ month, items: [a] });
    }
    return out;
  }, [activities]);
  const thisYear = String(new Date().getFullYear());
  return (
    <View style={{ marginHorizontal: 20, gap: 32 }}>
      {groups.map((g) => (
        <View key={g.month} style={{ gap: 6 }}>
          <SectionLabel title={g.month.endsWith(thisYear) ? g.month.split(' ')[0]! : g.month} right={`${g.items.length} ${g.items.length === 1 ? 'session' : 'sessions'}`} style={{ marginHorizontal: 2 }} />
          <View>
            {g.items.map((a, i) => {
              const isDist = a.distanceM > 0;
              const minutes = Math.round(a.movingSeconds / 60);
              const value = isDist ? (a.distanceM / 1000).toFixed(simple ? 1 : 2) : String(minutes);
              const unit = isDist ? 'km' : 'min';
              return (
                <PressableScale
                  key={a.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${a.title}, ${sportLabel(a.sport)}, ${value} ${unit}`}
                  onPress={() => router.push(`/activity/${a.id}`)}
                  scaleTo={0.985}
                  haptic="light"
                  style={[styles.row, i ? styles.ruleTop : null]}
                >
                  <Image source={sportPhoto(a.sport)} style={styles.thumb} contentFit="cover" />
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
                      {a.title}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: simple ? 14 : 13, lineHeight: simple ? 19 : 17, fontFamily: t.font.family.meta, color: INK.meta }}>
                      {simple
                        ? `${new Date(a.startedAt).toLocaleDateString('en-IN', { weekday: 'long' })} · ${sportLabel(a.sport)} · ${minutes} min`
                        : `${new Date(a.startedAt).toLocaleDateString('en-IN', { weekday: 'short' })} · ${sportLabel(a.sport)} · ${clock(a.movingSeconds)}`}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                    <Text style={{ fontFamily: t.font.family.metric, fontSize: 22, lineHeight: 27, color: INK.title, fontVariant: ['tabular-nums'] }}>{value}</Text>
                    <Text style={{ width: 28, fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{unit}</Text>
                  </View>
                </PressableScale>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- records

const ORDER = ['run_1k', 'run_5k', 'run_10k', 'run_half', 'longest_run', 'longest_ride', 'biggest_climb'] as const;
const SIMPLE_NAME: Record<PersonalRecordKey, string> = {
  run_1k: 'Fastest 1 km',
  run_5k: 'Fastest 5 km',
  run_10k: 'Fastest 10 km',
  run_half: 'Fastest half marathon',
  longest_run: 'Longest run',
  longest_ride: 'Longest ride',
  biggest_climb: 'Biggest climb',
};

/** 12 Nov. */
export function dayMonth(localDate: string) {
  const [d, m] = shortDate(localDate).split(' ');
  return `${d} ${m ? m.charAt(0) + m.slice(1).toLowerCase() : ''}`;
}

export const ACHIEVEMENT_PATH: Record<AchievementKey, string> = {
  first_5k: 'M5 21V4M5 4h11l-2 4 2 4H5',
  early_riser: 'M3 18h18M7 18a5 5 0 0 1 10 0M12 7V4M5.6 10.6L4 9M18.4 10.6L20 9',
  streak_4w: 'M12 21c-3.9 0-7-2.7-7-6.5 0-3 2-5 3.5-6.5.3 2 1.5 3 2.5 3 0-3 1-6 4-8 0 3 4 5.5 4 11.5 0 3.8-3.1 6.5-7 6.5z',
  km_500: 'M6 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
  club_finisher: 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.6',
  half_marathon: 'M12 9a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM8.5 9.5L6 3h4l2 4 2-4h4l-2.5 6.5',
};

export function achievementText(a: Achievement): { name: string; sub: string } {
  const done = a.earned && a.earnedOn ? `Earned ${dayMonth(a.earnedOn)}` : null;
  switch (a.key) {
    case 'first_5k':
      return { name: 'First 5 km', sub: done ?? 'Run 5 km' };
    case 'early_riser':
      return { name: 'Early riser', sub: done ?? `${a.current}/${a.target} before 7 AM` };
    case 'streak_4w':
      return { name: '4-week streak', sub: done ?? `Best ${a.current}/${a.target} days` };
    case 'km_500':
      return { name: `${a.target} km`, sub: done ?? `${Math.round(a.current)} / ${a.target}` };
    case 'club_finisher':
      return { name: 'Club finisher', sub: done ?? `Day ${a.current} of ${a.target}` };
    case 'half_marathon':
      return { name: 'Half marathon', sub: done ?? `${a.current.toFixed(1)} / ${a.target} km` };
  }
}

const Medal = memo(function Medal({ a }: { a: Achievement }) {
  const t = useTheme();
  const { name, sub } = achievementText(a);
  // Badges are wins: sage, and a tick so an earned badge never reads by colour alone.
  const ink = TONE.reward.ink;
  const share = Math.max(0, Math.min(1, a.target ? a.current / a.target : 0));
  const r = 27;
  const c = 2 * Math.PI * r;
  return (
    <View accessible accessibilityLabel={`${name}, ${a.earned ? 'earned' : 'not yet'}, ${sub}`} style={styles.medalTile}>
      <View style={{ width: 58, height: 58, alignItems: 'center', justifyContent: 'center' }}>
        <View style={StyleSheet.absoluteFill}>
          <Svg width={58} height={58}>
            <Circle cx={29} cy={29} r={r} fill={a.earned ? ink : 'rgba(255,255,255,0.03)'} fillOpacity={a.earned ? 0.16 : 1} stroke={a.earned ? ink : 'rgba(255,255,255,0.1)'} strokeOpacity={a.earned ? 0.7 : 1} strokeWidth={a.earned ? 1.5 : 2} />
            {!a.earned && share > 0 ? <Circle cx={29} cy={29} r={r} fill="none" stroke={ink} strokeWidth={2} strokeLinecap="round" strokeDasharray={`${share * c} ${c}`} transform="rotate(-90 29 29)" /> : null}
          </Svg>
        </View>
        <View style={{ width: 23, height: 23 }}>
          <Svg width={23} height={23} viewBox="0 0 24 24">
            <Path d={ACHIEVEMENT_PATH[a.key]} fill="none" stroke={a.earned ? ink : INK.faint} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </View>
        {a.earned ? (
          <View style={styles.medalTick}>
            <Icon name="check" size={11} color="#141519" />
          </View>
        ) : null}
      </View>
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: a.earned ? INK.title : INK.body }}>
          {name}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>
          {sub}
        </Text>
      </View>
    </View>
  );
});

/** Personal records with how far each one moved, then achievements. Simple uses plain words and bigger type. */
export function RecordsPanel({ insights, simple }: { insights: ProfileInsights; simple?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const byKey = new Map(insights.records.map((r) => [r.key, r]));
  // Only records that exist: a mark you haven't set yet is not a row of dashes.
  const keys = ORDER.filter((k) => byKey.has(k));
  const newest = [...insights.records].sort((a, b) => b.localDate.localeCompare(a.localDate))[0];
  const earned = insights.achievements.filter((a) => a.earned).length;

  return (
    <View style={{ marginHorizontal: 20, gap: 34 }}>
      <View style={{ gap: 6 }}>
        <SectionLabel title={simple ? 'Your bests' : 'Personal records'} right={keys.length ? 'Tap one to open the session' : undefined} style={{ marginHorizontal: 2 }} />
        {keys.length ? (
          <View>
            {keys.map((k, i) => {
              const r = byKey.get(k)!;
              const v = recordValue(r);
              const delta = recordDelta(r);
              const isNew = r === newest && r.previous != null;
              if (simple) {
                return (
                  <PressableScale key={k} accessibilityRole="button" accessibilityLabel={`${SIMPLE_NAME[k]}: ${spokenRecord(k, r.value)}${isNew ? ', new best' : ''}, ${dayMonth(r.localDate)}`} onPress={() => router.push(`/activity/${r.activityId}`)} scaleTo={0.985} haptic="light" style={[styles.simpleRow, i ? styles.ruleTop : null]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.body }}>{SIMPLE_NAME[k]}</Text>
                      <Text style={{ fontSize: 20, lineHeight: 26, fontFamily: t.font.family.metric, color: INK.title }}>{spokenRecord(k, r.value)}</Text>
                    </View>
                    {isNew ? <NewBest /> : <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.meta, color: INK.meta }}>{dayMonth(r.localDate)}</Text>}
                  </PressableScale>
                );
              }
              return (
                <PressableScale
                  key={k}
                  accessibilityRole="button"
                  accessibilityLabel={`${RECORD_LABEL[k]} record ${v.value} ${v.unit}${delta ? `, ${delta}` : ''}, ${shortDate(r.localDate)}`}
                  onPress={() => router.push(`/activity/${r.activityId}`)}
                  scaleTo={0.985}
                  haptic="light"
                  style={[styles.recordRow, i ? styles.ruleTop : null]}
                >
                  <Text numberOfLines={1} style={{ width: 104, fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 20, color: INK.body }}>
                    {RECORD_LABEL[k]}
                  </Text>
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                    <Text style={{ fontFamily: t.font.family.metric, fontSize: 20, lineHeight: 25, color: INK.title, fontVariant: ['tabular-nums'] }}>{v.value}</Text>
                    {v.unit ? <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{v.unit}</Text> : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 3 }}>
                    {isNew ? <NewBest label={delta ? `${delta} · New` : 'New'} /> : <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.body }}>{delta ?? 'First'}</Text>}
                    <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.meta }}>{dayMonth(r.localDate)}</Text>
                  </View>
                </PressableScale>
              );
            })}
          </View>
        ) : (
          <View style={{ paddingTop: 8, paddingHorizontal: 2, gap: 4 }}>
            <Text style={{ fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>No records yet</Text>
            <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.muted }}>A run or ride with GPS sets the first ones.</Text>
          </View>
        )}
      </View>

      <View style={{ gap: 14 }}>
        <SectionLabel title={simple ? 'Badges' : 'Achievements'} right={`${earned} of ${insights.achievements.length} earned`} style={{ marginHorizontal: 2 }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 22 }}>
          {insights.achievements.map((a) => (
            <Medal key={a.key} a={a} />
          ))}
        </View>
      </View>
    </View>
  );
}

/** "New best": a sage mark beside neutral words, so it never reads by colour alone. */
function NewBest({ label = 'New best' }: { label?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Icon name="award" size={14} color={TONE.reward.ink} />
      <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.semibold, color: INK.title }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tab: { width: 104, height: 48, alignItems: 'center', justifyContent: 'center' },
  underline: { position: 'absolute', bottom: 6, width: 20, height: 2, borderRadius: 1, backgroundColor: ACCENT.ink },
  dayDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.03)', alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: 76, paddingVertical: 14, paddingHorizontal: 2, flexDirection: 'row', alignItems: 'center', gap: 14 },
  ruleTop: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  thumb: { width: 48, height: 48, borderRadius: 15 },
  recordRow: { minHeight: 64, paddingVertical: 12, paddingHorizontal: 2, flexDirection: 'row', alignItems: 'center', gap: 10 },
  simpleRow: { minHeight: 72, paddingVertical: 12, paddingHorizontal: 2, flexDirection: 'row', alignItems: 'center', gap: 12 },
  medalTile: { width: '33.33%', paddingHorizontal: 4, alignItems: 'center', gap: 10 },
  medalTick: { position: 'absolute', right: 0, bottom: 0, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.ink, borderWidth: 2, borderColor: '#141519' },
});
