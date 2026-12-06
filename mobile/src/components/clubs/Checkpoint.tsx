import type { CheckpointAnswers, CheckpointSummary, ComparisonRow, ExpertNote } from '@fitcraft/shared';
import { StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/challenges/Parts';
import { CARD_HAIRLINE, CardHeader, ProgressTrack } from '@/components/frost/CardParts';
import { GlassCard, TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Avatar, Text } from '@/components/ui';

import { ENERGY_TEXT, PLAN_TEXT } from './look';
import { Tag, clubStyles } from './Parts';

/**
 * Checkpoint pieces shared by the member's checkpoint screen and the expert
 * review: what the records show, Day 0 next to Day 40, the expert's note, and
 * the member's own answers.
 */

const n = (v: number) => v.toLocaleString('en-GB');

/** "Checked in 8 of 10 days" with the numbers behind it. */
export function SummaryCard({ summary }: { summary: CheckpointSummary }) {
  const rows: { icon: IconName; tone?: Tone; label: string; value: string }[] = [
    { icon: 'check', tone: 'reward', label: 'Tasks done', value: `${summary.tasksDone} of ${summary.tasksAvailable}` },
    ...(summary.activeMinutesPerDay != null ? [{ icon: 'timer' as const, tone: 'move' as const, label: 'Active minutes a day', value: `${n(summary.activeMinutesPerDay)} min` }] : []),
    ...(summary.stepsPerDay != null ? [{ icon: 'walk' as const, tone: 'move' as const, label: 'Steps a day', value: n(summary.stepsPerDay) }] : []),
  ];
  return (
    <GlassCard radius={26} blur={false} style={{ padding: 20, gap: 16 }}>
      <CardHeader icon="trend" tone="move" title={summary.headline} meta="So far, from your records" />
      <ProgressTrack value={summary.daysCheckedIn / Math.max(1, summary.daysSoFar)} tone="move" label="Days checked in" valueText={`${summary.daysCheckedIn} of ${summary.daysSoFar}`} />
      <View>
        {rows.map((r) => (
          <View key={r.label} style={[styles.kv, { borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }]} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
            <Icon name={r.icon} size={16} color={r.tone ? TONE[r.tone].ink : INK.muted} />
            <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.muted }]}>{r.label}</Text>
            <Text style={styles.value}>{r.value}</Text>
          </View>
        ))}
      </View>
    </GlassCard>
  );
}

function fmt(row: ComparisonRow, v: number | null) {
  if (v == null) return '—';
  if (row.key === 'energy') return ENERGY_TEXT[Math.round(v)] ?? String(v);
  return `${n(v)}${row.unit && row.key !== 'steps' ? ` ${row.unit.replace('/day', '')}` : ''}`;
}

/** Day 0 next to Day 40, as an open table. Only the member ever sees weight here. */
export function Comparison({ rows }: { rows: ComparisonRow[] }) {
  return (
    <View>
      <View style={[styles.cmpRow, { minHeight: 40 }]}>
        <Text style={[clubStyles.label, { flex: 1 }]}>Measure</Text>
        <Text style={[clubStyles.label, styles.cmpCell]}>Day 0</Text>
        <Text style={[clubStyles.label, styles.cmpCell]}>Day 40</Text>
      </View>
      {rows.map((r) => {
        const up = r.day0 != null && r.day40 != null ? Math.sign(r.day40 - r.day0) : 0;
        // More movement and a better day-to-day feeling read as gains (sage). Sleep and weight stay neutral: neither direction is "better" for everyone.
        const gain = up > 0 && (r.key === 'activeMinutes' || r.key === 'steps' || r.key === 'energy');
        return (
          <View key={r.key} style={[styles.cmpRow, clubStyles.rule]} accessible accessibilityLabel={`${r.label}: Day 0 ${fmt(r, r.day0)}, Day 40 ${fmt(r, r.day40)}`}>
            <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.body }]}>{r.label}</Text>
            <Text style={[styles.value, styles.cmpCell, { color: INK.muted }]}>{fmt(r, r.day0)}</Text>
            <View style={[styles.cmpCell, { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }]}>
              {up ? (
                <View style={up < 0 ? { transform: [{ rotate: '90deg' }] } : undefined}>
                  <Icon name="arrowUpRight" size={13} color={gain ? TONE.reward.ink : INK.subtle} />
                </View>
              ) : null}
              <Text style={styles.value}>{fmt(r, r.day40)}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** The expert's note on a checkpoint. `plain` drops the card, for use inside another card. */
export function NoteCard({ note, label = 'Note from your expert', plain }: { note: ExpertNote; label?: string; plain?: boolean }) {
  const body = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar name={note.author.displayName} url={note.author.avatarUrl} size={38} />
        <View style={{ flex: 1, gap: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: INK.hi }}>{note.author.displayName}</Text>
            {note.sample ? <Tag label="Sample note" /> : null}
          </View>
          <Text style={clubStyles.small}>{label}</Text>
        </View>
        <Icon name="award" size={18} color={TONE.social.ink} />
      </View>
      <Text style={[clubStyles.body, { color: INK.body }]}>{note.body}</Text>
    </>
  );
  if (plain) return <View style={{ gap: 12 }}>{body}</View>;
  return (
    <GlassCard radius={26} blur={false} style={{ padding: 20, gap: 12 }}>
      {body}
    </GlassCard>
  );
}

/** What the member saved, read-only. The server leaves weight out for the expert unless the member shared it. */
export function AnswersList({ answers }: { answers: CheckpointAnswers }) {
  const rows: [string, string][] = [];
  if (answers.day === 0 || answers.day === 40) {
    if (answers.activeMinutes != null) rows.push(['Active minutes a day', `${answers.activeMinutes} min`]);
    if (answers.steps != null) rows.push(['Steps a day', n(answers.steps)]);
    rows.push(['Feeling day to day', ENERGY_TEXT[answers.energy] ?? String(answers.energy)]);
    if (answers.sleepHours != null) rows.push(['Sleep', `${answers.sleepHours} h`]);
    if (answers.weightKg != null) rows.push(['Weight', `${answers.weightKg} kg`]);
  } else if (answers.day === 10) {
    rows.push(['How it’s going', ENERGY_TEXT[answers.energy] ?? String(answers.energy)]);
  } else {
    rows.push(['Plan', PLAN_TEXT[answers.plan].label]);
  }
  return (
    <View>
      {rows.map(([k, v], i) => (
        <View key={k} style={[styles.kv, i ? clubStyles.rule : null]}>
          <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.muted }]}>{k}</Text>
          <Text style={styles.value}>{v}</Text>
        </View>
      ))}
      {answers.note ? <Text style={[clubStyles.body, { color: INK.body, paddingTop: 12 }]}>“{answers.note}”</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  kv: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 10 },
  value: { fontFamily: font.family.medium, fontSize: 15, lineHeight: 20, color: INK.hi, fontVariant: ['tabular-nums'] },
  cmpRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52 },
  cmpCell: { width: 84, textAlign: 'right' },
});
