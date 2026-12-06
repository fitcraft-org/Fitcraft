import type { EvidenceRef, InsightFeedback, PlanItem, Pulse as PulseData } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { AssistantOrb } from '@/components/assistant/AssistantOrb';
import { CARD_HAIRLINE } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Icon, type IconName } from '@/components/Icon';
import { runIntelAction } from '@/components/intelligence/actions';
import { PlanSheet, planDay } from '@/components/intelligence/PlanSheet';
import { UNAVAILABLE_PULSE } from '@/components/intelligence/Pulse';
import { SleepSheet } from '@/components/intelligence/SleepSheet';
import { Enter, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useMilestones } from '@/features/community/queries';
import { useWeeklySummary } from '@/features/goals/queries';
import { useInsight, useInsightFeedback, usePatchPlanItem, usePlan, usePulse } from '@/features/intelligence/queries';
import { useJourney, useToday } from '@/features/me/queries';

const EVIDENCE_ICON: Record<EvidenceRef['kind'], IconName> = {
  activity: 'run',
  food_day: 'food',
  water_day: 'droplet',
  sleep: 'clock',
  goal: 'target',
  enrolment: 'users',
  challenge: 'swords',
  record: 'award',
};

/** "13–19 Nov", or "28 Oct – 3 Nov" across months. */
function windowText(w: { start: string; end: string }) {
  const f = (d: string, month: boolean) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', ...(month ? { month: 'short' } : {}), timeZone: 'UTC' });
  return w.start.slice(0, 7) === w.end.slice(0, 7) ? `${f(w.start, false)}–${f(w.end, true)}` : `${f(w.start, true)} – ${f(w.end, true)}`;
}

function shiftDay(localDate: string, days: number) {
  const d = new Date(`${localDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- shared pieces

/** A section of this page: a heading, then its content sitting open on the canvas. */
function Block({ title, right, children }: { title: string; right?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 14 }}>
      <SectionLabel title={title} right={right} style={{ marginHorizontal: 2 }} />
      {children}
    </View>
  );
}

/** A part of the page that could not load: what happened, in words, and one way to retry. */
function RetryLine({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <View accessibilityLiveRegion="polite" style={{ marginHorizontal: 2, gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="alert" size={16} color={INK.muted} />
        <Text style={[styles.body, { flex: 1 }]}>{text}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Try again" onPress={onRetry} style={styles.textButton}>
        <Text style={styles.link}>Try again</Text>
      </Pressable>
    </View>
  );
}

/** Rows shaped like the list that is loading. */
function RowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: 18, marginHorizontal: 2, paddingVertical: 6 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Skeleton width={36} height={36} radius={18} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="62%" height={15} />
            <Skeleton width="38%" height={13} />
          </View>
        </View>
      ))}
    </SkeletonOut>
  );
}

/** A row that leads somewhere else: icon, title, a line of meaning, a chevron. */
function NavRow({ icon, title, body, onPress, first }: { icon: IconName; title: string; body?: string; onPress: () => void; first?: boolean }) {
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={body ? `${title}. ${body}` : title} onPress={onPress} scaleTo={0.985} haptic="light" style={[styles.navRow, first ? null : styles.rule]}>
      <View style={styles.well}>
        <Icon name={icon} size={18} color={TONE.calm.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {body ? <Text style={styles.meta}>{body}</Text> : null}
      </View>
      <Icon name="chevronRight" size={16} color={INK.meta} />
    </PressableScale>
  );
}

// ---------------------------------------------------------------- insight

function Feedback({ id, mine }: { id: string; mine: InsightFeedback | null }) {
  const send = useInsightFeedback(id);
  // Two answers side by side; hiding the insight is a quieter choice beside the question.
  const chips: { kind: InsightFeedback; label: string; icon: IconName }[] = [
    { kind: 'useful', label: 'Useful', icon: 'check' },
    { kind: 'not_useful', label: 'Not useful', icon: 'close' },
  ];
  const hidden = mine === 'dismissed';
  return (
    <View style={{ gap: 6, paddingTop: 14, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
        <Text accessibilityLiveRegion="polite" style={[styles.meta, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.muted }]}>
          {send.isPending ? 'Saving your answer…' : 'Was this useful?'}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: hidden, disabled: send.isPending }}
          accessibilityLabel="Hide this"
          disabled={send.isPending}
          onPress={() => send.mutate('dismissed')}
          hitSlop={8}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, opacity: send.isPending ? 0.5 : 1 }}
        >
          <Icon name="eyeOff" size={15} color={hidden ? TONE.calm.ink : INK.muted} />
          <Text style={[styles.chipText, { color: hidden ? INK.title : INK.muted }]}>Hide this</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {chips.map((c) => {
          const on = mine === c.kind;
          return (
            <Pressable
              key={c.kind}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: send.isPending }}
              accessibilityLabel={c.label}
              disabled={send.isPending}
              onPress={() => send.mutate(c.kind)}
              hitSlop={4}
              style={{ flex: 1, opacity: send.isPending && !on ? 0.5 : 1 }}
            >
              {on ? (
                <SoftWell radius={20} style={[styles.chip, { justifyContent: 'center' }]}>
                  <Icon name={c.icon} size={14} color={TONE.calm.ink} />
                  <Text style={[styles.chipText, { color: INK.title }]}>{c.label}</Text>
                </SoftWell>
              ) : (
                <SoftRaised radius={20} style={[styles.chip, { justifyContent: 'center' }]}>
                  <Icon name={c.icon} size={14} color={INK.muted} />
                  <Text style={styles.chipText}>{c.label}</Text>
                </SoftRaised>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** The one thing on this page: what Intelligence noticed, what it means, and one action. */
function InsightHero({ pulse, onAction, feedback }: { pulse: PulseData; onAction: () => void; feedback?: InsightFeedback | null }) {
  return (
    <GlassCard tone="calm" radius={30} style={{ padding: 22, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <AssistantOrb size={22} halo={false} />
        {/* The orb carries the lavender; the words stay neutral. */}
        <Text numberOfLines={1} style={{ flex: 1, fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: INK.muted }}>
          {pulse.title}
          {pulse.observedWindow ? ` · ${windowText(pulse.observedWindow)}` : ''}
        </Text>
      </View>
      <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 26, lineHeight: 33, letterSpacing: -0.4, color: INK.title }}>
        {pulse.observation}
      </Text>
      {pulse.meaning ? <Text style={{ fontFamily: font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>{pulse.meaning}</Text> : null}
      <NeuButton label={pulse.action.label} icon="arrowRight" iconAfter height={54} onPress={onAction} style={{ marginTop: 4 }} />
      {pulse.id ? <Feedback id={pulse.id} mine={feedback ?? null} /> : null}
    </GlassCard>
  );
}

function HeroSkeleton() {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your insight">
      <Skeleton height={284} radius={30} />
    </SkeletonOut>
  );
}

/** The records behind the insight, as an open list: nothing is claimed without them. */
function Evidence({ id }: { id: string }) {
  const q = useInsight(id);
  const d = q.data;
  if (!d) {
    if (q.isLoading)
      return (
        <Block title="Why you're seeing this">
          <RowsSkeleton />
        </Block>
      );
    if (q.isError)
      return (
        <Block title="Why you're seeing this">
          <RetryLine text="Couldn’t load the records behind this insight." onRetry={() => void q.refetch()} />
        </Block>
      );
    return null;
  }
  const shown = d.evidence.slice(0, 12);
  return (
    <Block title="Why you're seeing this" right={shown.length ? `${shown.length} ${shown.length === 1 ? 'record' : 'records'}` : undefined}>
      <Enter>
        <Text style={[styles.body, { marginHorizontal: 2 }]}>{d.why}</Text>
      </Enter>
      {shown.length ? (
        <Enter index={1}>
          {shown.map((e, i) => (
            <View key={`${e.kind}-${e.id}`} style={[styles.evRow, i ? styles.rule : null]}>
              <View style={styles.well}>
                <Icon name={EVIDENCE_ICON[e.kind]} size={17} color={TONE.calm.ink} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={1} style={styles.rowTitle}>
                  {e.label}
                </Text>
                <Text numberOfLines={1} style={styles.meta}>
                  {[e.localDate ? planDay(e.localDate) : null, e.source].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </View>
          ))}
        </Enter>
      ) : null}
      {d.limits ? (
        <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 2 }}>
          <Icon name="info" size={15} color={INK.meta} />
          <Text style={[styles.meta, { flex: 1, lineHeight: 19 }]}>{d.limits}</Text>
        </View>
      ) : null}
    </Block>
  );
}

// ---------------------------------------------------------------- plan

function PlanRow({ item, first, today }: { item: PlanItem; first: boolean; today: string }) {
  const patch = usePatchPlanItem();
  const done = item.state === 'done';
  const busy = patch.isPending;
  return (
    <View style={[styles.planRow, first ? null : styles.rule, busy ? { opacity: 0.6 } : null]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done, busy }}
        accessibilityLabel={`${item.title}, ${planDay(item.localDate)}${done ? ', done' : ''}`}
        disabled={busy}
        onPress={() => patch.mutate({ id: item.id, patch: { state: done ? 'accepted' : 'done' } })}
        hitSlop={10}
        // Done is sage, with a tick and the word "Done" in the line below.
        style={[styles.check, done ? { backgroundColor: TONE.reward.ink, borderColor: TONE.reward.ink } : null]}
      >
        {done ? <Icon name="check" size={14} color="#06121F" /> : null}
      </Pressable>
      <View style={{ flex: 1, gap: 2, opacity: done ? 0.55 : 1 }}>
        <Text style={[styles.rowTitle, { textDecorationLine: done ? 'line-through' : 'none' }]}>{item.title}</Text>
        <Text style={styles.meta}>
          {item.localDate === today ? 'Today' : planDay(item.localDate)}
          {item.minutes ? ` · ${item.minutes} min` : ''}
          {item.state === 'deferred' ? ' · Moved' : ''}
          {done ? ' · Done' : ''}
        </Text>
      </View>
      {!done ? (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel="Move to the next day" disabled={busy} onPress={() => patch.mutate({ id: item.id, patch: { state: 'deferred', localDate: shiftDay(item.localDate, 1) } })} style={styles.iconBtn}>
            <Icon name="clock" size={18} color={INK.muted} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Remove from plan" disabled={busy} onPress={() => patch.mutate({ id: item.id, patch: { state: 'dropped' } })} style={styles.iconBtn}>
            <Icon name="close" size={18} color={INK.muted} />
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

function Plan({ onPlan }: { onPlan: () => void }) {
  const { today } = useToday();
  const q = usePlan();
  const items = (q.data ?? []).filter((p) => p.state !== 'dropped' && (p.localDate >= today || (p.state === 'done' && p.localDate >= shiftDay(today, -2)))).sort((a, b) => a.localDate.localeCompare(b.localDate));
  return (
    <Block title="Your plan" right={items.length ? `${items.filter((i) => i.state === 'done').length} of ${items.length} done` : undefined}>
      {q.isLoading ? (
        <RowsSkeleton />
      ) : q.isError && !q.data ? (
        <RetryLine text="Couldn’t load your plan. Nothing in it has changed." onRetry={() => void q.refetch()} />
      ) : items.length ? (
        <Enter>
          {items.map((item, i) => (
            <PlanRow key={item.id} item={item} first={i === 0} today={today} />
          ))}
        </Enter>
      ) : (
        <Enter>
          <Text style={[styles.body, { marginHorizontal: 2 }]}>No steps planned. Intelligence can suggest a week from the days you usually move, and you keep only what suits you.</Text>
        </Enter>
      )}
      <NeuButton label={items.length ? 'Plan another week' : 'Plan my week'} icon="calendar" height={52} onPress={onPlan} />
    </Block>
  );
}

// ---------------------------------------------------------------- patterns and reflections

function Patterns() {
  const journey = useJourney();
  const summary = useWeeklySummary();
  const days = journey.data?.days ?? [];
  const last7 = days.slice(-7).filter((d) => d.active).length;
  const prev7 = days.slice(-14, -7).filter((d) => d.active).length;
  const max = Math.max(7, last7, prev7);
  if (!days.length) {
    if (journey.isLoading)
      return (
        <Block title="Patterns">
          <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your patterns">
            <Skeleton height={120} radius={22} />
          </SkeletonOut>
        </Block>
      );
    if (journey.isError)
      return (
        <Block title="Patterns">
          <RetryLine text="Couldn’t load your patterns." onRetry={() => void journey.refetch()} />
        </Block>
      );
    return null;
  }
  // What the two bars say, in one sentence.
  const reading =
    last7 === prev7
      ? `Active on ${last7} of the last 7 days, the same as the week before.`
      : last7 > prev7
        ? `Active on ${last7} of the last 7 days, ${last7 - prev7} more than the week before.`
        : `Active on ${last7} of the last 7 days, ${prev7 - last7} fewer than the week before.`;
  // Two strengths of one tone: the last 7 days in lavender, the 7 before in soft white.
  const bar = (n: number, label: string, color: string) => (
    <View style={{ gap: 8 }} accessible accessibilityLabel={`${label}: active on ${n} of 7 days`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={styles.meta}>{label}</Text>
        <Text style={{ fontFamily: font.family.metric, fontSize: 16, lineHeight: 20, color: INK.title }}>
          {n}
          <Text style={{ fontFamily: font.family.meta, fontSize: 13, color: INK.meta }}> of 7 days</Text>
        </Text>
      </View>
      <SoftWell radius={5} style={{ height: 10, padding: 2 }}>
        <View style={{ width: `${Math.max(3, (n / max) * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: color }} />
      </SoftWell>
    </View>
  );
  return (
    <Block title="Patterns">
      <Enter style={{ marginHorizontal: 2, gap: 16 }}>
        <Text style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 23, color: INK.title }}>{reading}</Text>
        {bar(last7, 'Last 7 days', TONE.calm.ink)}
        {bar(prev7, 'The 7 days before', 'rgba(238,243,249,0.55)')}
        {summary.data?.text ? (
          <View style={{ gap: 4, marginTop: 4 }}>
            <Text style={styles.meta}>Last week, Mon–Sun</Text>
            <Text style={styles.body}>{summary.data.text}</Text>
          </View>
        ) : null}
        <Text style={[styles.meta, { lineHeight: 19 }]}>From sessions recorded in FitCraft or imported from your health apps.</Text>
      </Enter>
    </Block>
  );
}

/** Day 0, 10, 20, 30 and 40 of a 40-day club: reached ones raised, the rest cut in. */
function ClubReflection({ enrolmentId, clubName, dayIndex }: { enrolmentId: string; clubName: string; dayIndex: number }) {
  const m = useMilestones(enrolmentId);
  if (!m.data)
    return m.isLoading ? (
      <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your club reflection">
        <Skeleton height={172} radius={26} />
      </SkeletonOut>
    ) : null;
  const reached = m.data.milestones.filter((s) => s.reached).at(-1) ?? null;
  const next = m.data.milestones.find((s) => !s.reached) ?? null;
  return (
    <Enter>
      <GlassCard radius={26} blur={false} style={{ padding: 20, gap: 14 }}>
        <Text style={[styles.meta, { fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: INK.muted }]}>
          {clubName} · Day {dayIndex}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[{ day: 0, stage: 'Start', reached: true, tasksCompleted: 0, tasksAvailable: 0 }, ...m.data.milestones].map((s) => (
            <View key={s.day} style={{ flex: 1, alignItems: 'center', gap: 6 }} accessible accessibilityLabel={`Day ${s.day}, ${s.stage}${s.reached ? ', reached' : ', not reached yet'}`}>
              {s.reached ? (
                <SoftRaised radius={20} style={styles.node}>
                  <Text style={{ fontFamily: font.family.metricStrong, fontSize: 14, lineHeight: 18, color: INK.title }}>{s.day}</Text>
                </SoftRaised>
              ) : (
                <SoftWell radius={20} style={styles.node}>
                  <Text style={{ fontFamily: font.family.metric, fontSize: 14, lineHeight: 18, color: INK.meta }}>{s.day}</Text>
                </SoftWell>
              )}
            </View>
          ))}
        </View>
        <Text style={styles.body}>
          {reached ? `Reached ${reached.stage} at Day ${reached.day}.` : 'Started on Day 0.'}
          {next ? ` Next: ${next.stage} at Day ${next.day}.` : ' All milestones reached.'}
        </Text>
        <Text style={[styles.meta, { lineHeight: 19 }]}>The day count shows time in the programme, not how your body has changed.</Text>
      </GlassCard>
    </Enter>
  );
}

function Reflections() {
  const router = useRouter();
  const journey = useJourney();
  const enrolment = journey.data?.enrolments[0] ?? null;
  const { today } = useToday();
  const lastMonth = shiftDay(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  return (
    <Block title="Reflections">
      {enrolment ? <ClubReflection enrolmentId={enrolment.enrolmentId} clubName={enrolment.clubName} dayIndex={enrolment.dayIndex} /> : null}
      <NavRow first icon="calendar" title="Your last month in review" body="Sessions, time and new bests, as a short story" onPress={() => router.push(`/recap/${lastMonth}`)} />
    </Block>
  );
}

// ---------------------------------------------------------------- screen

/**
 * FitCraft Intelligence: the insight behind the Pulse and its evidence, your
 * plan, patterns, 40-day reflections, a conversation that keeps the same
 * numbers, expert support, and control over what Intelligence reads.
 */
export default function IntelligenceScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ insight?: string; plan?: string; sleep?: string }>();
  const pulse = usePulse();
  const current = pulse.isError ? UNAVAILABLE_PULSE : pulse.data;
  const insightId = params.insight ?? current?.id ?? null;
  const detail = useInsight(insightId);
  const shown: PulseData | undefined = detail.data ?? current;
  const [planOpen, setPlanOpen] = useState(params.plan === '1');
  const [sleepOpen, setSleepOpen] = useState(params.sleep === '1');

  const ask = (prompt?: string) =>
    router.push({ pathname: '/track/chat', params: { ...(insightId ? { insightId } : {}), ...(prompt ? { prompt } : {}) } });

  return (
    <FrostPage title="Intelligence" titleIcon="sparkle" scene="profile" fallback="/you" contentStyle={{ gap: 34 }} onRefresh={() => Promise.all([pulse.refetch(), insightId ? detail.refetch() : null])}>
      {/* The hero rises in once the insight is here, over its skeleton fading out. */}
      {shown ? (
        <Enter>
          <InsightHero
            pulse={shown}
            feedback={detail.data?.myFeedback}
            onAction={() =>
              shown.state === 'UNAVAILABLE'
                ? void pulse.refetch()
                : shown.action.type === 'OPEN_PLAN_BUILDER'
                  ? setPlanOpen(true)
                  : shown.action.type === 'OPEN_INTELLIGENCE'
                    ? undefined
                    : runIntelAction(router, shown.action, { insightId, ruleKey: shown.ruleKey, onLogSleep: () => setSleepOpen(true) })
            }
          />
        </Enter>
      ) : (
        <HeroSkeleton />
      )}

      {insightId ? (
        <Enter index={1}>
          <Evidence id={insightId} />
        </Enter>
      ) : null}

      <Enter index={2}>
        <Plan onPlan={() => setPlanOpen(true)} />
      </Enter>
      <Patterns />
      <Enter index={4}>
        <Reflections />
      </Enter>

      <Enter index={5}>
        <Block title="Ask Intelligence">
          <Pressable accessibilityRole="button" accessibilityLabel={insightId ? 'Ask about this insight' : 'Ask Intelligence'} onPress={() => ask()}>
            <SoftRaised radius={28} style={styles.askRow}>
              <AssistantOrb size={30} halo={false} />
              <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 16, lineHeight: 21, color: INK.muted }}>{insightId ? 'Ask about this…' : 'Ask anything about your progress…'}</Text>
              <Icon name="arrowRight" size={18} color={ACCENT.ink} />
            </SoftRaised>
          </Pressable>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {['Why this?', 'Make next week lighter', 'What should I focus on?'].map((q) => (
              <Pressable key={q} accessibilityRole="button" accessibilityLabel={`Ask: ${q}`} onPress={() => ask(q)} hitSlop={4}>
                <SoftWell radius={20} style={styles.chip}>
                  <Text style={styles.chipText}>{q}</Text>
                </SoftWell>
              </Pressable>
            ))}
          </View>
        </Block>
      </Enter>

      <Enter index={6} style={{ gap: 6 }}>
        <SectionLabel title="Support and privacy" style={{ marginHorizontal: 2 }} />
        <View>
          <NavRow first icon="users" title="Find an expert" body="For pain, injury, a health condition or a nutrition plan. You choose what to share before anything is sent." onPress={() => router.push('/experts')} />
          <NavRow icon="shield" title="Data and privacy" body="Choose what Intelligence reads, or clear its history" onPress={() => router.push('/settings/intelligence')} />
        </View>
      </Enter>

      <PlanSheet visible={planOpen} onClose={() => setPlanOpen(false)} insightId={insightId} />
      <SleepSheet visible={sleepOpen} onClose={() => setSleepOpen(false)} />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  body: { fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body },
  meta: { fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.meta },
  rowTitle: { fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.title },
  link: { fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: ACCENT.ink },
  textButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: 12 },
  chip: { height: 40, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7 },
  chipText: { fontFamily: font.family.medium, fontSize: 14, lineHeight: 18, color: INK.muted },
  well: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.calm.soft },
  evRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingVertical: 10, paddingHorizontal: 2 },
  rule: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 10, paddingHorizontal: 2 },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.3)', alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  node: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 12, paddingHorizontal: 2 },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12, paddingHorizontal: 16 },
});
