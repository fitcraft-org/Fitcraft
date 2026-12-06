import type { CheckpointDetail } from '@fitcraft/shared';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { INK, PageSkeleton } from '@/components/challenges/Parts';
import { AnswersList, Comparison, NoteCard } from '@/components/clubs/Checkpoint';
import { Field } from '@/components/clubs/Field';
import { clubStyles } from '@/components/clubs/Parts';
import { PLAN_TEXT } from '@/components/clubs/look';
import { CARD_HAIRLINE, CardChip, CardHeader, StatBlock } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, ErrorState, Text } from '@/components/ui';
import { useExpertMember, useExpertNote } from '@/features/clubs/queries';
import { errorMessage } from '@/lib/api';

/** One submitted checkpoint: the member's answers, what the records show, and your note. */
function CheckpointReview({ c, enrolmentId, onSaved }: { c: CheckpointDetail; enrolmentId: string; onSaved: () => void }) {
  const save = useExpertNote(enrolmentId);
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft != null || !c.expertNote;
  const text = draft ?? '';
  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 10, marginHorizontal: 2 }}>
        <SectionLabel title={`Day ${c.day} · ${c.title}`} />
        {c.expertNote ? <CardChip label="Note written" icon="check" tone="reward" /> : <CardChip label="Note due" icon="edit" tone="move" />}
      </View>
      {c.summary ? <Text style={[clubStyles.body, { color: INK.body, marginHorizontal: 2 }]}>{c.summary.headline}</Text> : null}
      {c.answers ? <AnswersList answers={c.answers} /> : null}
      {c.comparison ? <Comparison rows={c.comparison} /> : null}
      {c.expertNote && !editing ? (
        <View style={{ gap: 14, paddingTop: 6 }}>
          <NoteCard plain note={c.expertNote} label="Your note to the member" />
          <NeuButton label="Edit note" icon="edit" height={48} onPress={() => setDraft(c.expertNote!.body)} />
        </View>
      ) : (
        <View style={{ gap: 14, paddingTop: 6 }}>
          <Field label="Your note" value={text} onChange={setDraft} placeholder="What went well, and one thing to try next" multiline max={1000} />
          <NeuButton
            label={save.isPending ? 'Saving…' : 'Save note'}
            icon="check"
            height={52}
            disabled={text.trim().length < 10 || save.isPending}
            onPress={() =>
              save.mutate(
                { day: c.day, body: text.trim() },
                {
                  onSuccess: () => {
                    setDraft(null);
                    onSaved();
                  },
                  onError: (e) => Alert.alert('Couldn’t save the note', errorMessage(e)),
                },
              )
            }
          />
        </View>
      )}
    </View>
  );
}

/** One enrolled member, as their expert sees them. Weight shows only when the member chose to share it. */
export default function ExpertMember() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useExpertMember(id);
  const m = q.data;

  if (!m) {
    return (
      <FrostPage scene="clubs" title="Member" titleIcon="user" fallback="/clubs/expert">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't open this member" /> : <PageSkeleton hero={170} />}
      </FrostPage>
    );
  }

  const submitted = m.checkpoints.filter((c) => c.answers);
  const waiting = m.checkpoints.filter((c) => !c.answers);

  return (
    <FrostPage scene="clubs" title="Member" titleIcon="user" fallback="/clubs/expert" keyboard contentStyle={{ gap: 32 }} onRefresh={() => q.refetch()}>
      <Enter>
        <GlassCard radius={32} tone="social" level="hero" style={{ padding: 22, gap: 18 }}>
          <CardHeader size="lg" header leading={<Avatar name={m.user.displayName} url={m.user.avatarUrl} size={52} />} title={m.user.displayName} titleLines={2} meta={m.club.name} metaIcon="users" metaTone="social" />
          <View style={{ flexDirection: 'row', gap: 12, paddingTop: 16, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
            <StatBlock style={{ flex: 1 }} size={30} value={String(m.dayIndex)} unit={`of ${m.durationDays}`} label="Program day" icon="calendar" tone="move" />
            <StatBlock style={{ flex: 1 }} size={30} value={String(m.checkinDays)} unit={m.checkinDays === 1 ? 'day' : 'days'} label="Checked in" icon="check" tone="reward" />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="swap" size={15} color={INK.muted} />
            <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.body }]}>Plan: {PLAN_TEXT[m.plan].label.toLowerCase()}</Text>
          </View>
        </GlassCard>
      </Enter>

      {submitted.length ? (
        submitted.map((c, i) => (
          <Enter key={c.day} index={Math.min(i + 1, 4)}>
            <CheckpointReview c={c} enrolmentId={m.enrolmentId} onSaved={() => void q.refetch()} />
          </Enter>
        ))
      ) : (
        <Enter index={1}>
          <Text style={[clubStyles.note, { fontSize: 14, lineHeight: 20 }]}>No checkpoints submitted yet. Each one appears here once the member saves it.</Text>
        </Enter>
      )}

      {waiting.length ? (
        <Enter index={4} style={{ gap: 6 }}>
          <SectionLabel title="Still to come" style={{ marginHorizontal: 2 }} />
          <View>
            {waiting.map((c, i) => (
              <View key={c.day} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }, i ? clubStyles.rule : null]}>
                <Icon name={c.state === 'missed' ? 'clock' : 'calendar'} size={16} color={INK.muted} />
                <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.body }]}>
                  Day {c.day} · {c.title}
                </Text>
                <Text style={clubStyles.meta}>{c.state === 'missed' ? 'Missed' : c.state === 'open' ? 'Open now' : 'Not open yet'}</Text>
              </View>
            ))}
          </View>
        </Enter>
      ) : null}
      <Enter index={5}>
        <Text style={clubStyles.note}>Only you and the member see these answers. Weight appears only if they chose to share it.</Text>
      </Enter>
    </FrostPage>
  );
}
