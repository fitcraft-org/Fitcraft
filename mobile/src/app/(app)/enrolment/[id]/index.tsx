import type { CheckpointState, EnrolmentToday, ProgramTask } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, IconWell, PageSkeleton, Ring, type MarkTone } from '@/components/challenges/Parts';
import { Group, clubStyles } from '@/components/clubs/Parts';
import { CHECKPOINT_LOOK, PLAN_TEXT, dayMonth, plural } from '@/components/clubs/look';
import { CardHeader, ProgressTrack } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { ACCENT, GlassCard, TONE } from '@/components/frost/Matte';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Icon } from '@/components/Icon';
import { Enter, ErrorState, Text } from '@/components/ui';
import { useCheckInTask, useJumpAhead, useLeaveProgram, useProgramToday } from '@/features/clubs/queries';
import { errorMessage } from '@/lib/api';

function checkpointLine(c: CheckpointState, e: EnrolmentToday) {
  if (c.state === 'done') return `Done${c.hasNote ? ' · note from your expert' : ''}`;
  if (c.state === 'open') return c.day === 40 ? 'Open now' : `Open now · until day ${c.closesOnDay}`;
  if (c.state === 'missed') return 'Missed · the next one still counts';
  const inDays = c.opensOnDay - Math.max(e.dayIndex, 0);
  return e.startsInDays && e.startsInDays > 0 ? `Opens ${dayMonth(c.opensOn)}` : `Opens in ${plural(inDays, 'day')} · ${dayMonth(c.opensOn)}`;
}

/** One task with a one-tap check-in. */
function TaskRow({ task, first, enrolmentId, late, locked }: { task: ProgramTask; first: boolean; enrolmentId: string; late?: boolean; locked?: boolean }) {
  const router = useRouter();
  const check = useCheckInTask(enrolmentId);
  const busy = check.isPending && check.variables === task.id;
  return (
    <View style={[clubStyles.row, { alignItems: 'flex-start' }, first ? null : clubStyles.rule]}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[clubStyles.title, { color: task.done ? INK.muted : INK.hi }]}>{task.title}</Text>
        <Text numberOfLines={2} style={[clubStyles.body, { fontSize: 14, lineHeight: 20 }]}>
          {late ? `Day ${task.dayIndex} · ` : ''}
          {task.targetMinutes ? `${task.targetMinutes} min · ` : ''}
          {task.body}
        </Text>
        {task.suggestedSessionId && !task.done ? (
          <Pressable accessibilityRole="link" accessibilityLabel={`Start the guided session for ${task.title}`} onPress={() => router.push(`/session/${task.suggestedSessionId}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' }}>
            <Icon name="play" size={14} color={ACCENT.ink} />
            <Text style={{ fontFamily: font.family.semibold, fontSize: 14, lineHeight: 19, color: ACCENT.ink }}>Start the guided session</Text>
          </Pressable>
        ) : null}
      </View>
      {task.done ? (
        <View style={{ alignItems: 'center', gap: 2, minWidth: 44, paddingTop: 2 }} accessible accessibilityLabel={task.doneLate ? 'Done late' : 'Done'}>
          <Icon name="check" size={20} color={TONE.reward.ink} />
          <Text style={clubStyles.meta}>{task.doneLate ? 'Late' : 'Done'}</Text>
        </View>
      ) : locked ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={busy ? `Checking in: ${task.title}` : `Check in: ${task.title}`}
          accessibilityState={{ disabled: check.isPending, busy }}
          disabled={check.isPending}
          onPress={() => check.mutate(task.id, { onError: (e) => Alert.alert('Couldn’t check in', errorMessage(e)) })}
          style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.94 : 1 }] })}
        >
          <SoftRaised radius={22} style={styles.check}>
            {busy ? <ActivityIndicator size="small" color={INK.muted} /> : <Icon name="check" size={18} color={INK.body} />}
          </SoftRaised>
        </Pressable>
      )}
    </View>
  );
}

/**
 * My program: where "Continue my program" lands. The day and check-ins at the
 * top, the four checkpoints as one list (the open one first in importance),
 * then today's tasks with one-tap check-ins.
 */
export default function ProgramToday() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useProgramToday(id);
  const jump = useJumpAhead(id);
  const leave = useLeaveProgram(id);
  const e = q.data;

  if (!e) {
    return (
      <FrostPage scene="clubs" title="My program" titleIcon="target" fallback="/clubs">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't open your program" /> : <PageSkeleton hero={170} rows={4} />}
      </FrostPage>
    );
  }

  const before = e.startsInDays != null && e.startsInDays > 0;
  const openCp = e.checkpoints.find((c) => c.state === 'open');
  const missed = e.missedTasks.filter((t) => !t.done);
  const left = e.tasks.filter((t) => !t.done).length;
  const toneOf = (c: CheckpointState): MarkTone => (c.state === 'done' ? 'reward' : c.state === 'open' ? 'move' : 'neutral');
  const nextJump = [1, 10, 20, 40].find((d) => d > e.dayIndex);

  return (
    <FrostPage
      scene="clubs"
      title="My program"
      titleIcon="target"
      fallback="/clubs"
      contentStyle={{ gap: 32 }}
      onRefresh={() => q.refetch()}
      right={
        <LiquidButton
          size={44}
          icon="more"
          accessibilityLabel="Program options"
          onPress={() =>
            Alert.alert(e.club.name, undefined, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open the club', onPress: () => router.push({ pathname: '/clubs/[slug]', params: { slug: e.club.slug } }) },
              {
                text: 'Leave the program',
                style: 'destructive',
                onPress: () => leave.mutate(undefined, { onSuccess: () => router.back(), onError: (err) => Alert.alert('Couldn’t leave', errorMessage(err)) }),
              },
            ])
          }
        />
      }
    >
      <Enter>
        <GlassCard radius={32} tone="move" level="hero" style={{ padding: 22, gap: 18 }}>
          <CardHeader icon="target" tone="move" title={e.club.name} meta={e.premium ? 'Reviewed by your expert' : 'Your program'} metaIcon={e.premium ? 'award' : undefined} />
          <View style={styles.focus}>
            <Ring share={before ? 0 : e.dayIndex / Math.max(1, e.durationDays)} tone="move" size={116} stroke={8}>
              <Text style={styles.ringValue}>{before ? e.startsInDays : e.dayIndex}</Text>
              <Text style={styles.ringOf}>{before ? 'days to go' : `of ${e.durationDays}`}</Text>
            </Ring>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.2, color: INK.hi }}>
                {before ? `${e.cohort?.label ?? 'Cohort'} starts ${dayMonth(e.cohort?.startsOn ?? e.startLocalDate)}` : `Day ${e.dayIndex} of ${e.durationDays}`}
              </Text>
              <Text style={[clubStyles.body, { fontSize: 15, lineHeight: 21, color: INK.body }]}>{before ? 'Set your baseline now; tasks begin on Day 1.' : !e.tasks.length ? 'No tasks today. Rest counts too.' : left ? `${plural(left, 'check-in')} left today` : 'Today’s check-ins are done'}</Text>
              {e.plan !== 'keep' ? <Text style={[clubStyles.small, { color: INK.muted }]}>Plan: {PLAN_TEXT[e.plan].label.toLowerCase()} since Day 20</Text> : null}
            </View>
          </View>
          {!before && e.totalTaskCountToDate > 0 ? (
            <ProgressTrack value={e.completedTaskCount / e.totalTaskCountToDate} tone="reward" label="Check-ins so far" valueText={`${e.completedTaskCount} of ${e.totalTaskCountToDate}`} />
          ) : null}
        </GlassCard>
      </Enter>

      <Enter index={1}>
        <Group title="Checkpoints" right={openCp ? `Day ${openCp.day} open` : undefined}>
          {e.checkpoints.map((c, i) => (
            <Pressable
              key={c.day}
              accessibilityRole="button"
              accessibilityLabel={`Day ${c.day}. ${c.title}. ${checkpointLine(c, e)}`}
              onPress={() => router.push({ pathname: '/enrolment/[id]/checkpoint/[day]', params: { id: e.enrolmentId, day: String(c.day) } })}
              style={({ pressed }) => [clubStyles.row, i ? clubStyles.rule : null, { opacity: pressed ? 0.7 : c.state === 'missed' ? 0.6 : 1 }]}
            >
              <IconWell icon={c.state === 'done' ? 'check' : CHECKPOINT_LOOK[c.day].icon} tone={toneOf(c)} size={46} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={clubStyles.title}>
                  Day {c.day} · {c.title}
                </Text>
                <Text numberOfLines={1} style={[clubStyles.body, { fontSize: 14, lineHeight: 19 }, c.state === 'open' ? { color: INK.body } : null]}>
                  {checkpointLine(c, e)}
                </Text>
              </View>
              {c.state === 'open' ? (
                <Text style={{ fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: ACCENT.ink }}>{c.submittedAt ? 'Edit' : 'Start'}</Text>
              ) : null}
              <Icon name="chevronRight" size={16} color={INK.subtle} />
            </Pressable>
          ))}
        </Group>
      </Enter>

      {before ? (
        <Enter index={2} style={styles.plain}>
          <Icon name="calendar" size={18} color={INK.muted} />
          <Text style={[clubStyles.body, { flex: 1, fontSize: 14, lineHeight: 20, color: INK.body }]}>Daily tasks begin on {dayMonth(e.cohort?.startsOn ?? e.startLocalDate)}, Day 1 in your own time zone.</Text>
        </Enter>
      ) : (
        <Enter index={2}>
          <Group title={`Today · day ${e.dayIndex}`} right={e.tasks.length ? `${e.tasks.filter((t) => t.done).length}/${e.tasks.length}` : undefined}>
            {e.tasks.length ? (
              e.tasks.map((t, i) => <TaskRow key={t.id} task={t} first={i === 0} enrolmentId={e.enrolmentId} />)
            ) : (
              <View style={[clubStyles.row, { minHeight: 56 }]}>
                <Text style={[clubStyles.body, { fontSize: 14, lineHeight: 20 }]}>No tasks today. Rest counts too.</Text>
              </View>
            )}
          </Group>
        </Enter>
      )}

      {missed.length ? (
        <Enter index={3}>
          <Group title="Catch up" right={String(missed.length)}>
            {missed.map((t, i) => (
              <TaskRow key={t.id} task={t} first={i === 0} enrolmentId={e.enrolmentId} late />
            ))}
          </Group>
        </Enter>
      ) : null}

      {e.canJumpAhead && nextJump ? (
        <Enter index={4}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={jump.isPending ? 'Moving your program forward' : `Demo: jump to day ${nextJump}`}
            accessibilityHint="Sample club only: moves your program forward so you can try the next checkpoint"
            accessibilityState={{ disabled: jump.isPending }}
            disabled={jump.isPending}
            onPress={() => jump.mutate(undefined, { onError: (err) => Alert.alert('Couldn’t jump ahead', errorMessage(err)) })}
          >
            <SoftWell radius={18} style={styles.notice}>
              <Icon name="skip" size={18} color={INK.muted} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: INK.hi }}>{jump.isPending ? 'Moving…' : `Demo · jump to day ${nextJump}`}</Text>
                <Text style={clubStyles.small}>Sample club only: moves your program forward so you can try the next checkpoint.</Text>
              </View>
            </SoftWell>
          </Pressable>
        </Enter>
      ) : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  focus: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  ringValue: { fontFamily: font.family.dot, fontSize: 34, lineHeight: 38, letterSpacing: -0.8, color: INK.hi, fontVariant: ['tabular-nums'] },
  ringOf: { fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: '#A9B6C6' },
  check: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  plain: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 2 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, padding: 16 },
});
