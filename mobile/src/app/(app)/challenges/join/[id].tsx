import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, IconWell, META, PageSkeleton } from '@/components/challenges/Parts';
import { GOAL_LOOK, WEEKDAYS, addDays, shortDate } from '@/components/challenges/look';
import { FrostPage } from '@/components/frost/FrostPage';
import { VitalFill } from '@/components/frost/Materials';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, ErrorState, Text } from '@/components/ui';
import { useChallengePreview, useJoinChallenge } from '@/features/challenges/queries';
import { useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';

/**
 * What the swords button under a post opens: the challenge the author made,
 * its exact win condition (never their numbers), and "Accept" with your own
 * starting point. It then lives in your Challenges, where you complete it.
 */
export default function JoinChallenge() {
  const router = useRouter();
  const { id, post } = useLocalSearchParams<{ id: string; post?: string }>();
  const { today } = useToday();
  const q = useChallengePreview(id, post);
  const join = useJoinChallenge(id);
  const [start, setStart] = useState('');
  const [tomorrow, setTomorrow] = useState(false);
  const p = q.data;

  if (!p) {
    return (
      <FrostPage scene="challenges" title="Challenge" titleIcon="swords" fallback="/challenges">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't open this challenge" /> : <PageSkeleton hero={250} rows={2} />}
      </FrostPage>
    );
  }

  const c = p.challenge;
  const look = GOAL_LOOK[c.goal];
  const creator = c.creator.displayName.split(' ')[0];
  const needsStart = !!p.startQuestion;
  const startValue = Number(start.replace(',', '.'));
  const startOk = !needsStart || (start.trim() !== '' && Number.isFinite(startValue) && startValue >= 0);

  const accept = () =>
    join.mutate(
      { start: needsStart ? startValue : null, startDate: tomorrow ? addDays(today, 1) : today, sourcePostId: post || undefined },
      {
        onSuccess: (run) => router.replace(`/challenges/my/${run.id}`),
        onError: (e) => Alert.alert("Couldn't join", errorMessage(e)),
      },
    );

  return (
    <FrostPage
      scene="challenges"
      title={`${creator}'s challenge`}
      titleIcon="swords"
      fallback="/challenges"
      keyboard
      footer={
        !p.mine && p.open ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Accept challenge" accessibilityState={{ disabled: !startOk || join.isPending }} disabled={!startOk || join.isPending} onPress={accept}>
            <VitalFill radius={28} style={[styles.cta, !startOk ? { opacity: 0.45 } : null]}>
              <Icon name="swords" size={18} color="#06121F" />
              <Text style={{ fontFamily: font.family.semibold, fontSize: 17, color: '#06121F' }}>{join.isPending ? 'Joining…' : 'Accept challenge'}</Text>
            </VitalFill>
          </Pressable>
        ) : undefined
      }
      contentStyle={{ gap: 32, paddingBottom: 24 }}
      onRefresh={() => q.refetch()}
    >
      <Enter>
        <GlassCard radius={32} tone="move" level="hero" style={{ padding: 22, gap: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar name={c.creator.displayName} url={c.creator.avatarUrl} size={36} />
            <Text style={{ flex: 1, fontFamily: font.family.medium, fontSize: 15, lineHeight: 20, color: INK.body }}>
              {c.creator.displayName} {p.fromPost ? 'challenged you in a post' : 'invited you'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <IconWell icon={look.icon} tone={look.tone} size={52} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, color: INK.hi }}>
                {c.title}
              </Text>
              <Text style={styles.meta}>
                {c.weeks} {c.weeks === 1 ? 'week' : 'weeks'} · {c.participants} {c.participants === 1 ? 'person' : 'people'} in
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 12, paddingTop: 16, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' }}>
            <Icon name="trophy" size={18} color={TONE.reward.ink} />
            <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.hi }}>{c.winCondition}</Text>
          </View>
        </GlassCard>
      </Enter>

      {p.mine ? (
        <Enter index={1} style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 2 }}>
            <Icon name="check" size={18} color={TONE.reward.ink} />
            <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 19, lineHeight: 25, color: INK.hi }}>
              You’re in
            </Text>
          </View>
          <Text style={[styles.body, { marginHorizontal: 2 }]}>Track it and complete it in your Challenges.</Text>
          <NeuButton label="Open my challenge" icon="arrowRight" iconAfter height={54} onPress={() => router.replace(`/challenges/my/${p.mine!.id}`)} />
        </Enter>
      ) : !p.open ? (
        <Enter index={1} style={{ flexDirection: 'row', gap: 12, marginHorizontal: 2 }}>
          <Icon name="lock" size={18} color={INK.muted} />
          <Text style={[styles.body, { flex: 1 }]}>{p.closedReason ?? 'This challenge can’t be joined any more.'}</Text>
        </Enter>
      ) : (
        <>
          {needsStart ? (
            <Enter index={1} style={{ gap: 14 }}>
              <SectionLabel title="Your starting point" style={{ marginHorizontal: 2 }} />
              <Text style={styles.note}>{p.startQuestion} You start from your own point; {creator}’s numbers aren’t shown, and yours stay yours.</Text>
              <SoftWell radius={22} style={styles.numWell}>
                <TextInput
                  value={start}
                  onChangeText={setStart}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={INK.subtle}
                  accessibilityLabel={p.startQuestion ?? 'Starting point'}
                  style={[styles.numInput, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
                />
                <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{c.unit === 'percent' ? '%' : c.unit}</Text>
              </SoftWell>
            </Enter>
          ) : null}

          <Enter index={needsStart ? 2 : 1} style={{ gap: 14 }}>
            <SectionLabel title="When you start" style={{ marginHorizontal: 2 }} />
            <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="When you start">
              {[false, true].map((t) => {
                const on = tomorrow === t;
                const label = t ? 'Tomorrow' : 'Today';
                return (
                  <Pressable key={label} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={() => setTomorrow(t)}>
                    {on ? (
                      <SoftRaised radius={22} style={styles.chip}>
                        <Text style={{ fontFamily: font.family.semibold, fontSize: 14.5, lineHeight: 19, color: INK.hi }}>{label}</Text>
                      </SoftRaised>
                    ) : (
                      <SoftWell radius={22} style={styles.chip}>
                        <Text style={{ fontFamily: font.family.regular, fontSize: 14.5, lineHeight: 19, color: INK.muted }}>{label}</Text>
                      </SoftWell>
                    )}
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.note}>
              Days that count: {c.days.length === 7 ? 'every day' : c.days.map((d) => WEEKDAYS[d - 1]!.name.slice(0, 3)).join(', ')}. Ends {shortDate(addDays(tomorrow ? addDays(today, 1) : today, c.weeks * 7 - 1))}.
            </Text>
          </Enter>
          {c.bodyData ? (
            <Enter index={needsStart ? 3 : 2}>
              <Text style={styles.note}>This is a body goal: your check-ins stay private to you.</Text>
            </Enter>
          ) : null}
        </>
      )}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  meta: META,
  body: { fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' },
  note: { paddingHorizontal: 2, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: '#A9B6C6' },
  numWell: { height: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16 },
  numInput: { minWidth: 80, textAlign: 'center', fontFamily: font.family.metric, fontSize: 28, color: '#F4F8FC' },
  chip: { height: 44, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  cta: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
});
