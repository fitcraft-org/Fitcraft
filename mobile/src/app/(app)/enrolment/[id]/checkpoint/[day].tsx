import type { CheckpointDay, CheckpointDetail, CheckpointInput, PlanAdjustment } from '@fitcraft/shared';
import { CHECKPOINT_DAYS, PLAN_ADJUSTMENTS } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, IconWell, PageSkeleton } from '@/components/challenges/Parts';
import { AnswersList, Comparison, NoteCard, SummaryCard } from '@/components/clubs/Checkpoint';
import { Field, Stepper } from '@/components/clubs/Field';
import { clubStyles } from '@/components/clubs/Parts';
import { CHECKPOINT_LOOK, ENERGY_TEXT, PLAN_TEXT } from '@/components/clubs/look';
import { CARD_HAIRLINE, CardChip, CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, GlassCard, NeuButton, NeuSegment, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Icon } from '@/components/Icon';
import { Enter, ErrorState, Text } from '@/components/ui';
import { useCheckpoint, useSubmitCheckpoint } from '@/features/clubs/queries';
import { errorMessage } from '@/lib/api';

interface Form {
  activeMinutes: number;
  steps: number | null;
  energy: number;
  sleepHours: number | null;
  weightKg: number | null;
  shareWeight: boolean;
  plan: PlanAdjustment;
  note: string;
}

/** Saved answers first, then what the records suggest, then gentle defaults. */
function initialForm(d: CheckpointDetail): Form {
  const a = d.answers;
  const s = d.suggested;
  const measured = a && (a.day === 0 || a.day === 40) ? a : null;
  return {
    activeMinutes: measured?.activeMinutes ?? s?.activeMinutes ?? 20,
    steps: measured ? measured.steps : (s?.steps ?? null),
    energy: a && 'energy' in a ? a.energy : 3,
    sleepHours: measured ? (measured.sleepHours ?? null) : (s?.sleepHours ?? null),
    weightKg: measured ? (measured.weightKg ?? null) : null,
    shareWeight: measured?.shareWeight ?? false,
    plan: a?.day === 20 ? a.plan : (d.suggestion?.plan ?? 'keep'),
    note: a?.note ?? '',
  };
}

function payload(day: CheckpointDay, f: Form): CheckpointInput {
  const note = f.note.trim() || undefined;
  if (day === 10) return { day, energy: f.energy, note };
  if (day === 20) return { day, plan: f.plan, note };
  return { day, activeMinutes: f.activeMinutes, steps: f.steps, energy: f.energy, sleepHours: f.sleepHours, weightKg: f.weightKg, shareWeight: f.weightKg != null && f.shareWeight, note };
}

/** An optional number: shown as a stepper once added, "Add" until then. */
function Optional({ label, hint, value, onChange, start, step, decimals, unit, min, max }: { label: string; hint?: string; value: number | null; onChange: (v: number | null) => void; start: number; step: number; decimals?: number; unit: string; min: number; max: number }) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={clubStyles.field}>{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={value == null ? `Add ${label}` : `Skip ${label}`}
          onPress={() => onChange(value == null ? start : null)}
          style={{ minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: font.family.semibold, fontSize: 14, lineHeight: 19, color: ACCENT.ink }}>{value == null ? 'Add' : 'Skip'}</Text>
        </Pressable>
      </View>
      {value != null ? <Stepper label={label} value={value} onChange={onChange} step={step} decimals={decimals} unit={unit} min={min} max={max} /> : <Text style={clubStyles.small}>{hint ?? 'Optional'}</Text>}
    </View>
  );
}

const ENERGY = [1, 2, 3, 4, 5].map((k) => ({ key: String(k), label: ENERGY_TEXT[k]! }));

/**
 * One checkpoint of the 40 days (slide 1): Day 0 sets a baseline, Day 10
 * reviews early progress from real check-ins, Day 20 adjusts the plan, and
 * Day 40 compares results with Day 0. Premium programs add the expert's note.
 */
export default function CheckpointScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; day: string }>();
  const day = CHECKPOINT_DAYS.find((d) => String(d) === params.day) ?? 0;
  const q = useCheckpoint(params.id, day);
  const save = useSubmitCheckpoint(params.id, day);
  const [form, setForm] = useState<Form | null>(null);
  const d = q.data;

  if (!d) {
    return (
      <FrostPage scene="clubs" title={`Day ${day}`} titleIcon={CHECKPOINT_LOOK[day].icon} fallback="/clubs">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't open this checkpoint" /> : <PageSkeleton hero={200} />}
      </FrostPage>
    );
  }

  const f = form ?? initialForm(d);
  const set = (patch: Partial<Form>) => setForm({ ...f, ...patch });
  const editable = d.canEdit;
  const measures = day === 0 || day === 40;

  const submit = () =>
    save.mutate(payload(day, f), {
      onSuccess: () => {
        setForm(null);
        if (day !== 40) router.back();
      },
      onError: (e) => Alert.alert('Couldn’t save', errorMessage(e)),
    });

  return (
    <FrostPage
      scene="clubs"
      title={`Day ${day}`}
      titleIcon={CHECKPOINT_LOOK[day].icon}
      fallback="/clubs"
      keyboard
      footer={editable ? <NeuButton label={save.isPending ? 'Saving…' : d.answers ? 'Save changes' : day === 40 ? 'Compare results' : 'Save'} icon="check" wellIcon height={56} disabled={save.isPending} onPress={submit} /> : undefined}
      footerSpace={editable ? 72 : 0}
      contentStyle={{ gap: 32 }}
      onRefresh={() => q.refetch()}
    >
      <Enter>
        <GlassCard radius={32} tone="move" level="hero" style={{ padding: 22, gap: 14 }}>
          <CardHeader
            size="lg"
            header
            icon={CHECKPOINT_LOOK[day].icon}
            tone="move"
            title={d.title}
            titleLines={2}
            meta={`Day ${day} · Checkpoint`}
          />
          {d.state === 'done' ? <CardChip label="Saved" icon="check" tone="reward" /> : d.state === 'open' ? <CardChip label="Open now" icon="flag" tone="move" /> : d.state === 'missed' ? <CardChip label="Closed" icon="clock" /> : <CardChip label="Not open yet" icon="calendar" />}
          <Text style={[clubStyles.body, { color: INK.body }]}>{d.purpose}</Text>
          {d.state !== 'open' ? (
            <View style={styles.status}>
              <Icon name={d.state === 'done' ? 'edit' : d.state === 'missed' ? 'clock' : 'calendar'} size={16} color={INK.muted} />
              <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 20, color: INK.body }]}>
                {d.state === 'done'
                  ? editable
                    ? day === 40
                      ? 'You can change it for 7 days after the program ends.'
                      : 'You can change it until the next checkpoint opens.'
                    : 'Your answers are saved and can no longer be changed.'
                  : d.state === 'missed'
                    ? 'This checkpoint has closed. The next one still counts.'
                    : 'Not open yet. It opens on its day in your own time zone.'}
              </Text>
            </View>
          ) : d.reviewer ? (
            <Text style={[clubStyles.small, { color: INK.muted }]}>{d.reviewer.displayName} sees your answers and leaves a note.</Text>
          ) : null}
        </GlassCard>
      </Enter>

      {d.summary && day !== 40 ? (
        <Enter index={1}>
          <SummaryCard summary={d.summary} />
        </Enter>
      ) : null}

      {day === 40 && d.comparison ? (
        <Enter index={2} style={{ gap: 6 }}>
          <SectionLabel title="Day 0 and Day 40" style={{ marginHorizontal: 2 }} />
          <Comparison rows={d.comparison} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Finisher badge saved. It’s in My Wins"
            accessibilityHint="Opens My Wins"
            onPress={() => router.push('/challenges/wins')}
            style={({ pressed }) => [clubStyles.row, clubStyles.rule, { opacity: pressed ? 0.7 : 1 }]}
          >
            <IconWell icon="trophy" tone="reward" size={46} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={clubStyles.title}>Finisher badge saved</Text>
              <Text style={[clubStyles.body, { fontSize: 14, lineHeight: 19 }]}>It’s in My Wins. Sharing is up to you.</Text>
            </View>
            <Icon name="chevronRight" size={16} color={INK.subtle} />
          </Pressable>
        </Enter>
      ) : null}

      {d.expertNote || (d.answers && d.reviewer) ? (
        <Enter index={3}>
          {d.expertNote ? <NoteCard note={d.expertNote} /> : <Text style={[clubStyles.note, { fontSize: 14, lineHeight: 20 }]}>Waiting for {d.reviewer?.displayName}’s note.</Text>}
        </Enter>
      ) : null}

      {!editable ? (
        d.answers ? (
          <Enter index={4} style={{ gap: 6 }}>
            <SectionLabel title="Your answers" style={{ marginHorizontal: 2 }} />
            <AnswersList answers={d.answers} />
          </Enter>
        ) : null
      ) : (
        <Enter index={4} style={{ gap: 24 }}>
          <SectionLabel title={d.answers ? 'Your answers' : 'Your check-in'} style={{ marginHorizontal: 2 }} />
          {measures ? (
            <>
              <View style={{ gap: 10 }}>
                <Text style={clubStyles.field}>Active minutes a day</Text>
                <Stepper label="Active minutes a day" value={f.activeMinutes} onChange={(v) => set({ activeMinutes: v })} step={5} max={600} unit="min" />
                {d.suggested?.activeMinutes != null ? <Text style={clubStyles.small}>Your records show about {d.suggested.activeMinutes} min a day.</Text> : null}
              </View>
              <Optional label="Steps a day" hint={d.suggested?.steps != null ? `Your records show about ${d.suggested.steps.toLocaleString('en-GB')}` : 'Optional, if you track steps'} value={f.steps} onChange={(v) => set({ steps: v })} start={d.suggested?.steps ?? 5000} step={500} unit="steps" min={0} max={100_000} />
            </>
          ) : null}

          {day !== 20 ? (
            <View style={{ gap: 10 }}>
              <Text style={clubStyles.field}>{day === 10 ? 'How is it going?' : 'How do you feel day to day?'}</Text>
              <NeuSegment accessibilityLabel={day === 10 ? 'How is it going?' : 'How do you feel day to day?'} options={ENERGY} value={String(f.energy)} onChange={(v) => set({ energy: Number(v) })} height={46} />
            </View>
          ) : null}

          {day === 20 ? (
            <View style={{ gap: 10 }}>
              <Text style={clubStyles.field}>Your plan for days 21–40</Text>
              {d.suggestion ? (
                <SoftWell radius={18} style={[styles.notice, { alignItems: 'flex-start' }]}>
                  <Icon name="sparkle" size={16} color={TONE.calm.ink} />
                  <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 20, color: INK.body }]}>
                    Suggested: {PLAN_TEXT[d.suggestion.plan].label.toLowerCase()}. {d.suggestion.reason}
                  </Text>
                </SoftWell>
              ) : null}
              {PLAN_ADJUSTMENTS.map((p) => {
                const on = f.plan === p;
                return (
                  <Pressable key={p} accessibilityRole="radio" accessibilityLabel={`${PLAN_TEXT[p].label}. ${PLAN_TEXT[p].line}`} accessibilityState={{ checked: on }} onPress={() => set({ plan: p })}>
                    {on ? (
                      <SoftRaised radius={18} style={styles.plan}>
                        <View style={[styles.dot, { backgroundColor: ACCENT.ink }]} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontFamily: font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.hi }}>{PLAN_TEXT[p].label}</Text>
                          <Text style={clubStyles.small}>{PLAN_TEXT[p].line}</Text>
                        </View>
                      </SoftRaised>
                    ) : (
                      <SoftWell radius={18} style={styles.plan}>
                        <View style={[styles.dot, { backgroundColor: 'transparent' }]} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.muted }}>{PLAN_TEXT[p].label}</Text>
                          <Text style={clubStyles.small}>{PLAN_TEXT[p].line}</Text>
                        </View>
                      </SoftWell>
                    )}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {measures ? (
            <>
              <Optional label="Sleep" hint={d.suggested?.sleepHours != null ? `Your records show about ${d.suggested.sleepHours} h` : 'Optional'} value={f.sleepHours} onChange={(v) => set({ sleepHours: v })} start={d.suggested?.sleepHours ?? 7} step={0.5} decimals={1} unit="h" min={0} max={16} />
              <View style={{ gap: 10 }}>
                <Optional label="Weight · private" hint="Optional. Only you see it." value={f.weightKg} onChange={(v) => set({ weightKg: v })} start={70} step={0.5} decimals={1} unit="kg" min={25} max={350} />
                {f.weightKg != null && d.reviewer ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.body }]}>Share my weight with {d.reviewer.displayName}</Text>
                    <Switch value={f.shareWeight} onValueChange={(v) => set({ shareWeight: v })} trackColor={{ true: ACCENT.ink, false: 'rgba(255,255,255,0.12)' }} thumbColor="#F4F8FC" accessibilityLabel="Share my weight with my expert" />
                  </View>
                ) : null}
              </View>
            </>
          ) : null}

          <Field
            label={day === 0 ? 'What do you want from these 40 days?' : day === 40 ? 'What changed for you?' : 'Anything to add?'}
            value={f.note}
            onChange={(v) => set({ note: v })}
            placeholder="Optional"
            multiline
            max={280}
          />
        </Enter>
      )}

      {d.state === 'upcoming' ? (
        <Enter index={5}>
          <Text style={[clubStyles.note, { fontSize: 14, lineHeight: 20 }]}>{CHECKPOINT_LOOK[day].body}</Text>
        </Enter>
      ) : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  status: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingTop: 14, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE },
  plan: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12, paddingHorizontal: 16 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
