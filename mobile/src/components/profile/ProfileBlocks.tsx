import type { Activity, ProfileInsights } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { CARD_HAIRLINE, CardChip, CardFooter, CardHeader, CardWell, MiniBars, ProgressTrack, StatBlock, type StatDelta } from '@/components/frost/CardParts';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { sportPhoto } from '@/components/frost/SessionDial';
import { Icon, type IconName } from '@/components/Icon';
import { PulseSkeleton } from '@/components/intelligence/Pulse';
import { SvgRouteMap } from '@/components/RouteMap';
import { PressableScale, Skeleton, Text } from '@/components/ui';
import { useEnrolmentToday } from '@/features/community/queries';
import { goalTarget, goalTitle, GOAL_META, useGoals } from '@/features/goals/queries';
import { usePulse } from '@/features/intelligence/queries';
import { useJourney, useUnits } from '@/features/me/queries';
import { usePacts } from '@/features/pacts/queries';
import type { InsightCardModel } from '@/features/profile/insights';
import { distanceUnit, distanceValue, formatDuration, formatPaceOrSpeed, sportLabel } from '@/lib/format';
import { SPORT_ICON } from '@/lib/sports';
import { useTheme } from '@/theme';

import { goalStatus } from '../progress/Goals';
import { InsightCard } from './InsightCard';
import { ProfilePulse } from './Wellness';

/**
 * The parts of a profile below the header, each answering one question:
 * how am I doing (highlights), what have I been training (training and the
 * one insight), what did I do lately (recent activities) and what am I
 * working on (clubs, pacts and goals).
 */

// ---------------------------------------------------------------- numbers in words

/** "1,140" with a thousands comma, whatever the device locale. */
const grouped = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Minutes as the strip shows them: "134 min", or hours once it is a long stretch ("19 h"). */
export function minutesShown(min: number): { value: string; unit: string; spoken: string } {
  if (min < 1000) return { value: grouped(min), unit: 'min', spoken: `${Math.round(min)} minutes` };
  const h = Math.round(min / 6) / 10;
  const value = Number.isInteger(h) ? String(h) : h.toFixed(1);
  return { value, unit: 'h', spoken: `${value} hours` };
}

/** How a period moved against the one before: "+18%", "Steady", "New". Null when there is nothing to compare. */
export function periodDelta(now: number, prev: number | null | undefined, before: string): StatDelta | null {
  if (prev == null) return null;
  if (prev <= 0) return now > 0 ? { trend: 'up', label: 'New', spoken: `Up from no minutes ${before}` } : null;
  const pct = Math.round(((now - prev) / prev) * 100);
  if (Math.abs(pct) < 5) return { trend: 'flat', label: 'Steady', spoken: `About the same as ${before}` };
  return pct > 0 ? { trend: 'up', label: `+${pct}%`, spoken: `${pct} percent more than ${before}` } : { trend: 'down', label: `−${-pct}%`, spoken: `${-pct} percent less than ${before}` };
}

// ---------------------------------------------------------------- highlights

export interface HighlightCell {
  key: string;
  value: string;
  unit?: string;
  label: string;
  delta?: StatDelta | null;
  /** A fact in place of a change: the best streak. */
  note?: { label: string; icon: IconName; spoken: string } | null;
}

/**
 * The highlights strip: two or three numbers side by side, each with how it
 * moved against the period before (an arrow and words), and one line saying
 * what the changes compare. On your own profile the foot opens Your progress:
 * the one link to it on this screen.
 */
export function Highlights({ cells, caption, onProgress }: { cells: HighlightCell[]; caption?: string | null; onProgress?: () => void }) {
  const t = useTheme();
  return (
    <GlassCard radius={28} style={{ paddingHorizontal: 18, paddingTop: 18, paddingBottom: onProgress ? 6 : 18, gap: 14 }}>
      <View style={{ flexDirection: 'row' }}>
        {cells.map((c, i) => (
          <Fragment key={c.key}>
            {i ? <View style={styles.vRule} /> : null}
            <View style={{ flex: 1, minWidth: 0, paddingLeft: i ? 14 : 0, paddingRight: 6 }}>
              <StatBlock value={c.value} unit={c.unit} label={c.label} delta={c.delta} size={24} accessibilityLabel={`${c.label}: ${c.value}${c.unit ? ` ${c.unit === 'min' ? 'minutes' : c.unit === 'h' ? 'hours' : c.unit}` : ''}${c.delta ? `, ${c.delta.spoken ?? c.delta.label}` : ''}${c.note ? `, ${c.note.spoken}` : ''}`} />
              {c.note ? (
                <View style={{ marginTop: 8 }}>
                  <CardChip label={c.note.label} icon={c.note.icon} accessibilityLabel={c.note.spoken} />
                </View>
              ) : null}
            </View>
          </Fragment>
        ))}
      </View>
      {caption ? <Text style={{ fontSize: 13, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.meta }}>{caption}</Text> : null}
      {onProgress ? <CardFooter label="See your progress" onPress={onProgress} accessibilityLabel="See your progress: trends, goals and body" /> : null}
    </GlassCard>
  );
}

/** A brand-new profile: one card with the one thing to do, in place of empty numbers. */
export function StartCard() {
  const t = useTheme();
  const router = useRouter();
  return (
    <GlassCard radius={28} tone="move" style={{ padding: 22, gap: 16 }}>
      <CardHeader icon="run" tone="move" title="Your profile fills in as you move" size="lg" titleLines={2} />
      <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.body }}>
        Record a walk, a run or a class. Your streak, weekly minutes and first trophies start from it, and each active day lights a dot around your photo.
      </Text>
      <NeuButton label="Record your first session" icon="play" wellIcon height={56} onPress={() => router.navigate('/record')} />
    </GlassCard>
  );
}

// ---------------------------------------------------------------- training

/**
 * Training: twelve weeks of moving minutes as bars (this week brightest), the
 * weekly average and the best week, then the sport mix of the last 30 days.
 */
export function TrainingCard({ ins, self, firstName }: { ins: ProfileInsights; self: boolean; firstName: string }) {
  const t = useTheme();
  const weekly = ins.momentum.weekly.slice(-12);
  const total = weekly.reduce((s, v) => s + v, 0);
  const avg = Math.round(total / Math.max(1, weekly.length));
  const best = Math.max(0, ...weekly);
  const bestAgo = weekly.length - 1 - weekly.lastIndexOf(best);
  const activeWeeks = weekly.filter((v) => v > 0).length;
  const mix = ins.sportMix.filter((m) => m.minutes > 0);
  const mixTotal = mix.reduce((s, m) => s + m.minutes, 0);
  const avgShown = minutesShown(avg);
  const bestShown = minutesShown(best);
  const who = self ? 'You' : firstName;

  return (
    <GlassCard radius={28} style={{ padding: 20, gap: 16 }}>
      <CardHeader icon="trend" tone="move" title="Moving minutes" meta={`Last 12 weeks · active in ${activeWeeks} of 12`} />
      {total > 0 ? (
        <>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <StatBlock value={avgShown.value} unit={avgShown.unit} label="Weekly average" size={22} style={{ flex: 1 }} />
            <StatBlock value={bestShown.value} unit={bestShown.unit} label={bestAgo === 0 ? 'Best week: this one' : `Best week: ${bestAgo} ${bestAgo === 1 ? 'week' : 'weeks'} ago`} size={22} style={{ flex: 1.3 }} />
          </View>
          <View style={{ gap: 6 }}>
            <MiniBars values={weekly} tone="move" height={64} label="Moving minutes per week, last 12 weeks" unit="min" />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={styles.axis}>12 weeks ago</Text>
              <Text style={styles.axis}>This week</Text>
            </View>
          </View>
        </>
      ) : (
        <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.body }}>{who === 'You' ? 'You have' : `${who} has`} no sessions in the last 12 weeks.</Text>
      )}
      {mix.length ? (
        <View style={{ gap: 12, paddingTop: 16, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
            <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>Sport mix</Text>
            <Text style={styles.axis}>Last 30 days</Text>
          </View>
          {mix.slice(0, 3).map((m) => {
            const share = m.minutes / Math.max(1, mixTotal);
            const pct = Math.round(share * 100);
            return (
              <View key={m.sport} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Icon name={SPORT_ICON[m.sport] ?? 'run'} size={18} color={INK.muted} />
                <ProgressTrack value={share} tone="move" label={sportLabel(m.sport)} valueText={`${pct}%`} height={6} accessibilityLabel={`${sportLabel(m.sport)}: ${pct} percent of moving time`} style={{ flex: 1 }} />
              </View>
            );
          })}
        </View>
      ) : null}
    </GlassCard>
  );
}

// ---------------------------------------------------------------- the one insight

/** Cards the rest of the profile doesn't already show: the strip has momentum, Training the mix, the trophy case the records. */
const SELF_ORDER = ['goal', 'rhythm', 'lifetime'];
const OTHER_ORDER = ['versus', 'rhythm', 'lifetime'];

function pick(cards: InsightCardModel[], order: string[]) {
  for (const key of order) {
    const c = cards.find((x) => x.key === key);
    if (c) return c;
  }
  return null;
}

/**
 * Your one insight: the Intelligence Pulse when it has something to say,
 * otherwise the best card the profile doesn't already show. Never both.
 */
export function SelfInsight({ cards, onExplain, onRecords }: { cards: InsightCardModel[]; onExplain: (key: string) => void; onRecords: () => void }) {
  const q = usePulse();
  const pulse = q.data;
  const card = pick(cards, SELF_ORDER);
  if (q.isLoading) return <PulseSkeleton />;
  if (pulse && (pulse.state === 'INSIGHT_READY' || pulse.state === 'LIMITED_DATA')) return <ProfilePulse pulse={pulse} onRetry={() => void q.refetch()} onRecords={onRecords} />;
  if (card) return <InsightCard card={card} onExplain={onExplain} width="100%" />;
  return null;
}

/** Their one insight: you and them side by side when they share it, otherwise their rhythm or lifetime. */
export function OtherInsight({ cards, onExplain }: { cards: InsightCardModel[]; onExplain: (key: string) => void }) {
  const card = pick(cards, OTHER_ORDER);
  return card ? <InsightCard card={card} onExplain={onExplain} width="100%" /> : null;
}

// ---------------------------------------------------------------- recent activities

const SHORT_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The last three sessions: the route (or the sport's photo), what and when, and the key numbers. */
export function RecentActivities({ items, loading, error, onRetry, onSeeAll }: { items: Activity[]; loading: boolean; error: boolean; onRetry: () => void; onSeeAll: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  if (loading) return <Skeleton height={250} radius={28} />;
  if (error && !items.length)
    return (
      <PressableScale accessibilityRole="button" accessibilityLabel="Couldn't load recent activities. Try again" onPress={onRetry} haptic="light" style={styles.retry}>
        <Icon name="alert" size={16} color={INK.muted} />
        <Text style={{ flexShrink: 1, fontSize: 15, lineHeight: 21, fontFamily: t.font.family.regular, color: INK.body }}>
          Couldn’t load recent activities. <Text style={{ fontFamily: t.font.family.semibold, color: INK.title }}>Try again</Text>
        </Text>
      </PressableScale>
    );
  if (!items.length) return null;
  return (
    <Section title="Recent activities" action="See all" onAction={onSeeAll}>
      <GlassCard radius={28} style={{ paddingHorizontal: 16, paddingVertical: 4 }}>
        {items.slice(0, 3).map((a, i) => {
          const hasDistance = a.distanceM > 0;
          const day = SHORT_DAY[new Date(a.startedAt).getDay()]!;
          const pace = hasDistance && a.movingSeconds > 0 ? formatPaceOrSpeed(a.sport, a.distanceM / a.movingSeconds, units) : null;
          const main = hasDistance ? { value: distanceValue(a.distanceM, units, 2), unit: distanceUnit(units) } : { value: String(Math.max(1, Math.round(a.movingSeconds / 60))), unit: 'min' };
          return (
            <PressableScale
              key={a.id}
              accessibilityRole="button"
              accessibilityLabel={`${a.title}, ${sportLabel(a.sport)}, ${day}. ${main.value} ${main.unit}${pace && pace !== '—' ? `, ${pace}` : ''}. Opens the activity`}
              onPress={() => router.push(`/activity/${a.id}`)}
              haptic="light"
              scaleTo={0.985}
              style={[styles.actRow, i ? { borderTopWidth: 1, borderTopColor: CARD_HAIRLINE } : null]}
            >
              <View style={styles.thumb}>
                {a.polyline ? (
                  <SvgRouteMap polyline={a.polyline} height={60} markers={false} animate={false} emptyText="" style={{ width: 60, borderRadius: 16 }} accessibilityLabel={`Route of ${a.title}`} />
                ) : (
                  <Image source={sportPhoto(a.sport)} style={StyleSheet.absoluteFill} contentFit="cover" />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
                  {a.title}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.meta, color: INK.meta }}>
                  {day} · {sportLabel(a.sport)} · {formatDuration(a.movingSeconds)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                <Text numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
                  <Text style={{ fontSize: 18, lineHeight: 23, fontFamily: t.font.family.metric, color: INK.title }}>{main.value}</Text>
                  <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.muted }}> {main.unit}</Text>
                </Text>
                {pace && pace !== '—' ? <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta, fontVariant: ['tabular-nums'] }}>{pace}</Text> : null}
              </View>
            </PressableScale>
          );
        })}
      </GlassCard>
    </Section>
  );
}

// ---------------------------------------------------------------- clubs, pacts and goals

function Row({ icon, title, meta, value, onPress, label, children, first }: { icon: IconName; title: string; meta: string; value?: string; onPress?: () => void; label: string; children?: ReactNode; first?: boolean }) {
  const t = useTheme();
  const body = (
    <>
      <CardWell icon={icon} size={40} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
          {title}
        </Text>
        <Text numberOfLines={2} style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.meta }}>
          {meta}
        </Text>
        {children}
      </View>
      {value ? <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>{value}</Text> : null}
      {onPress ? <Icon name="chevronRight" size={16} color={INK.faint} /> : null}
    </>
  );
  const style = [styles.row, first ? null : { borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }];
  if (!onPress)
    return (
      <View accessible accessibilityLabel={label} style={style}>
        {body}
      </View>
    );
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} onPress={onPress} haptic="light" scaleTo={0.985} style={style}>
      {body}
    </PressableScale>
  );
}

/** A 40-day club in progress: the day of the program and what is next. */
function ClubRow({ e, first }: { e: { enrolmentId: string; clubName: string; dayIndex: number; nextMilestone: number | null }; first: boolean }) {
  const router = useRouter();
  const today = useEnrolmentToday(e.enrolmentId);
  const days = today.data?.durationDays ?? null;
  const open = today.data ? today.data.tasks.filter((x) => !x.done).length : null;
  const toMilestone = e.nextMilestone != null ? e.nextMilestone - e.dayIndex : null;
  const meta = [open == null ? null : open ? `${open} ${open === 1 ? 'task' : 'tasks'} today` : 'Today’s tasks are done', toMilestone != null && toMilestone > 0 ? `milestone in ${toMilestone} ${toMilestone === 1 ? 'day' : 'days'}` : toMilestone === 0 ? 'milestone today' : null].filter(Boolean).join(' · ');
  return (
    <Row
      first={first}
      icon="users"
      title={e.clubName}
      meta={meta ? meta.charAt(0).toUpperCase() + meta.slice(1) : 'Club in progress'}
      value={days ? `Day ${e.dayIndex}/${days}` : `Day ${e.dayIndex}`}
      label={`${e.clubName}, day ${e.dayIndex}${days ? ` of ${days}` : ''}. ${meta}. Opens today in the club`}
      onPress={() => router.push(`/enrolment/${e.enrolmentId}`)}
    />
  );
}

/**
 * What you're working on (owner only): clubs in progress, pacts with friends
 * and your active goals. Goals are read here and changed in Your progress.
 */
export function Commitments() {
  const t = useTheme();
  const router = useRouter();
  const journey = useJourney();
  const goals = useGoals();
  const pacts = usePacts();
  const enrolments = journey.data?.enrolments ?? [];
  const pactList = pacts.data ?? [];
  const active = (goals.data ?? []).filter((g) => !g.done).slice(0, 2);
  const loading = (journey.isLoading && !journey.data) || (goals.isLoading && !goals.data) || (pacts.isLoading && !pacts.data);
  if (loading) return <Skeleton height={200} radius={28} />;
  const count = enrolments.length + pactList.length + active.length;

  return (
    <Section title="Clubs, pacts and goals">
      {count ? (
        <GlassCard radius={28} style={{ paddingHorizontal: 16, paddingVertical: 4 }}>
          {enrolments.map((e, i) => (
            <ClubRow key={e.enrolmentId} e={e} first={i === 0} />
          ))}
          {pactList.map((p, i) => (
            <Row
              key={p.id}
              first={!enrolments.length && i === 0}
              icon="handshake"
              title={p.name}
              meta={`${p.daysPerWeek} active days a week${p.streakWeeks ? ` · ${p.streakWeeks}-week streak together` : ''}`}
              value={`${Math.min(p.myActiveDays, p.daysPerWeek)}/${p.daysPerWeek}`}
              label={`Pact ${p.name}: you have ${p.myActiveDays} of ${p.daysPerWeek} active days this week${p.streakWeeks ? `, ${p.streakWeeks}-week streak together` : ''}. Opens the pact`}
              onPress={() => router.push(`/pacts/${p.id}`)}
            />
          ))}
          {active.map((g, i) => {
            const timed = !!GOAL_META[g.metric].time;
            return (
              <Row key={g.id} first={!enrolments.length && !pactList.length && i === 0} icon="target" title={goalTitle(g)} meta={`${!timed && g.current != null ? `${goalTarget(g.metric, g.current)} so far. ` : ''}${goalStatus(g)}`} label={`Goal: ${goalTitle(g)}. ${goalStatus(g)}`}>
                {!timed ? <ProgressTrack value={g.share} tone="action" height={6} accessibilityLabel={`${Math.round(g.share * 100)} percent of the goal`} style={{ marginTop: 6 }} /> : null}
              </Row>
            );
          })}
        </GlassCard>
      ) : (
        <GlassCard radius={28} style={{ padding: 20, gap: 12 }}>
          <Text style={{ fontSize: 17, lineHeight: 23, fontFamily: t.font.family.semibold, color: INK.title }}>Nothing on the go yet</Text>
          <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.body }}>A free 40-day club gives each day a small plan, with people doing it alongside you.</Text>
          <CardFooter label="Find a club" onPress={() => router.navigate('/clubs')} />
        </GlassCard>
      )}
    </Section>
  );
}

/** While insights load: where the strip and the Training card will be. */
export function BlocksSkeleton() {
  return (
    <View style={{ gap: 34 }}>
      <Skeleton height={150} radius={28} />
      <Skeleton height={300} radius={28} />
    </View>
  );
}

const styles = StyleSheet.create({
  vRule: { width: 1, alignSelf: 'stretch', backgroundColor: CARD_HAIRLINE },
  axis: { fontSize: 13, lineHeight: 17, color: INK.meta },
  actRow: { minHeight: 84, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  thumb: { width: 60, height: 60, borderRadius: 16, overflow: 'hidden', backgroundColor: '#16171B' },
  row: { minHeight: 72, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 14 },
  retry: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 },
});
