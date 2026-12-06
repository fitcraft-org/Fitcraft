import type { ChallengeSummary, Journey, MyProgress, PactSummary, ProfileInsights, ProgressRange, ProgressWindow, Sport } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Path, Stop, LinearGradient as SvgGradient } from 'react-native-svg';

import { INK } from '@/components/activity/Parts';
import { CardWell } from '@/components/frost/CardParts';
import { ACCENT, GlassCard, NeuButton, NeuSegment, TONE, WELL } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { SimpleWeek } from '@/components/profile/ProfileSections';
import { PressableScale, Text } from '@/components/ui';
import { monthName, useGoals, useRecaps, useWeeklySummary } from '@/features/goals/queries';
import { clock, isTimed, RECORD_LABEL, recordDelta, recordValue, shortDate, spokenRecord, spokenSeconds } from '@/features/profile/insights';
import { pace, riegel } from '@/features/progress/queries';
import { sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

import { GoalCard, YourGoals } from './Goals';

/** A card's label (a few words, sentence case), and the quiet meta line beside or under it. */
const LABEL = { fontSize: 15, lineHeight: 20, color: '#A9B6C6' } as const;
/** Movement progress draws in apricot; the Body tab in lavender. */
const MOVE = TONE.move.ink;
const META = { fontSize: 13, lineHeight: 17, color: '#8B97A8' } as const;

/** "20 NOV" -> "20 Nov". */
const titleMonth = (s: string) => s.replace(/\b([A-Z])([A-Z]+)\b/g, (_, a: string, b: string) => a + b.toLowerCase());

/** A calm card for "not enough data yet": one line and an optional hint. */
export function QuietCard({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  const t = useTheme();
  return (
    <GlassCard radius={26} style={{ padding: 20 }}>
      <Text style={{ fontSize: 17, lineHeight: 23, fontFamily: t.font.family.semibold, color: '#EEF3F9' }}>{title}</Text>
      {body ? <Text style={{ marginTop: 4, fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: '#A9B6C6' }}>{body}</Text> : null}
      {children}
    </GlassCard>
  );
}

/** The heading of a Detailed card: a short grey label and an optional quiet note on the right. */
function CardLabel({ children, right }: { children: string; right?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text accessibilityRole="header" style={[LABEL, { flex: 1, fontFamily: t.font.family.label }]}>
        {children}
      </Text>
      {right ? <Text style={[META, { fontFamily: t.font.family.meta }]}>{right}</Text> : null}
    </View>
  );
}

// ================================================================ Simple

/** Local date N days back, as YYYY-MM-DD. */
function daysAgoISO(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Simple view: four short cards in plain words, each one idea, each tappable for its meaning. */
export function SimpleProgress({ progress, insights, onExplain, onDetails }: { progress: MyProgress | undefined; insights: ProfileInsights | undefined; onExplain: (k: string) => void; onDetails: () => void }) {
  const t = useTheme();
  const since = progress?.sinceStart;
  const monthName = since ? new Date(`${since.firstOn.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { month: 'long' }) : '';
  const sinceLines: string[] = [];
  if (since) {
    const dThen = Math.round(since.then.activeDays / 4);
    const dNow = Math.round(since.now.activeDays / 4);
    sinceLines.push(dNow > dThen ? `You move ${dNow} days a week now, up from ${dThen}.` : dNow === dThen ? `You still move about ${dNow} days a week. Steady is good.` : `You move ${dNow} days a week now. Earlier it was ${dThen}.`);
    if (since.then.runPaceSecPerKm && since.now.runPaceSecPerKm && since.then.runPaceSecPerKm - since.now.runPaceSecPerKm >= 5)
      sinceLines.push(`Your runs are ${spokenSeconds(since.then.runPaceSecPerKm - since.now.runPaceSecPerKm)} faster per kilometre.`);
  }
  const cutoff = daysAgoISO(30);
  const best = [...(insights?.records ?? [])].filter((r) => r.localDate >= cutoff).sort((a, b) => b.localDate.localeCompare(a.localDate))[0];
  const ratio = progress?.load.ratio ?? null;
  const goals = useGoals();
  const goal = (goals.data ?? []).find((g) => !g.done) ?? goals.data?.[0];
  const next =
    ratio == null
      ? 'Try for three short sessions this week. Even a 20-minute walk counts.'
      : ratio > 1.3
        ? 'You did a lot this week. Take it easy for a day or two.'
        : ratio < 0.8
          ? 'A lighter week. A 20-minute walk is a good way back in.'
          : 'Keep one session easy this week, and make one a little longer.';

  // One idea each, open on the page; tapping explains the number behind it.
  const block = (key: string, title: string, body: ReactNode, rule: boolean) => (
    <PressableScale key={key} accessibilityRole="button" accessibilityHint="Explains what this means" onPress={() => onExplain(key)} scaleTo={0.99} haptic="light" style={[styles.block, rule ? styles.ruleTop : null]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: '#A9B6C6' }}>{title}</Text>
        <Icon name="info" size={16} color={INK.meta} />
      </View>
      {body}
    </PressableScale>
  );
  const big = (s: string) => <Text style={{ fontSize: 20, lineHeight: 27, fontFamily: t.font.family.semibold, color: '#F4F8FC' }}>{s}</Text>;
  const plain = (s: string) => <Text style={{ fontSize: 16, lineHeight: 24, fontFamily: t.font.family.regular, color: '#D6DEE8' }}>{s}</Text>;

  return (
    <View style={{ gap: 34 }}>
      {insights ? <SimpleWeek insights={insights} self firstName="" onExplain={onExplain} tone="move" inset={false} /> : null}
      <View>
        {block('since', since ? `Since ${monthName}` : 'Since you started', since ? <>{sinceLines.map((l, i) => (i === 0 ? <View key={i}>{big(l)}</View> : <View key={i}>{plain(l)}</View>))}</> : plain('Your first comparison arrives 8 weeks after your first session.'), false)}
        {block('best', 'Your best this month', best ? <>{big(`${spokenRecord(best.key, best.value)}`)}{plain(`${RECORD_LABEL[best.key].charAt(0) + RECORD_LABEL[best.key].slice(1).toLowerCase()}, on ${shortDate(best.localDate).toLowerCase().replace(/ (\w)/, (m) => m.toUpperCase())}.`)}</> : plain('No new bests this month yet. Every session is a chance.'), true)}
        {block('next', 'A good next step', plain(next), true)}
      </View>
      {goal ? (
        <View style={{ gap: 14 }}>
          <SectionLabel title="Your goal" style={{ marginHorizontal: 2 }} />
          <GoalCard goal={goal} simple />
        </View>
      ) : null}
      <RecapsRow />
      <NeuButton label="See all details" icon="trend" wellIcon onPress={onDetails} height={56} />
    </View>
  );
}

// ================================================================ Recaps

/** Monthly recap stories as rings: the newest glows until you open it. */
export function RecapsRow() {
  const t = useTheme();
  const router = useRouter();
  const recaps = useRecaps();
  const list = (recaps.data ?? []).slice(0, 6);
  if (!list.length) return null;
  return (
    <View style={{ gap: 14 }}>
      <SectionLabel title="Monthly recaps" right={`${monthName(list[0]!.month).slice(0, 3)} is ready`} style={{ marginHorizontal: 2 }} />
      <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 2, flexWrap: 'wrap' }}>
        {list.map((r, i) => (
          <PressableScale key={r.month} accessibilityRole="button" accessibilityLabel={`${monthName(r.month, true)} recap, ${r.sessions} sessions${i === 0 ? ', newest' : ''}`} onPress={() => router.push({ pathname: '/recap/[month]', params: { month: r.month } })} haptic="light" style={{ alignItems: 'center', gap: 6 }}>
            <View style={[styles.ring, i === 0 ? { borderColor: ACCENT.ink } : null]}>
              {r.coverUrl ? (
                <Image source={{ uri: r.coverUrl }} style={styles.ringImg} contentFit="cover" />
              ) : (
                <LinearGradient colors={['#2A2D34', '#1C1E23']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.ringImg, { alignItems: 'center', justifyContent: 'center' }]}>
                  <Text style={{ fontFamily: t.font.family.metric, fontSize: 18, lineHeight: 22, color: '#F4F8FC' }}>{monthName(r.month).slice(0, 1)}</Text>
                </LinearGradient>
              )}
            </View>
            <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: i === 0 ? t.font.family.semibold : t.font.family.regular, color: i === 0 ? '#F4F8FC' : '#A9B6C6' }}>{monthName(r.month).slice(0, 3)}</Text>
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

/** Last week in a few sentences: from the assistant when you allow it, otherwise from plain rules. */
function SummaryCard({ fallback }: { fallback: string }) {
  const t = useTheme();
  const summary = useWeeklySummary();
  const s = summary.data;
  const start = s ? new Date(`${s.weekStart}T12:00:00`) : null;
  const end = start ? new Date(start.getTime() + 6 * 86_400_000) : null;
  const range = start && end ? `${shortDate(start.toISOString())}–${shortDate(end.toISOString())}` : '';
  return (
    <GlassCard radius={28} style={{ padding: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={styles.well}>
          <Icon name="sparkle" size={16} color={TONE.calm.ink} filled />
        </View>
        <Text accessibilityRole="header" style={[LABEL, { flex: 1, fontFamily: t.font.family.label }]}>
          Last week
        </Text>
        <Text style={[META, { fontFamily: t.font.family.meta }]}>{titleMonth(range)}</Text>
      </View>
      <Text style={{ marginTop: 14, fontSize: 16, lineHeight: 24, fontFamily: t.font.family.regular, color: '#DCE5EF' }}>{s?.text ?? fallback}</Text>
      <Text style={{ marginTop: 12, fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 18, color: '#8B97A8' }}>
        {s?.source === 'ai' ? 'Written by the FitCraft assistant from your numbers. Not medical advice.' : 'From your numbers. Not medical advice.'}
      </Text>
    </GlassCard>
  );
}

// ================================================================ Overview

interface SinceRow {
  label: string;
  then: string;
  now: string;
  unit: string;
  a: number;
  b: number;
  delta: string;
}

function sinceRows(then: ProgressWindow, now: ProgressWindow): SinceRow[] {
  const rows: SinceRow[] = [];
  const place = (x: number, y: number) => {
    const max = Math.max(x, y) * 1.18 || 1;
    return { a: (x / max) * 100, b: (y / max) * 100 };
  };
  const pct = (x: number, y: number) => (x > 0 ? Math.round(((y - x) / x) * 100) : 0);
  if (then.runPaceSecPerKm && now.runPaceSecPerKm) {
    // Faster is further right: place by speed, not by seconds.
    const p = place(1 / then.runPaceSecPerKm, 1 / now.runPaceSecPerKm);
    const faster = Math.round(((then.runPaceSecPerKm - now.runPaceSecPerKm) / then.runPaceSecPerKm) * 100);
    rows.push({ label: 'Run pace', then: pace(then.runPaceSecPerKm), now: pace(now.runPaceSecPerKm), unit: '/km', ...p, delta: faster >= 0 ? `${faster}% faster` : `${-faster}% easier` });
  }
  const wkThen = then.distanceKm / 4;
  const wkNow = now.distanceKm / 4;
  if (wkThen > 0 || wkNow > 0) rows.push({ label: 'Weekly distance', then: wkThen.toFixed(1), now: wkNow.toFixed(1), unit: 'km', ...place(wkThen, wkNow), delta: `${pct(wkThen, wkNow) >= 0 ? '+' : ''}${pct(wkThen, wkNow)}%` });
  const dThen = then.activeDays / 4;
  const dNow = now.activeDays / 4;
  const dDiff = Math.round((dNow - dThen) * 10) / 10;
  rows.push({ label: 'Active days', then: dThen.toFixed(1), now: dNow.toFixed(1), unit: '/wk', ...place(dThen, dNow), delta: `${dDiff >= 0 ? '+' : ''}${dDiff} a week` });
  const sThen = then.sessions ? then.minutes / then.sessions : 0;
  const sNow = now.sessions ? now.minutes / now.sessions : 0;
  if (sThen > 0 && sNow > 0) rows.push({ label: 'Average session', then: String(Math.round(sThen)), now: String(Math.round(sNow)), unit: 'min', ...place(sThen, sNow), delta: `${sNow >= sThen ? '+' : '−'}${Math.abs(Math.round(sNow - sThen))} min` });
  return rows;
}

function SinceCard({ since, onExplain }: { since: NonNullable<MyProgress['sinceStart']>; onExplain: (k: string) => void }) {
  const t = useTheme();
  const meta = t.font.family.meta;
  const rows = sinceRows(since.then, since.now);
  const month = (d: string) => titleMonth(shortDate(d).split(' ')[1] ?? '');
  const label = rows.map((r) => `${r.label} ${r.then} to ${r.now} ${r.unit}`).join(', ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Since you started: ${label}`} accessibilityHint="Explains this card" onPress={() => onExplain('since')}>
      <GlassCard tone="move" radius={30} style={{ padding: 22 }}>
        <CardLabel right={`${month(since.firstOn)} to now`}>Since you started</CardLabel>
        <Text style={{ marginTop: 6, fontSize: 20, lineHeight: 27, fontFamily: t.font.family.semibold, color: '#F4F8FC' }}>Your first 4 weeks next to your last 4.</Text>
        <View style={{ marginTop: 20, gap: 18 }}>
          {rows.map((r) => {
            return (
              <View key={r.label} style={{ gap: 9 }}>
                <View style={{ minHeight: 26, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.regular, color: '#E6ECF3' }}>
                    {r.label}
                  </Text>
                  <Text style={{ fontFamily: meta, fontSize: 13, lineHeight: 17, color: '#8B97A8' }}>{r.then}</Text>
                  <Icon name="arrowRight" size={13} color="#8B97A8" />
                  <Text style={{ fontFamily: t.font.family.metric, fontSize: 20, lineHeight: 25, color: '#F4F8FC' }}>{r.now}</Text>
                  <Text style={{ width: 32, fontFamily: meta, fontSize: 13, lineHeight: 17, color: '#A9B6C6' }}>{r.unit}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={styles.trackWell}>
                    <View style={[styles.trackSpan, { left: `${Math.min(r.a, r.b)}%`, width: `${Math.abs(r.b - r.a)}%`, backgroundColor: MOVE, opacity: 0.85 }]} />
                    <View style={[styles.thenDot, { left: `${r.a}%` }]} />
                    <View style={[styles.nowDot, { left: `${r.b}%`, backgroundColor: MOVE }]} />
                  </View>
                  <Text style={{ width: 96, textAlign: 'right', fontFamily: meta, fontSize: 13, lineHeight: 17, color: '#C8D3E0' }}>{r.delta}</Text>
                </View>
              </View>
            );
          })}
        </View>
        <Text style={{ marginTop: 16, fontFamily: meta, fontSize: 13, lineHeight: 18, color: '#8B97A8' }}>Hollow dot: then. Filled dot: now. Further right is more, or faster.</Text>
      </GlassCard>
    </Pressable>
  );
}

/** A plain-words read of the last 7 days, written from your numbers (no AI). */
function weekSummary(p: MyProgress): string {
  const w = p.weeks.at(-1);
  if (!w) return 'Record a session and your week will show up here.';
  const parts: string[] = [];
  parts.push(w.activeDays ? `Active on ${w.activeDays} of the last 7 days, ${w.minutes} minutes in all.` : 'No sessions in the last 7 days. A short walk restarts the rhythm.');
  const r = p.load.ratio;
  if (r != null && w.activeDays) {
    if (r > 1.5) parts.push('That is a big jump on your usual week, so keep the next few sessions easy.');
    else if (r >= 1.1) parts.push(`About ${Math.round((r - 1) * 100)}% more than your usual week.`);
    else if (r >= 0.8) parts.push('Right around your usual week.');
    else parts.push('A lighter week than usual, which is fine if you needed rest.');
  }
  const recent = p.weeks.at(-1)?.runPaceSecPerKm;
  const monthAgo = p.weeks.length >= 5 ? p.weeks.at(-5)?.runPaceSecPerKm : null;
  if (recent && monthAgo && monthAgo - recent >= 5) parts.push(`Your run pace is ${Math.round(monthAgo - recent)} s per km faster than a month ago.`);
  return parts.join(' ');
}

export function OverviewTab({ progress, onExplain }: { progress: MyProgress; onExplain: (k: string) => void }) {
  return (
    <View style={{ gap: 14 }}>
      {progress.sinceStart ? (
        <SinceCard since={progress.sinceStart} onExplain={onExplain} />
      ) : (
        <QuietCard title="Your first comparison is on its way" body="Eight weeks after your first session, this card compares your first month with now: pace, distance, active days." />
      )}
      <SummaryCard fallback={weekSummary(progress)} />
      <View style={{ marginTop: 20 }}>
        <RecapsRow />
      </View>
    </View>
  );
}

// ================================================================ Performance

type Metric = 'volume' | 'pace' | 'heart' | 'days';
const METRICS: { key: Metric; label: string }[] = [
  { key: 'volume', label: 'Volume' },
  { key: 'pace', label: 'Pace' },
  { key: 'heart', label: 'Heart' },
  { key: 'days', label: 'Days' },
];
const CHART_H = 120;

function linePath(values: (number | null)[], w: number, h: number, invert: boolean) {
  const pts = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v != null);
  if (pts.length < 2) return null;
  const min = Math.min(...pts.map((p) => p.v));
  const max = Math.max(...pts.map((p) => p.v));
  const span = max - min || 1;
  const step = values.length > 1 ? (w - 16) / (values.length - 1) : 0;
  const xy = pts.map((p) => {
    const norm = (p.v - min) / span;
    const y = 10 + (invert ? norm : 1 - norm) * (h - 20);
    return { x: 8 + p.i * step, y };
  });
  const d = xy.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const last = xy[xy.length - 1]!;
  return { d, area: `${d} L${last.x.toFixed(1)} ${h} L${xy[0]!.x.toFixed(1)} ${h} Z`, last, min, max };
}

function TrendCard({ progress, width }: { progress: MyProgress; width: number }) {
  const t = useTheme();
  const meta = t.font.family.meta;
  const [metric, setMetric] = useState<Metric>('volume');
  const weeks = progress.weeks;
  const chartW = width - 40 - 44;
  const ink = MOVE;

  const view = useMemo(() => {
    const mins = weeks.map((w) => w.minutes);
    if (metric === 'volume') {
      const half = Math.min(4, Math.floor(weeks.length / 2));
      const last = mins.slice(-half).reduce((s, v) => s + v, 0);
      const prev = mins.slice(-half * 2, -half).reduce((s, v) => s + v, 0);
      const pct = prev > 0 ? Math.round(((last - prev) / prev) * 100) : null;
      return { value: pct == null ? String(mins.at(-1) ?? 0) : `${pct >= 0 ? '+' : ''}${pct}`, unit: pct == null ? 'min' : '%', caption: pct == null ? 'Moving minutes this week.' : `Minutes a week against the ${half} weeks before.` };
    }
    if (metric === 'pace') {
      const latest = [...weeks].reverse().find((w) => w.runPaceSecPerKm)?.runPaceSecPerKm ?? null;
      return { value: pace(latest), unit: '/km', caption: 'Average run pace each week. Higher on the chart is faster.' };
    }
    if (metric === 'heart') {
      const hr = weeks.map((w) => w.hrAtPace).filter((v): v is number => v != null);
      const diff = hr.length >= 2 ? Math.round(hr[hr.length - 1]! - hr[0]!) : null;
      return { value: diff == null ? '--' : `${diff > 0 ? '+' : ''}${diff}`, unit: 'bpm', caption: progress.hrPaceSecPerKm ? `Heart rate on runs near ${pace(progress.hrPaceSecPerKm)} /km. Lower is easier.` : 'Needs runs recorded with a heart-rate watch or strap.' };
    }
    const days = weeks.at(-1)?.activeDays ?? 0;
    return { value: String(days), unit: '/week', caption: `Active days in each of the last ${weeks.length} weeks.` };
  }, [metric, weeks, progress.hrPaceSecPerKm]);

  const months = useMemo(() => {
    if (!weeks.length) return ['', '', ''];
    const m = (s: string) => titleMonth(shortDate(s).split(' ')[1] ?? '');
    return [m(weeks[0]!.start), m(weeks[Math.floor(weeks.length / 2)]!.start), m(weeks.at(-1)!.start)];
  }, [weeks]);

  const maxMin = Math.max(1, ...weeks.map((w) => w.minutes));
  const line = metric === 'pace' ? linePath(weeks.map((w) => w.runPaceSecPerKm), chartW, CHART_H, true) : metric === 'heart' ? linePath(weeks.map((w) => w.hrAtPace), chartW, CHART_H, false) : null;

  return (
    <GlassCard tone="move" radius={30} style={{ padding: 22 }}>
      <NeuSegment options={METRICS.map((m) => ({ key: m.key, label: m.label }))} value={metric} onChange={setMetric} height={44} accessibilityLabel="Trend" />
      <View style={{ marginTop: 20, flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <Text style={{ fontFamily: t.font.family.dot, fontSize: 44, lineHeight: 50, letterSpacing: -1, color: '#F4F8FC' }}>{view.value}</Text>
        <Text style={{ fontFamily: meta, fontSize: 14, lineHeight: 19, color: '#A9B6C6' }}>{view.unit}</Text>
      </View>
      <Text numberOfLines={3} style={{ marginTop: 4, fontSize: 15, lineHeight: 21, fontFamily: t.font.family.regular, color: '#C8D3E0' }}>
        {view.caption}
      </Text>

      <View accessible accessibilityRole="image" accessibilityLabel={`${METRICS.find((m) => m.key === metric)?.label ?? metric} chart: ${view.value} ${view.unit}. ${view.caption}`} style={{ marginTop: 18, height: CHART_H }}>
        <View style={[styles.grid, { top: CHART_H / 3 }]} />
        <View style={[styles.grid, { top: (CHART_H * 2) / 3 }]} />
        {metric === 'volume' ? (
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: CHART_H, flexDirection: 'row', alignItems: 'flex-end', gap: weeks.length > 20 ? 2 : 8 }}>
            {weeks.map((w, i) => {
              const hi = i >= weeks.length - 4;
              const h = Math.max(3, (w.minutes / maxMin) * (CHART_H - 6));
              return hi ? (
                <LinearGradient key={w.start} colors={[ink, `${ink}88`]} style={{ flex: 1, height: h, borderRadius: 4 }} />
              ) : (
                <View key={w.start} style={{ flex: 1, height: h, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.1)' }} />
              );
            })}
          </View>
        ) : null}
        {metric === 'days' ? (
          <View style={{ position: 'absolute', left: 0, right: 0, top: 4, bottom: 4, flexDirection: 'row', justifyContent: 'space-between' }}>
            {weeks.map((w, wi) => (
              <View key={w.start} style={{ width: weeks.length > 20 ? 4 : 8, flexDirection: 'column-reverse', justifyContent: 'space-between' }}>
                {Array.from({ length: 7 }, (_, d) => {
                  const on = d < w.activeDays;
                  const recent = wi >= weeks.length - 4;
                  return <View key={d} style={{ aspectRatio: 1, borderRadius: 4, backgroundColor: on ? (recent ? ink : 'rgba(238,243,249,0.55)') : 'rgba(255,255,255,0.07)' }} />;
                })}
              </View>
            ))}
          </View>
        ) : null}
        {line ? (
          <View style={StyleSheet.absoluteFill}>
            <Svg width={chartW} height={CHART_H}>
              <Defs>
                <SvgGradient id={`trendFill-${metric}`} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={ink} stopOpacity={0.26} />
                  <Stop offset="1" stopColor={ink} stopOpacity={0} />
                </SvgGradient>
              </Defs>
              <Path d={line.area} fill={`url(#trendFill-${metric})`} />
              <Path d={line.d} fill="none" stroke={ink} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <Circle cx={line.last.x} cy={line.last.y} r={8} fill={ink} fillOpacity={0.22} />
              <Circle cx={line.last.x} cy={line.last.y} r={4.2} fill={ink} />
            </Svg>
            <Text style={[styles.chartTag, metric === 'pace' ? { left: 0, top: 0 } : { right: 0, top: 0 }, { fontFamily: meta }]}>{metric === 'pace' ? `${pace(line.min)} · faster` : `${Math.round(line.max)} bpm`}</Text>
            <Text style={[styles.chartTag, metric === 'pace' ? { right: 0, bottom: 0 } : { left: 0, bottom: 0 }, { fontFamily: meta }]}>{metric === 'pace' ? pace(line.max) : `${Math.round(line.min)} bpm`}</Text>
          </View>
        ) : null}
        {(metric === 'pace' || metric === 'heart') && !line ? (
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <Text style={{ fontSize: 14, lineHeight: 20, textAlign: 'center', fontFamily: t.font.family.regular, color: '#A9B6C6' }}>{metric === 'pace' ? 'Two weeks of GPS runs draw this line.' : 'Two weeks of runs with heart rate draw this line.'}</Text>
          </View>
        ) : null}
      </View>
      <View style={{ marginTop: 8, flexDirection: 'row', justifyContent: 'space-between' }}>
        {months.map((m, i) => (
          <Text key={i} style={[styles.chartTag, { position: 'relative', fontFamily: meta }]}>
            {m}
          </Text>
        ))}
      </View>
    </GlassCard>
  );
}

/** Load: the last 7 days against your usual week, on a calm gauge. */
function LoadCard({ load, onExplain }: { load: MyProgress['load']; onExplain: (k: string) => void }) {
  const t = useTheme();
  const meta = t.font.family.meta;
  const ratio = load.ratio;
  const zone = ratio == null ? null : ratio < 0.8 ? 'Easing off. Rest weeks help you absorb training.' : ratio <= 1.3 ? 'Steady. A safe base to build on.' : ratio <= 1.5 ? 'Building. Keep the hard days apart.' : 'Too fast. Ease back for a few days.';
  const a = Math.min(2, Math.max(0, ratio ?? 0)) / 2;
  const theta = Math.PI * a;
  const nx = 60 - 40 * Math.cos(theta);
  const ny = 62 - 40 * Math.sin(theta);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={ratio == null ? 'Training load: not enough history yet' : `Training load ${ratio.toFixed(1)} times your usual week. ${zone}`} accessibilityHint="Explains this card" onPress={() => onExplain('load')}>
      <GlassCard radius={28} style={styles.loadCard}>
        <View style={{ width: 120, height: 86 }}>
          <Svg width={120} height={66}>
            <Path d="M12 62 A48 48 0 0 1 45.2 16.4" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={6} strokeLinecap="round" />
            <Path d="M47.5 15.8 A48 48 0 0 1 79.5 18.2" fill="none" stroke={MOVE} strokeOpacity={0.45} strokeWidth={6} />
            <Path d="M82 19.5 A48 48 0 0 1 92.2 26.6" fill="none" stroke={MOVE} strokeOpacity={0.72} strokeWidth={6} />
            <Path d="M94.6 29.2 A48 48 0 0 1 108 62" fill="none" stroke={MOVE} strokeWidth={6} strokeLinecap="round" />
            {ratio != null ? <Path d={`M60 62 L${nx.toFixed(1)} ${ny.toFixed(1)}`} stroke="#F4F8FC" strokeWidth={2} strokeLinecap="round" /> : null}
            <Circle cx={60} cy={62} r={4.5} fill="#F4F8FC" />
          </Svg>
          <Text style={[styles.chartTag, { left: 0, bottom: 0, fontFamily: meta }]}>Easy</Text>
          <Text style={[styles.chartTag, { right: 0, bottom: 0, fontFamily: meta }]}>Too fast</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[LABEL, { fontFamily: t.font.family.label }]}>Training load</Text>
          <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
            <Text style={{ fontFamily: t.font.family.dot, fontSize: 32, lineHeight: 38, color: '#F4F8FC' }}>{ratio == null ? '--' : ratio.toFixed(1)}</Text>
            <Text style={{ fontFamily: meta, fontSize: 13, lineHeight: 17, color: '#A9B6C6' }}>× your usual week</Text>
          </View>
          <Text style={{ marginTop: 4, fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: '#C8D3E0' }}>{zone ?? 'Four weeks of sessions set your usual week.'}</Text>
          <Text style={{ marginTop: 4, fontFamily: meta, fontSize: 13, lineHeight: 17, color: '#8B97A8' }}>Last 7 days against the last 28.</Text>
        </View>
      </GlassCard>
    </Pressable>
  );
}

const RANGES: { key: ProgressRange; label: string }[] = [
  { key: '4w', label: '4 weeks' },
  { key: '3m', label: '3 months' },
  { key: '1y', label: '1 year' },
];

export function PerformanceTab({
  progress,
  insights,
  width,
  range,
  onRange,
  sport,
  onPickSport,
  onExplain,
}: {
  progress: MyProgress;
  insights: ProfileInsights | undefined;
  width: number;
  range: ProgressRange;
  onRange: (r: ProgressRange) => void;
  sport: Sport | null;
  onPickSport: () => void;
  onExplain: (k: string) => void;
}) {
  const t = useTheme();
  const best5k = insights?.records.find((r) => r.key === 'run_5k');
  return (
    <View style={{ gap: 14 }}>
      <NeuSegment options={RANGES} value={range} onChange={onRange} height={44} accessibilityLabel="Period" />
      <NeuButton label={sport ? sportLabel(sport) : 'All sports'} icon="chevronDown" iconAfter height={48} onPress={onPickSport} accessibilityLabel={`Sport: ${sport ? sportLabel(sport) : 'All'}. Change`} style={{ alignSelf: 'flex-start', marginBottom: 6 }} />

      <TrendCard progress={progress} width={width} />
      <LoadCard load={progress.load} onExplain={onExplain} />

      {best5k ? (
        <View style={{ marginTop: 20, gap: 6 }}>
          <SectionLabel title="Race estimates" right="From your best 5 km" style={{ marginHorizontal: 2 }} />
          <View>
            {[
              { label: '5 km', note: 'Your best', spoken: '5 km best', secs: best5k.value },
              { label: '10 km', note: 'Estimate', spoken: '10 km estimate', secs: riegel(best5k.value, 5000, 10000) },
              { label: 'Half marathon', note: 'Estimate', spoken: 'Half marathon estimate', secs: riegel(best5k.value, 5000, 21097.5) },
            ].map((e, i) => (
              <View key={e.label} accessible accessibilityLabel={`${e.spoken}: ${clock(e.secs)}`} style={[styles.listRow, i ? styles.ruleTop : null]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: INK.title }}>{e.label}</Text>
                  <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.meta }}>{e.note}</Text>
                </View>
                <Text numberOfLines={1} style={{ fontFamily: t.font.family.metric, fontSize: 22, lineHeight: 27, color: INK.title, fontVariant: ['tabular-nums'] }}>
                  {clock(e.secs)}
                </Text>
              </View>
            ))}
          </View>
          <Text style={{ marginTop: 6, marginHorizontal: 2, fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 18, color: INK.meta }}>Estimates only. Heat, hills and the day change real races.</Text>
        </View>
      ) : null}
    </View>
  );
}

// ================================================================ Goals

export function GoalsTab({ journey, challenges, pacts, insights }: { journey: Journey | undefined; challenges: ChallengeSummary[]; pacts: PactSummary[]; insights: ProfileInsights | undefined }) {
  const t = useTheme();
  const router = useRouter();
  const meta = t.font.family.meta;
  const items = [
    ...(journey?.enrolments ?? []).map((e) => ({ key: `c${e.enrolmentId}`, name: e.clubName, kind: `Club · Day ${e.dayIndex} of 40`, value: `${e.dayIndex}/40`, share: e.dayIndex / 40, go: () => router.push(`/enrolment/${e.enrolmentId}`) })),
    ...challenges
      .filter((c) => c.joined && c.progress && new Date(c.endsAt) > new Date())
      .map((c) => ({
        key: `h${c.id}`,
        name: c.title,
        kind: `Challenge · ${c.progress!.qualifyingDays} of ${c.progress!.targetDays} days`,
        value: `${c.progress!.qualifyingDays}/${c.progress!.targetDays}`,
        share: c.progress!.qualifyingDays / Math.max(1, c.progress!.targetDays),
        go: () => router.push(`/challenges/${c.slug}`),
      })),
    ...pacts.map((p) => ({ key: `p${p.id}`, name: p.name, kind: `Pact · ${p.daysPerWeek} days a week`, value: `${p.myActiveDays}/${p.daysPerWeek}`, share: p.myActiveDays / Math.max(1, p.daysPerWeek), go: () => router.push(`/pacts/${p.id}`) })),
  ];
  const latest = [...(insights?.records ?? [])].sort((a, b) => b.localDate.localeCompare(a.localDate)).slice(0, 3);

  return (
    <View style={{ gap: 34 }}>
      <YourGoals />

      <View style={{ gap: 6 }}>
        <SectionLabel title="Clubs, challenges, pacts" right={items.length ? `${items.length} in progress` : undefined} style={{ marginHorizontal: 2 }} />
        {items.length ? (
          <View>
            {items.map((it, i) => {
              const r = 18;
              const c = 2 * Math.PI * r;
              return (
                <PressableScale key={it.key} accessibilityRole="button" accessibilityLabel={`${it.name}, ${it.kind.toLowerCase()}`} onPress={it.go} scaleTo={0.985} haptic="light" style={[styles.listRow, i ? styles.ruleTop : null]}>
                  <View style={{ width: 42, height: 42 }}>
                    <Svg width={42} height={42}>
                      <Circle cx={21} cy={21} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={3.5} />
                      <Circle cx={21} cy={21} r={r} fill="none" stroke={MOVE} strokeWidth={3.5} strokeLinecap="round" strokeDasharray={`${Math.min(1, it.share) * c} ${c}`} transform="rotate(-90 21 21)" />
                    </Svg>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
                      {it.name}
                    </Text>
                    <Text numberOfLines={1} style={{ fontFamily: meta, fontSize: 13, lineHeight: 17, color: INK.meta }}>
                      {it.kind}
                    </Text>
                  </View>
                  <Text style={{ fontFamily: t.font.family.metric, fontSize: 18, lineHeight: 23, color: INK.title, fontVariant: ['tabular-nums'] }}>{it.value}</Text>
                  <Icon name="chevronRight" size={16} color={INK.meta} />
                </PressableScale>
              );
            })}
          </View>
        ) : (
          <View style={{ marginTop: 8 }}>
            <QuietCard title="Nothing in progress" body="A 40-day club, a challenge or a pact with a friend gives you something to aim at.">
              <Pressable accessibilityRole="button" onPress={() => router.navigate('/clubs')} style={{ marginTop: 8, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
                <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: ACCENT.ink }}>Find a club ›</Text>
              </Pressable>
            </QuietCard>
          </View>
        )}
      </View>

      <View style={{ gap: 6 }}>
        <SectionLabel title="Latest records" right={latest.length ? 'Newest first' : undefined} style={{ marginHorizontal: 2 }} />
        {latest.length ? (
          <View>
            {latest.map((r, i) => {
              const v = recordValue(r);
              const delta = recordDelta(r);
              return (
                <PressableScale key={r.key} accessibilityRole="button" accessibilityLabel={`${RECORD_LABEL[r.key]} record, ${v.value}${v.unit ? ` ${v.unit}` : ''}, ${shortDate(r.localDate)}. Opens the session`} onPress={() => router.push(`/activity/${r.activityId}`)} scaleTo={0.985} haptic="light" style={styles.timelineRow}>
                  <Text style={{ width: 52, fontFamily: meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{titleMonth(shortDate(r.localDate))}</Text>
                  {/* The same row as everywhere else: an icon well, the record, one quiet line. The newest takes sage. */}
                  <CardWell icon="award" tone={i === 0 ? 'reward' : undefined} size={36} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
                      {RECORD_LABEL[r.key].charAt(0) + RECORD_LABEL[r.key].slice(1).toLowerCase()} · {v.value}
                      {v.unit ? ` ${v.unit}` : ''}
                    </Text>
                    <Text style={{ fontFamily: meta, fontSize: 13, lineHeight: 17, color: INK.meta }}>{delta ? `${delta.replace('−', '')} ${isTimed(r.key) ? 'faster' : 'more'} than before` : 'Your first'}</Text>
                  </View>
                </PressableScale>
              );
            })}
          </View>
        ) : (
          <View style={{ marginTop: 8 }}>
            <QuietCard title="No records yet" body="A run or ride with GPS sets the first ones." />
          </View>
        )}
      </View>
    </View>
  );
}

// ================================================================ Body

export function BodyTab({ body, width }: { body: MyProgress['body']; width: number }) {
  const t = useTheme();
  const router = useRouter();
  const meta = t.font.family.meta;
  const w = body.weight;
  const chartW = width - 40 - 44;
  const line = w.length >= 2 ? linePath(w.map((x) => x.kg), chartW, 90, false) : null;
  const last = w.at(-1);
  const firstLog = w[0];
  const change = last && firstLog && w.length >= 2 ? Math.round((last.kg - firstLog.kg) * 10) / 10 : null;
  const since = firstLog ? titleMonth(shortDate(firstLog.localDate).split(' ')[1] ?? '') : '';
  const water = body.waterAvgMl;
  const logged = body.foodLogged.filter(Boolean).length;
  // Body and recovery read in lavender, apart from the apricot of movement.
  const ink = TONE.calm.ink;
  // What the weight line says, in one sentence.
  const reading = change == null ? 'One log so far. A second one starts the trend.' : change === 0 ? `Holding steady since ${since}.` : `${Math.abs(change)} kg ${change > 0 ? 'up' : 'down'} since ${since}.`;

  const row = (title: string, note: string, value: string, unit: string, first: boolean, extra?: ReactNode) => (
    <View accessible accessibilityLabel={`${title}: ${value} ${unit}. ${note}`} style={[styles.bodyRow, first ? null : styles.ruleTop]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: INK.title }}>{title}</Text>
          <Text style={{ fontFamily: meta, fontSize: 13, lineHeight: 17, color: INK.meta }}>{note}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
          <Text style={{ fontFamily: t.font.family.metric, fontSize: 22, lineHeight: 27, color: INK.title, fontVariant: ['tabular-nums'] }}>{value}</Text>
          <Text style={{ fontFamily: meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{unit}</Text>
        </View>
      </View>
      {extra}
    </View>
  );

  return (
    <View style={{ gap: 14 }}>
      <View style={styles.privacy}>
        <Icon name="lock" size={15} color={INK.muted} />
        <Text style={{ flex: 1, fontFamily: meta, fontSize: 14, lineHeight: 19, color: INK.muted }}>Only you see this tab</Text>
      </View>

      <GlassCard tone="calm" radius={30} style={{ padding: 22 }}>
        <CardLabel right="12 weeks">Weight</CardLabel>
        {last ? (
          <>
            <View style={{ marginTop: 10, flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
              <Text style={{ fontFamily: t.font.family.dot, fontSize: 44, lineHeight: 50, letterSpacing: -1, color: '#F4F8FC' }}>{last.kg.toFixed(1)}</Text>
              <Text style={{ fontFamily: meta, fontSize: 14, lineHeight: 19, color: '#A9B6C6' }}>kg</Text>
            </View>
            <Text style={{ marginTop: 4, fontSize: 15, lineHeight: 21, fontFamily: t.font.family.regular, color: '#C8D3E0' }}>{reading}</Text>
            {line ? (
              <View accessible accessibilityRole="image" accessibilityLabel={`Weight over 12 weeks. ${reading}`} style={{ marginTop: 16, height: 90 }}>
                <View style={[styles.grid, { top: 30 }]} />
                <View style={[styles.grid, { top: 60 }]} />
                <View style={StyleSheet.absoluteFill}>
                  <Svg width={chartW} height={90}>
                    <Defs>
                      <SvgGradient id="weightFill" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor={ink} stopOpacity={0.22} />
                        <Stop offset="1" stopColor={ink} stopOpacity={0} />
                      </SvgGradient>
                    </Defs>
                    <Path d={line.area} fill="url(#weightFill)" />
                    <Path d={line.d} fill="none" stroke={ink} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
                    <Circle cx={line.last.x} cy={line.last.y} r={7} fill={ink} fillOpacity={0.22} />
                    <Circle cx={line.last.x} cy={line.last.y} r={4} fill={ink} />
                  </Svg>
                </View>
              </View>
            ) : null}
          </>
        ) : (
          <Text style={{ marginTop: 10, fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: '#A9B6C6' }}>Log your weight now and then to see a gentle trend here. Only you see it.</Text>
        )}
      </GlassCard>

      <View style={{ marginTop: 20, gap: 6 }}>
        <SectionLabel title="Food and water" right="Last 7 days" style={{ marginHorizontal: 2 }} />
        <View>
          {row(
            'Protein',
            body.proteinTargetG ? `Daily average, of a ${body.proteinTargetG} g target` : 'Daily average',
            body.proteinAvgG != null ? String(body.proteinAvgG) : '--',
            'g',
            true,
            body.proteinAvgG && body.proteinTargetG ? (
              <View style={styles.miniWell}>
                <View style={{ height: 5, borderRadius: 3, width: `${Math.min(100, Math.round((body.proteinAvgG / body.proteinTargetG) * 100))}%`, backgroundColor: ink }} />
              </View>
            ) : null,
          )}
          {row(
            'Food logged',
            logged === 7 ? 'Every day this week' : `${7 - logged} ${7 - logged === 1 ? 'day' : 'days'} without a log`,
            String(logged),
            'of 7 days',
            false,
            // One segment a day, oldest first: filled when food was logged.
            <View style={{ flexDirection: 'row', gap: 5 }}>
              {body.foodLogged.map((on, i) => (
                <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: on ? ink : 'rgba(255,255,255,0.1)' }} />
              ))}
            </View>,
          )}
          {row(
            'Water',
            water != null && body.waterPrevAvgMl ? `Daily average, ${water >= body.waterPrevAvgMl ? 'up' : 'down'} from ${(body.waterPrevAvgMl / 1000).toFixed(1)} L the week before` : 'Daily average',
            water != null ? (water / 1000).toFixed(1) : '--',
            'L',
            false,
          )}
        </View>
      </View>

      <View style={{ marginTop: 10, flexDirection: 'row', gap: 12 }}>
        <NeuButton label="Log weight" icon="plus" height={52} onPress={() => router.push('/settings/body-metrics')} style={{ flex: 1 }} />
        <NeuButton label="Log food" icon="plus" height={52} onPress={() => router.push('/track')} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  well: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.calm.soft },
  block: { paddingVertical: 18, paddingHorizontal: 2, gap: 6 },
  ruleTop: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  listRow: { minHeight: 68, paddingVertical: 12, paddingHorizontal: 2, flexDirection: 'row', alignItems: 'center', gap: 14 },
  bodyRow: { minHeight: 68, paddingVertical: 14, paddingHorizontal: 2, gap: 12, justifyContent: 'center' },
  trackWell: { flex: 1, height: 10, borderRadius: 5, backgroundColor: 'rgba(5,9,15,0.5)', boxShadow: WELL },
  trackSpan: { position: 'absolute', top: 4, height: 2, borderRadius: 1 },
  thenDot: { position: 'absolute', top: 1, width: 8, height: 8, marginLeft: -4, borderRadius: 4, backgroundColor: '#141519', borderWidth: 1.5, borderColor: 'rgba(214,226,240,0.6)' },
  nowDot: { position: 'absolute', top: 0, width: 10, height: 10, marginLeft: -5, borderRadius: 5 },
  grid: { position: 'absolute', left: 0, right: 0, height: 1, borderTopWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.06)' },
  chartTag: { position: 'absolute', fontSize: 13, lineHeight: 17, color: '#8B97A8' },
  loadCard: { minHeight: 132, paddingVertical: 18, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 16 },
  miniWell: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  timelineRow: { minHeight: 64, paddingVertical: 10, paddingHorizontal: 2, flexDirection: 'row', alignItems: 'center', gap: 12 },
  privacy: { minHeight: 24, paddingHorizontal: 2, flexDirection: 'row', alignItems: 'center', gap: 8 },
  ring: { width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  ringImg: { width: 56, height: 56, borderRadius: 28, overflow: 'hidden' },
});
