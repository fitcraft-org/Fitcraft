import {
  CHALLENGE_TEMPLATES,
  MAX_KG_PER_WEEK,
  type ChallengeGoal,
  type ChallengeRule,
  type ChallengeSuggestion,
  type ChallengeUnit,
} from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { HAIRLINE, INK, IconWell, META } from '@/components/challenges/Parts';
import { GOAL_LOOK, WEEKDAYS, addDays, amount, shortDate } from '@/components/challenges/look';
import { FrostPage } from '@/components/frost/FrostPage';
import { VitalFill } from '@/components/frost/Materials';
import { ACCENT, GlassCard, NeuButton, NeuSegment, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useChallengeSuggestions, useStartChallenge } from '@/features/challenges/queries';
import { useMeData, useToday } from '@/features/me/queries';
import { useConnections } from '@/features/social/network';
import { flattenPages } from '@/features/social/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

type Mode = 'template' | 'custom' | 'suggested';

const GOALS: ChallengeGoal[] = ['pushups', 'pullups', 'six_pack', 'daily_walk', 'yoga_weekly', 'gym_weekly', 'weight_loss', 'fat_loss'];

const CUSTOM_RULES: { rule: ChallengeRule; label: string; units: ChallengeUnit[] }[] = [
  { rule: 'best_set', label: 'Best in one go', units: ['reps', 'seconds', 'minutes', 'km'] },
  { rule: 'daily_target', label: 'A daily goal', units: ['steps', 'minutes', 'km'] },
  { rule: 'weekly_sessions', label: 'Sessions each week', units: ['sessions'] },
  { rule: 'total_sessions', label: 'Total sessions', units: ['sessions'] },
  { rule: 'reach_down', label: 'Bring a time down', units: ['seconds', 'minutes'] },
];

const UNIT_LABEL: Record<ChallengeUnit, string> = { reps: 'Reps', seconds: 'Seconds', kg: 'kg', percent: '%', sessions: 'Sessions', steps: 'Steps', minutes: 'Minutes', km: 'km' };

interface Form {
  goal: ChallengeGoal;
  title: string;
  rule: ChallengeRule;
  unit: ChallengeUnit;
  target: number;
  targetIsChange: boolean;
  start: number | null;
  perWeek: number | null;
  weeks: number;
  days: number[];
  variation: string;
  startedFrom: Mode;
}

function fromTemplate(goal: ChallengeGoal, startedFrom: Mode): Form {
  const t = CHALLENGE_TEMPLATES[goal];
  return {
    goal,
    title: goal === 'custom' ? '' : t.title === '25 push-ups' ? '25 Push-Ups' : t.title === '10 pull-ups' ? '10 Pull-Ups' : t.title,
    rule: t.rule,
    unit: t.unit,
    target: t.defaultTarget,
    targetIsChange: t.targetIsChange,
    start: t.startQuestion ? (goal === 'pushups' ? 8 : goal === 'pullups' ? 3 : goal === 'weight_loss' ? 75 : goal === 'fat_loss' ? 26 : 5) : null,
    perWeek: t.perWeek,
    weeks: t.weeks,
    days: [...t.days],
    variation: t.variation ?? '',
    startedFrom,
  };
}

function fromSuggestion(s: ChallengeSuggestion): Form {
  const t = CHALLENGE_TEMPLATES[s.goal];
  return { goal: s.goal, title: s.title, rule: t.rule, unit: s.unit, target: s.target, targetIsChange: t.targetIsChange, start: s.start, perWeek: s.perWeek, weeks: s.weeks, days: [...s.days], variation: t.variation ?? '', startedFrom: 'suggested' };
}

/** The exact win condition, in plain words (the server writes the final one from the same choices). */
function winText(f: Form, endDate: string) {
  const by = shortDate(endDate);
  switch (f.rule) {
    case 'best_set':
      return `Win by doing ${amount(f.target, f.unit)}${f.unit === 'reps' ? ` consecutive ${f.variation ? f.variation.toLowerCase() + 's' : 'reps'}` : ''} in one set, logged by ${by}. Separate sets don't add together.`;
    case 'reach_down':
      if (f.goal === 'weight_loss' && f.start != null) return `Win by reaching ${amount(Math.max(0, f.start - f.target), 'kg')} (${f.target} kg below your start) by ${by}. Check-ins stay private.`;
      if (f.goal === 'fat_loss') return `Win by reaching ${f.target} % body fat by ${by}. Check-ins stay private.`;
      return `Win by bringing it down to ${amount(f.target, f.unit)} by ${by}.`;
    case 'weekly_sessions':
      return `Win by completing ${f.perWeek ?? 1} sessions every week for ${f.weeks} weeks.`;
    case 'total_sessions':
      return `Win by completing ${f.target} sessions by ${by}.`;
    case 'daily_target':
      return `Win by reaching ${amount(f.target, f.unit)} on each of your ${f.days.length} ${f.days.length === 1 ? 'day' : 'days'} a week, for ${f.weeks} ${f.weeks === 1 ? 'week' : 'weeks'}.`;
  }
}

function Num({ label, value, onChange, step = 1, min = 0, max = 100_000, decimals = 0, unit }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; decimals?: number; unit?: string }) {
  const [text, setText] = useState<string | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v * 10 ** decimals) / 10 ** decimals));
  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.field}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <NeuButton round={44} icon="minus" accessibilityLabel={`Less ${label}`} disabled={value <= min} onPress={() => onChange(clamp(value - step))} />
        <SoftWell radius={22} style={styles.numWell}>
          <TextInput
            value={text ?? String(value)}
            onChangeText={setText}
            onBlur={() => {
              const n = Number((text ?? '').replace(',', '.'));
              if (text != null && Number.isFinite(n)) onChange(clamp(n));
              setText(null);
            }}
            keyboardType="decimal-pad"
            accessibilityLabel={label}
            style={[styles.numInput, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
          />
          {unit ? <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{unit}</Text> : null}
        </SoftWell>
        <NeuButton round={44} icon="plus" accessibilityLabel={`More ${label}`} disabled={value >= max} onPress={() => onChange(clamp(value + step))} />
      </View>
    </View>
  );
}

function Chips<T extends string | number>({ options, value, onChange, label }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.key === value;
        const inner = <Text style={{ fontFamily: on ? font.family.semibold : font.family.regular, fontSize: 14.5, lineHeight: 19, color: on ? INK.hi : INK.muted }}>{o.label}</Text>;
        return (
          <Pressable key={String(o.key)} accessibilityRole="radio" accessibilityLabel={o.label} accessibilityState={{ checked: on }} onPress={() => onChange(o.key)}>
            {on ? (
              <SoftRaised radius={22} style={styles.chip}>
                {inner}
              </SoftRaised>
            ) : (
              <SoftWell radius={22} style={styles.chip}>
                {inner}
              </SoftWell>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Start a personalised challenge (slide 3): choose a template, create your
 * own, or take a suggestion from Intelligence; then one setup screen with the
 * starting point and target, start date and days, solo or friends, and the
 * exact win condition before you start.
 */
export default function NewChallenge() {
  const t = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string; goal?: string }>();
  const me = useMeData();
  const { today } = useToday();
  const startCh = useStartChallenge();
  const initialMode: Mode = params.mode === 'custom' || params.mode === 'suggested' ? params.mode : 'template';
  const [mode, setMode] = useState<Mode>(initialMode);
  const [form, setForm] = useState<Form | null>(() =>
    initialMode === 'custom' ? fromTemplate('custom', 'custom') : params.goal && params.goal in CHALLENGE_TEMPLATES ? fromTemplate(params.goal as ChallengeGoal, 'template') : null,
  );
  const [when, setWhen] = useState<'today' | 'tomorrow' | 'monday'>('today');
  const [withFriends, setWithFriends] = useState(false);
  const [invite, setInvite] = useState<string[]>([]);
  const suggestions = useChallengeSuggestions(mode === 'suggested');
  const following = useConnections(me.id, 'following');
  const people = flattenPages(following.data).slice(0, 20);

  const age = me.health?.birthYear ? new Date(`${today}T12:00:00Z`).getUTCFullYear() - me.health.birthYear : null;
  const adult = age != null && age >= 18;
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  const dow = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
  const startDate = when === 'today' ? today : when === 'tomorrow' ? addDays(today, 1) : addDays(today, 8 - dow);
  const endDate = form ? addDays(startDate, form.weeks * 7 - 1) : startDate;
  const template = form ? CHALLENGE_TEMPLATES[form.goal] : null;
  const look = form ? GOAL_LOOK[form.goal] : null;
  const pace = form?.goal === 'weight_loss' ? form.target / Math.max(1, form.weeks) : 0;
  const tooFast = form?.goal === 'weight_loss' && pace > MAX_KG_PER_WEEK;
  const minWeeks = form ? Math.ceil(form.target / MAX_KG_PER_WEEK) : 0;
  const badTarget =
    !!form &&
    ((form.rule === 'best_set' && form.start != null && form.target <= form.start) ||
      (form.goal === 'fat_loss' && (form.target < 10 || form.target > 40 || (form.start != null && form.target >= form.start))));
  const ready = !!form && form.title.trim().length >= 2 && form.days.length > 0 && !tooFast && !badTarget && !(template?.adultOnly && !adult);

  const submit = () => {
    if (!form) return;
    startCh.mutate(
      {
        goal: form.goal,
        title: form.title.trim(),
        rule: form.rule,
        unit: form.unit,
        target: form.target,
        targetIsChange: form.targetIsChange,
        start: form.start,
        perWeek: form.rule === 'weekly_sessions' ? (form.perWeek ?? 1) : null,
        weeks: form.weeks,
        startDate,
        days: [...form.days].sort(),
        variation: form.variation.trim() || null,
        withFriends,
        invite: withFriends ? invite : [],
        startedFrom: form.startedFrom,
      },
      {
        onSuccess: (run) => router.replace(`/challenges/my/${run.id}`),
        onError: (e) => Alert.alert(e instanceof ApiError && e.code === 'pace_too_fast' ? 'A gentler pace, please' : "Couldn't start", errorMessage(e)),
      },
    );
  };

  const footer = form ? (
    <Pressable accessibilityRole="button" accessibilityLabel="Start challenge" accessibilityState={{ disabled: !ready || startCh.isPending }} disabled={!ready || startCh.isPending} onPress={submit}>
      <VitalFill radius={28} style={[styles.start, !ready ? { opacity: 0.45 } : null]}>
        <Icon name="play" size={18} color="#06121F" />
        <Text style={{ fontFamily: font.family.semibold, fontSize: 17, color: '#06121F' }}>{startCh.isPending ? 'Starting…' : 'Start challenge'}</Text>
      </VitalFill>
    </Pressable>
  ) : undefined;

  return (
    <FrostPage scene="challenges" title="New challenge" titleIcon="target" fallback="/challenges" keyboard footer={footer} contentStyle={{ gap: 32, paddingBottom: 24 }}>
      <Enter>
        <NeuSegment
          accessibilityLabel="How to start"
          options={[
            { key: 'template', label: 'Template' },
            { key: 'custom', label: 'My own' },
            { key: 'suggested', label: 'Suggested' },
          ]}
          value={mode}
          onChange={(m) => {
            setMode(m);
            setForm(m === 'custom' ? fromTemplate('custom', 'custom') : null);
          }}
        />
      </Enter>

      {mode === 'template' && !form ? (
        <Enter index={1} style={{ gap: 14 }}>
          <SectionLabel title="Choose a goal" style={{ marginHorizontal: 2 }} />
          <View style={styles.grid}>
            {GOALS.map((g) => {
              const tpl = CHALLENGE_TEMPLATES[g];
              const locked = tpl.adultOnly && !adult;
              return (
                <Pressable
                  key={g}
                  accessibilityRole="button"
                  accessibilityLabel={`${tpl.title}. ${tpl.blurb}${locked ? '. Adults only' : ''}`}
                  accessibilityState={{ disabled: locked }}
                  disabled={locked}
                  onPress={() => setForm(fromTemplate(g, 'template'))}
                  style={({ pressed }) => [styles.cell, { opacity: locked ? 0.45 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
                >
                  <SoftRaised radius={22} style={styles.goal}>
                    <IconWell icon={GOAL_LOOK[g].icon} tone={GOAL_LOOK[g].tone} size={44} />
                    <Text style={{ fontFamily: font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.hi }}>{tpl.title}</Text>
                    <Text style={{ fontFamily: font.family.regular, fontSize: 13, lineHeight: 18, color: INK.muted }}>{locked ? 'Adults only' : tpl.blurb}</Text>
                  </SoftRaised>
                </Pressable>
              );
            })}
          </View>
        </Enter>
      ) : null}

      {mode === 'suggested' && !form ? (
        <Enter index={1} style={{ gap: 14 }}>
          <SectionLabel title="Suggested for me" style={{ marginHorizontal: 2 }} />
          {suggestions.isLoading ? (
            <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Looking at your logged activity" style={{ gap: 18, paddingVertical: 6 }}>
              {[0, 1].map((i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <Skeleton width={46} height={46} radius={23} />
                  <View style={{ flex: 1, gap: 8 }}>
                    <Skeleton width="55%" height={15} radius={6} />
                    <Skeleton width="85%" height={13} radius={6} />
                  </View>
                </View>
              ))}
            </SkeletonOut>
          ) : suggestions.isError ? (
            <ErrorState error={suggestions.error} onRetry={() => void suggestions.refetch()} title="Couldn't load suggestions" />
          ) : (
            <Enter>
              {(suggestions.data ?? []).map((s, i) => (
                <Pressable
                  key={`${s.goal}-${i}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.title}. ${s.reason}`}
                  onPress={() => setForm(fromSuggestion(s))}
                  style={({ pressed }) => [styles.suggestion, i ? styles.rule : null, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <IconWell icon={GOAL_LOOK[s.goal].icon} tone="calm" size={46} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={{ fontFamily: font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.hi }}>{s.title}</Text>
                    <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>{s.reason}</Text>
                  </View>
                  <Icon name="chevronRight" size={16} color={INK.subtle} />
                </Pressable>
              ))}
            </Enter>
          )}
          {suggestions.data && !suggestions.data.length ? (
            <View style={{ gap: 14 }}>
              <Text style={styles.note}>Nothing to suggest yet. Record a few sessions and Intelligence will suggest a goal from them. You can still pick a template.</Text>
              <NeuButton
                label="Pick a template"
                icon="flag"
                height={50}
                onPress={() => {
                  setMode('template');
                  setForm(null);
                }}
              />
            </View>
          ) : null}
          <Text style={styles.note}>Suggestions come from your own records and never include weight or body-fat goals. You review and edit before starting.</Text>
        </Enter>
      ) : null}

      {form && template && look ? (
        <>
          <Enter index={1}>
            <GlassCard radius={32} tone="move" level="hero" style={{ padding: 20, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <IconWell icon={look.icon} tone={look.tone} size={48} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.meta, { color: INK.body }]}>{form.goal === 'custom' ? 'Your own goal' : template.blurb}</Text>
                  <SoftWell radius={16} style={{ marginTop: 8, paddingHorizontal: 14 }}>
                    <TextInput
                      value={form.title}
                      onChangeText={(title) => set({ title })}
                      placeholder="Name your goal"
                      placeholderTextColor={INK.subtle}
                      maxLength={60}
                      accessibilityLabel="Challenge name"
                      style={[{ height: 48, fontFamily: font.family.semibold, fontSize: 18, color: INK.hi }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
                    />
                  </SoftWell>
                </View>
              </View>
              {mode !== 'custom' ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Choose a different goal" onPress={() => setForm(null)} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
                  <Text style={{ fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: ACCENT.ink }}>Choose a different goal</Text>
                </Pressable>
              ) : null}
            </GlassCard>
          </Enter>

          {form.goal === 'custom' ? (
            <Enter index={2} style={{ gap: 14 }}>
              <SectionLabel title="What counts" style={{ marginHorizontal: 2 }} />
              <Chips
                label="Completion rule"
                options={CUSTOM_RULES.map((r) => ({ key: r.rule, label: r.label }))}
                value={form.rule}
                onChange={(rule) => {
                  const units = CUSTOM_RULES.find((r) => r.rule === rule)!.units;
                  set({ rule, unit: units[0]!, perWeek: rule === 'weekly_sessions' ? 3 : null, start: rule === 'best_set' || rule === 'reach_down' ? (form.start ?? 5) : null });
                }}
              />
              {CUSTOM_RULES.find((r) => r.rule === form.rule)!.units.length > 1 ? (
                <Chips label="Unit" options={CUSTOM_RULES.find((r) => r.rule === form.rule)!.units.map((u) => ({ key: u, label: UNIT_LABEL[u] }))} value={form.unit} onChange={(unit) => set({ unit })} />
              ) : null}
            </Enter>
          ) : null}

          <Enter index={3} style={{ gap: 14 }}>
            <SectionLabel title="Start and target" style={{ marginHorizontal: 2 }} />
            {form.goal === 'daily_walk' ? (
              <Chips label="Measure by" options={template.units.map((u) => ({ key: u, label: u === 'steps' ? 'Steps' : u === 'minutes' ? 'Time' : 'Distance' }))} value={form.unit} onChange={(unit) => set({ unit, target: unit === 'steps' ? 8000 : unit === 'km' ? 3 : 30 })} />
            ) : null}
            {form.start != null && (form.rule === 'best_set' || form.rule === 'reach_down') ? (
              <Num label={template.startQuestion ?? 'Starting point'} value={form.start} onChange={(start) => set({ start })} step={form.unit === 'kg' || form.unit === 'percent' ? 0.5 : 1} decimals={form.unit === 'kg' || form.unit === 'percent' ? 1 : 0} unit={form.unit === 'reps' ? 'reps' : UNIT_LABEL[form.unit]} />
            ) : null}
            {form.goal === 'weight_loss' ? (
              <View style={{ gap: 10 }}>
                <Text style={styles.field}>Lose</Text>
                <Chips label="Weight to lose" options={template.targetOptions.map((n) => ({ key: n, label: `${n} kg` }))} value={form.target} onChange={(target) => set({ target, weeks: Math.max(form.weeks, Math.ceil(target / MAX_KG_PER_WEEK)) })} />
              </View>
            ) : form.rule === 'weekly_sessions' ? (
              <Num label="Sessions each week" value={form.perWeek ?? 3} onChange={(perWeek) => set({ perWeek })} min={1} max={14} unit="a week" />
            ) : (
              <Num
                label={form.rule === 'daily_target' ? 'Each required day' : form.goal === 'fat_loss' ? 'Target body fat' : 'Target'}
                value={form.target}
                onChange={(target) => set({ target })}
                step={form.unit === 'steps' ? 500 : form.unit === 'percent' || form.unit === 'km' ? 0.5 : 1}
                decimals={form.unit === 'percent' || form.unit === 'km' ? 1 : 0}
                min={form.unit === 'percent' ? 10 : 1}
                max={form.unit === 'percent' ? 40 : 100_000}
                unit={form.unit === 'reps' ? 'reps' : UNIT_LABEL[form.unit]}
              />
            )}
            {form.rule === 'best_set' && form.unit === 'reps' ? (
              <SoftWell radius={16} style={{ paddingHorizontal: 14 }}>
                <TextInput
                  value={form.variation}
                  onChangeText={(variation) => set({ variation })}
                  placeholder="Variation that stays the same (e.g. Standard push-up)"
                  placeholderTextColor={INK.subtle}
                  maxLength={60}
                  accessibilityLabel="Variation"
                  style={[{ height: 50, fontFamily: font.family.regular, fontSize: 16, color: INK.hi }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
                />
              </SoftWell>
            ) : null}
            {badTarget ? (
              <View style={styles.warnRow} accessibilityLiveRegion="polite">
                <Icon name="alert" size={16} color={t.colors.warning} />
                <Text style={styles.warn}>{form.goal === 'fat_loss' ? 'Pick a target between 10 and 40 %, below where you are now.' : 'Set a target above your starting point.'}</Text>
              </View>
            ) : null}
          </Enter>

          <Enter index={4} style={{ gap: 14 }}>
            <SectionLabel title="Dates and days" style={{ marginHorizontal: 2 }} />
            <Chips
              label="Start"
              options={[
                { key: 'today', label: 'Today' },
                { key: 'tomorrow', label: 'Tomorrow' },
                { key: 'monday', label: dow === 1 ? 'Next Monday' : 'Monday' },
              ]}
              value={when}
              onChange={setWhen}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }} accessibilityLabel="Days that count">
              {WEEKDAYS.map((d) => {
                const on = form.days.includes(d.n);
                return (
                  <Pressable
                    key={d.n}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={d.name}
                    onPress={() => set({ days: on ? form.days.filter((x) => x !== d.n) : [...form.days, d.n] })}
                  >
                    {on ? (
                      <SoftRaised radius={22} style={styles.day}>
                        <Text style={{ fontFamily: font.family.semibold, fontSize: 15, color: INK.hi }}>{d.short}</Text>
                      </SoftRaised>
                    ) : (
                      <SoftWell radius={22} style={styles.day}>
                        <Text style={{ fontFamily: font.family.regular, fontSize: 15, color: INK.muted }}>{d.short}</Text>
                      </SoftWell>
                    )}
                  </Pressable>
                );
              })}
            </View>
            <Num label="How many weeks" value={form.weeks} onChange={(weeks) => set({ weeks })} min={1} max={52} unit={form.weeks === 1 ? 'week' : 'weeks'} />
            <Text style={styles.note}>
              {shortDate(startDate)} – {shortDate(endDate)}
              {form.rule === 'daily_target' ? '. Rest days you leave unticked never count against you.' : '. Reminders come on the days you tick, in your time zone.'}
            </Text>
            {tooFast ? (
              <View style={styles.warnRow} accessibilityLiveRegion="polite">
                <Icon name="alert" size={16} color={t.colors.warning} />
                <Text style={styles.warn}>
                  That’s faster than {MAX_KG_PER_WEEK} kg a week. Give it at least {minWeeks} weeks, or talk to an expert first.
                </Text>
              </View>
            ) : null}
          </Enter>

          <Enter index={5} style={{ gap: 14 }}>
            <SectionLabel title="Who takes part" style={{ marginHorizontal: 2 }} />
            <NeuSegment
              accessibilityLabel="Solo or with friends"
              options={[
                { key: 'solo', label: 'Go solo' },
                { key: 'friends', label: 'Invite friends' },
              ]}
              value={withFriends ? 'friends' : 'solo'}
              onChange={(v) => setWithFriends(v === 'friends')}
            />
            {withFriends ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {people.map((p) => {
                  const on = invite.includes(p.id);
                  return (
                    <Pressable key={p.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={p.displayName} onPress={() => setInvite((list) => (on ? list.filter((x) => x !== p.id) : [...list, p.id]))}>
                      {on ? (
                        <SoftRaised radius={22} style={styles.person}>
                          <Avatar name={p.displayName} url={p.avatarUrl} size={28} />
                          <Text style={{ fontFamily: font.family.semibold, fontSize: 14, color: INK.hi }}>{p.displayName.split(' ')[0]}</Text>
                          <Icon name="check" size={14} color={TONE.social.ink} />
                        </SoftRaised>
                      ) : (
                        <SoftWell radius={22} style={styles.person}>
                          <Avatar name={p.displayName} url={p.avatarUrl} size={28} />
                          <Text style={{ fontFamily: font.family.regular, fontSize: 14, color: INK.muted }}>{p.displayName.split(' ')[0]}</Text>
                        </SoftWell>
                      )}
                    </Pressable>
                  );
                })}
                {!people.length ? <Text style={styles.note}>Follow people to invite them. You can also attach the challenge to a post later.</Text> : null}
              </View>
            ) : null}
            {withFriends ? <Text style={styles.note}>Each friend starts from their own point. They see progress, never your {template.bodyData ? 'measurements' : 'personal numbers if you prefer'}.</Text> : null}
          </Enter>

          <Enter index={6} style={{ gap: 14 }}>
            <SectionLabel title="Your win condition" style={{ marginHorizontal: 2 }} />
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
              <IconWell icon="trophy" tone="reward" size={44} />
              <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 16, lineHeight: 23, color: INK.hi }}>{winText(form, endDate)}</Text>
            </View>
            {template.bodyData ? <Text style={styles.note}>Body measurements and photos stay private unless you choose to share them.</Text> : null}
            {form.rule === 'best_set' && form.unit === 'reps' ? <Text style={styles.note}>Stop if anything hurts. Rest days are part of getting stronger.</Text> : null}
          </Enter>
        </>
      ) : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  field: { fontFamily: font.family.medium, fontSize: 15, lineHeight: 20, color: '#C8D3E0' },
  meta: META,
  note: { paddingHorizontal: 2, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: '#A9B6C6' },
  warnRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 2 },
  warn: { flex: 1, fontFamily: font.family.medium, fontSize: 14, lineHeight: 20, color: '#EEF3F9' },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, paddingVertical: 14 },
  rule: { borderTopWidth: 1, borderTopColor: HAIRLINE },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6, rowGap: 12 },
  cell: { width: '50%', paddingHorizontal: 6 },
  goal: { padding: 16, gap: 10, minHeight: 148 },
  chip: { height: 44, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  numWell: { flex: 1, height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12 },
  numInput: { minWidth: 60, textAlign: 'center', fontFamily: font.family.metric, fontSize: 22, color: '#F4F8FC' },
  day: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingLeft: 8, paddingRight: 14 },
  start: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
});
