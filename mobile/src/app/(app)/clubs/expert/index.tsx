import type { ExpertMemberRow, SessionAccess } from '@fitcraft/shared';
import { SESSION_ACCESS_LINE } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { INK, IconWell, PageSkeleton } from '@/components/challenges/Parts';
import { Choice, Field } from '@/components/clubs/Field';
import { Group, SessionRow, clubStyles } from '@/components/clubs/Parts';
import { plural } from '@/components/clubs/look';
import { CardChip, CardHeader, StatBlock } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { Avatar, EmptyState, Enter, ErrorState, Text } from '@/components/ui';
import { useCreateSession, useExpertHome, useExpertMembers } from '@/features/clubs/queries';
import { useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useNow } from '@/lib/useNow';

/** Checkpoint marks: done in the reward colour, open in soft white, the rest faint. The row's words say the same. */
const DOT: Record<string, string> = { done: TONE.reward.ink, open: 'rgba(238,243,249,0.55)', upcoming: 'rgba(255,255,255,0.14)', missed: 'rgba(255,255,255,0.06)' };

function MemberRow({ m, first }: { m: ExpertMemberRow; first: boolean }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${m.user.displayName}. Day ${m.dayIndex} of ${m.durationDays}. ${m.noteDue != null ? `Day ${m.noteDue} note due` : 'No note due'}`}
      onPress={() => router.push({ pathname: '/clubs/expert/member/[id]', params: { id: m.enrolmentId } })}
      style={({ pressed }) => [clubStyles.row, first ? null : clubStyles.rule, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Avatar name={m.user.displayName} url={m.user.avatarUrl} size={44} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={1} style={clubStyles.title}>
          {m.user.displayName}
        </Text>
        <Text numberOfLines={1} style={[clubStyles.body, { fontSize: 14, lineHeight: 19 }]}>
          Day {m.dayIndex} · {plural(m.checkinDays, 'check-in')}
        </Text>
        <View style={{ flexDirection: 'row', gap: 5, marginTop: 4 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {m.checkpoints.map((c) => (
            <View key={c.day} style={[styles.dot, { backgroundColor: DOT[c.state] }]} />
          ))}
        </View>
      </View>
      {m.noteDue != null ? <CardChip label={`Day ${m.noteDue} note`} icon="edit" tone="move" /> : <Icon name="check" size={16} color={TONE.reward.ink} />}
      <Icon name="chevronRight" size={16} color={INK.subtle} />
    </Pressable>
  );
}

const DAYS = [0, 1, 2, 3, 4, 5, 6];
const TIMES = ['06:30', '07:00', '12:30', '18:00', '19:30'];

/** Schedule a live session with your own meeting link. */
function ScheduleSheet({ slug, visible, onClose }: { slug: string; visible: boolean; onClose: () => void }) {
  const create = useCreateSession(slug);
  const now = useNow(60_000);
  const [topic, setTopic] = useState('');
  const [link, setLink] = useState('');
  const [day, setDay] = useState(1);
  const [time, setTime] = useState('07:00');
  const [soon, setSoon] = useState(false);
  const [duration, setDuration] = useState(45);
  const [access, setAccess] = useState<SessionAccess>('members');
  const startsAt = () => {
    if (soon) return new Date(now + 5 * 60_000);
    const d = new Date(now);
    d.setDate(d.getDate() + day);
    const [h, m] = time.split(':').map(Number);
    d.setHours(h!, m!, 0, 0);
    return d;
  };
  const ready = topic.trim().length >= 4 && /^https:\/\/\S+\.\S+/.test(link.trim());
  return (
    <FrostSheet
      visible={visible}
      onClose={onClose}
      title="Schedule a session"
      footer={
        <NeuButton
          label={create.isPending ? 'Scheduling…' : 'Schedule'}
          icon="calendar"
          wellIcon
          height={56}
          disabled={!ready || create.isPending}
          onPress={() =>
            create.mutate(
              { topic: topic.trim(), startsAt: startsAt().toISOString(), durationMin: duration, access, meetingUrl: link.trim() },
              {
                onSuccess: () => {
                  onClose();
                  setTopic('');
                },
                onError: (e) => Alert.alert('Couldn’t schedule', errorMessage(e)),
              },
            )
          }
        />
      }
    >
      <View style={{ gap: 20, paddingBottom: 6 }}>
        <Field label="Topic" value={topic} onChange={setTopic} placeholder="Mobility for desk days" max={80} />
        <Choice
          label="Day"
          options={[{ key: -1, label: 'In 5 min' }, ...DAYS.map((d) => ({ key: d, label: d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : new Date(now + d * 86_400_000).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }) }))]}
          value={soon ? -1 : day}
          onChange={(v) => {
            setSoon(v === -1);
            if (v !== -1) setDay(v);
          }}
        />
        {!soon ? <Choice label="Time (your time)" options={TIMES.map((t) => ({ key: t, label: t }))} value={time} onChange={setTime} /> : null}
        <Choice label="Length" options={[30, 45, 60].map((n) => ({ key: n, label: `${n} min` }))} value={duration} onChange={setDuration} />
        <Choice label="Who can join" options={(['everyone', 'members', 'premium'] as const).map((a) => ({ key: a, label: SESSION_ACCESS_LINE[a] }))} value={access} onChange={setAccess} />
        <Field label="Meeting link" value={link} onChange={setLink} placeholder="https://meet.jit.si/your-room" max={300} hint="Your own Google Meet, Zoom or Jitsi link. Members see it only when the session opens." />
      </View>
    </FrostSheet>
  );
}

/**
 * Expert review (simple): the clubs you lead, the members enrolled with you,
 * where each one is, and which checkpoints wait for your note.
 */
export default function ExpertReview() {
  const router = useRouter();
  const { timeZone } = useToday();
  const now = useNow(60_000);
  const home = useExpertHome();
  const [picked, setPicked] = useState<string | null>(null);
  const [schedule, setSchedule] = useState(false);
  const clubs = home.data?.clubs ?? [];
  const current = clubs.find((c) => c.club.slug === picked) ?? clubs[0] ?? null;
  const members = useExpertMembers(current?.club.slug ?? null);

  return (
    <FrostPage scene="clubs" title="Expert review" titleIcon="award" fallback="/clubs" contentStyle={{ gap: 32 }} onRefresh={() => Promise.all([home.refetch(), members.refetch()])}>
      {home.isLoading ? (
        <PageSkeleton hero={96} rows={4} />
      ) : home.isError ? (
        <ErrorState error={home.error} onRetry={() => void home.refetch()} title="Couldn't load your clubs" />
      ) : !current ? (
        <EmptyState icon="award" title="No clubs to review" body="Clubs you lead as an expert appear here." action={{ label: 'Back to Clubs', onPress: () => router.replace('/clubs') }} />
      ) : (
        <>
          {clubs.length > 1 ? (
            <Enter>
              <Choice label="Club" options={clubs.map((c) => ({ key: c.club.slug, label: c.club.name }))} value={current.club.slug} onChange={setPicked} />
            </Enter>
          ) : null}

          <Enter index={1}>
            <GlassCard radius={32} tone="social" level="hero" style={{ padding: 22, gap: 18 }}>
              <CardHeader icon="award" tone="social" header title={current.club.name} meta={`${home.data?.demo ? 'Demo · ' : ''}Members and notes due`} />
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <StatBlock style={{ flex: 1 }} size={40} value={String(current.enrolled)} label={current.enrolled === 1 ? 'Member enrolled' : 'Members enrolled'} icon="users" tone="social" />
                <StatBlock style={{ flex: 1 }} size={40} value={String(current.notesDue)} label={current.notesDue === 1 ? 'Note due' : 'Notes due'} icon={current.notesDue ? 'edit' : 'check'} tone={current.notesDue ? 'move' : 'reward'} />
              </View>
            </GlassCard>
          </Enter>
          {home.data?.demo ? (
            <Enter index={2} style={styles.notice}>
              <Icon name="info" size={16} color={INK.muted} />
              <Text style={[clubStyles.small, { flex: 1, color: INK.muted }]}>Expert view (demo): sample clubs and sample members only. Real members are never shown here.</Text>
            </Enter>
          ) : null}

          {members.isLoading ? (
            <PageSkeleton hero={0} rows={3} />
          ) : members.isError ? (
            <ErrorState error={members.error} onRetry={() => void members.refetch()} title="Couldn't load the members" />
          ) : members.data?.length ? (
            <Enter index={3}>
              <Group title="Members" right={String(members.data.length)}>
                {members.data.map((m, i) => (
                  <MemberRow key={m.enrolmentId} m={m} first={i === 0} />
                ))}
              </Group>
            </Enter>
          ) : (
            <Enter index={3}>
              <Text style={[clubStyles.note, { fontSize: 14, lineHeight: 20 }]}>No one is enrolled yet. Members appear here as soon as they enrol.</Text>
            </Enter>
          )}

          <Enter index={4}>
            <Group title="Sessions">
              {current.nextSession ? <SessionRow session={current.nextSession} timeZone={timeZone} now={now} first /> : null}
              <Pressable accessibilityRole="button" accessibilityLabel="Schedule a session" onPress={() => setSchedule(true)} style={({ pressed }) => [clubStyles.row, current.nextSession ? clubStyles.rule : null, { opacity: pressed ? 0.7 : 1 }]}>
                <IconWell icon="plus" tone="action" size={46} />
                <Text style={[clubStyles.title, { flex: 1, color: ACCENT.ink }]}>Schedule a session</Text>
                <Icon name="chevronRight" size={16} color={INK.subtle} />
              </Pressable>
            </Group>
          </Enter>
          <ScheduleSheet slug={current.club.slug} visible={schedule} onClose={() => setSchedule(false)} />
        </>
      )}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 6, marginTop: -14 },
  dot: { width: 18, height: 4, borderRadius: 2 },
});
