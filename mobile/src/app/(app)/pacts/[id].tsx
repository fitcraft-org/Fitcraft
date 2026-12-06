import type { PactMember } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Share, StyleSheet, View } from 'react-native';

import { Anim } from '@/components/Anim';
import { INK, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { CardChip } from '@/components/frost/CardParts';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, ErrorState, InlineMessage, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { Hairline, useVaultType } from '@/components/vault/VaultUi';
import { useLeavePact, useNudge, usePact } from '@/features/pacts/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function MemberRow({ m, goal, onNudge, nudged }: { m: PactMember; goal: number; onNudge?: () => void; nudged: boolean }) {
  const t = useTheme();
  const type = useVaultType();
  return (
    <View style={styles.member}>
      <Avatar name={m.user.displayName} url={m.user.avatarUrl} size={44} />
      <View style={{ flex: 1, gap: 8 }} accessible accessibilityLabel={`${m.isMe ? 'You' : m.user.displayName}: ${m.activeDays} of ${goal} days${m.metGoal ? ', goal met' : ''}`}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text numberOfLines={1} style={[type.rowTitle, { flexShrink: 1 }]}>
            {m.isMe ? 'You' : m.user.displayName.split(' ')[0]}
          </Text>
          <Text style={type.meta}>
            {Math.min(m.activeDays, goal)} of {goal} days
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {m.week.map((d, i) => (
            <View
              key={i}
              style={[
                styles.day,
                {
                  backgroundColor: d ? TONE.move.ink : 'transparent',
                  borderColor: d ? TONE.move.ink : d === null ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.22)',
                  opacity: d === null ? 0.5 : 1,
                },
              ]}
            >
              <Text style={{ fontFamily: t.font.family.medium, fontSize: 13, lineHeight: 16, color: d ? t.colors.onPrimary : INK.meta }}>{DAYS[i]}</Text>
            </View>
          ))}
        </View>
      </View>
      {m.metGoal ? (
        <CardChip label="Made it" icon="check" tone="reward" />
      ) : onNudge ? (
        <NeuButton label={nudged ? 'Sent' : 'Nudge'} height={44} disabled={nudged} accessibilityLabel={nudged ? `Nudge sent to ${m.user.displayName}` : `Nudge ${m.user.displayName}`} onPress={onNudge} />
      ) : null}
    </View>
  );
}

/** One pact: the shared streak, everyone's week, history, and the invite code. */
export default function PactScreen() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const pact = usePact(id);
  const nudge = useNudge(id);
  const leave = useLeavePact();
  const [nudged, setNudged] = useState<Set<string>>(new Set());

  if (pact.isLoading) {
    return (
      <FrostPage scene="challenges" title="Pact" fallback="/pacts">
        <SkeletonOut style={{ gap: 24 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading pact">
          <Skeleton height={300} radius={32} />
          <Skeleton width="40%" height={22} />
          <Skeleton height={64} radius={16} />
          <Skeleton height={64} radius={16} />
        </SkeletonOut>
      </FrostPage>
    );
  }
  if (pact.isError || !pact.data) {
    return (
      <FrostPage scene="challenges" title="Pact" fallback="/pacts">
        <ErrorState error={pact.error} onRetry={() => void pact.refetch()} />
      </FrostPage>
    );
  }
  const p = pact.data;
  const everyone = p.metThisWeek === p.memberCount && p.memberCount > 1;

  return (
    <FrostPage scene="challenges" title={p.name} fallback="/pacts" contentStyle={{ gap: 34 }} onRefresh={() => pact.refetch()}>
      <Enter>
        <GlassCard tone="move" level="hero" radius={32} style={{ alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 22 }}>
          {p.streakWeeks > 0 ? <Anim name="flame" width={70} height={86} /> : <Icon name="handshake" size={48} color={TONE.move.ink} />}
          <Text style={{ fontFamily: t.font.family.dot, fontSize: 64, lineHeight: 72, color: INK.title, fontVariant: ['tabular-nums'] }}>{p.streakWeeks}</Text>
          <Text style={{ fontFamily: t.font.family.semibold, fontSize: 18, lineHeight: 24, color: INK.title }}>{p.streakWeeks === 1 ? 'week' : 'weeks'} together</Text>
          <Text style={[type.body, { textAlign: 'center' }]}>
            Everyone needs {p.daysPerWeek} active {p.daysPerWeek === 1 ? 'day' : 'days'} of {p.minMinutes}+ minutes by Sunday.
          </Text>
          <View style={{ marginTop: 6, alignItems: 'center' }}>
            <CardChip label={everyone ? 'Everyone has made it this week' : `${p.metThisWeek} of ${p.memberCount} have made it this week`} icon={everyone ? 'check' : 'users'} tone={everyone ? 'reward' : undefined} />
          </View>
        </GlassCard>
      </Enter>

      <Enter index={1}>
        <Section title="This week">
          <View>
            {p.members.map((m, i) => (
              <View key={m.user.id}>
                {i ? <Hairline inset={58} /> : null}
                <MemberRow
                  m={m}
                  goal={p.daysPerWeek}
                  nudged={nudged.has(m.user.id)}
                  onNudge={
                    m.isMe
                      ? undefined
                      : () =>
                          nudge.mutate(m.user.id, {
                            onSuccess: () => {
                              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                              setNudged((s) => new Set(s).add(m.user.id));
                            },
                            onError: (e) => Alert.alert("Couldn't nudge", errorMessage(e)),
                          })
                  }
                />
              </View>
            ))}
          </View>
          {p.memberCount === 1 ? <InlineMessage tone="info" text="Share the invite code below. The streak starts counting once a friend joins." /> : null}
        </Section>
      </Enter>

      {p.history.length ? (
        <Enter index={2}>
          <Section title="Past weeks">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {p.history.map((h) => (
                <View key={h.weekStart} style={{ alignItems: 'center', gap: 8 }} accessible accessibilityLabel={`Week of ${h.weekStart}: ${h.everyone ? 'everyone made it' : `${h.met} made it`}`}>
                  <View style={[styles.week, { backgroundColor: h.everyone ? TONE.reward.ink : 'rgba(255,255,255,0.08)' }]}>{h.everyone ? <Icon name="check" size={15} color={t.colors.onPrimary} strokeWidth={2.4} /> : null}</View>
                  <Text style={[type.meta, { fontSize: 13 }]}>{new Date(`${h.weekStart}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</Text>
                </View>
              ))}
            </View>
            <Text style={type.meta}>A tick means everyone made their days that week.</Text>
          </Section>
        </Enter>
      ) : null}

      <Enter index={3}>
        <Section title="Invite friends">
          <View style={{ alignItems: 'center', gap: 12 }}>
            <Text style={{ fontFamily: t.font.family.metric, fontSize: 34, lineHeight: 42, letterSpacing: 4, fontVariant: ['tabular-nums'], color: INK.title }} accessibilityLabel={`Invite code ${p.inviteCode.split('').join(' ')}`}>
              {p.inviteCode}
            </Text>
            <Text style={type.meta}>Up to 5 people · {p.memberCount} joined</Text>
            <NeuButton
              label="Share invite"
              icon="share"
              height={52}
              wellIcon
              style={{ alignSelf: 'stretch' }}
              onPress={() => void Share.share({ message: `Join my FitCraft pact "${p.name}": ${p.daysPerWeek} active days a week, together. Open FitCraft → Pacts → Join with code ${p.inviteCode}` })}
            />
          </View>
        </Section>
      </Enter>

      {/* The one destructive action: last, quiet and red, with its own confirmation. */}
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={leave.isPending ? 'Leaving pact' : 'Leave pact'}
        accessibilityState={{ disabled: leave.isPending, busy: leave.isPending }}
        disabled={leave.isPending}
        haptic="light"
        onPress={() =>
          Alert.alert('Leave this pact?', 'Your past weeks stay in the history. You can rejoin with the code.', [
            { text: 'Stay', style: 'cancel' },
            { text: 'Leave', style: 'destructive', onPress: () => leave.mutate(p.id, { onSuccess: () => router.back() }) },
          ])
        }
        style={[styles.leave, { opacity: leave.isPending ? 0.5 : 1 }]}
      >
        <Icon name="logout" size={17} color={t.colors.danger} />
        <Text style={{ fontFamily: t.font.family.medium, fontSize: 15, lineHeight: 20, color: t.colors.danger }}>{leave.isPending ? 'Leaving…' : 'Leave pact'}</Text>
      </PressableScale>
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  member: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  day: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  week: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  leave: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16 },
});
