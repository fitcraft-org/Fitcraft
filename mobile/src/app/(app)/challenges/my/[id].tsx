import type { ChallengeProgress, ChallengeUnit } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { LogSheet } from '@/components/challenges/LogSheet';
import { PressCard } from '@/components/activity/Parts';
import { Bar, HAIRLINE, INK, IconWell, META, PageSkeleton, WinBadge } from '@/components/challenges/Parts';
import { ShareWinSheet } from '@/components/challenges/ShareWinSheet';
import { GOAL_LOOK, amount, shortDate, todayLine } from '@/components/challenges/look';
import { CardChip, CardHeader, ProgressTrack } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton, TONE, type Tone } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { ActionMenu, Avatar, Enter, ErrorState, Text } from '@/components/ui';
import { useDeleteChallengeLog, useLeaveChallenge, useLogChallenge, useMyChallenge, useMyWins } from '@/features/challenges/queries';
import { health } from '@/features/devices/health';
import { useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';

/** Daily step goals: today's steps come from the phone (one reading a day, replaced, never added), at most every 30 minutes. */
const stepsSentAt = new Map<string, number>();
function useStepSync(runId: string, on: boolean, startDate?: string, endDate?: string) {
  const { today } = useToday();
  const log = useLogChallenge(runId);
  const inside = !!startDate && !!endDate && today >= startDate && today <= endDate;
  useEffect(() => {
    if (!on || !inside || Platform.OS === 'web' || Date.now() - (stepsSentAt.get(runId) ?? 0) < 30 * 60_000) return;
    stepsSentAt.set(runId, Date.now());
    void health.stepsToday().then((steps) => {
      if (steps != null) log.mutate({ kind: 'session', value: steps, localDate: today, source: 'health' });
    });
  }, [on, inside, runId, today]); // eslint-disable-line react-hooks/exhaustive-deps
}

const SOURCE: Record<string, string> = { manual: 'Logged by you', activity: 'Recorded session', gymcraft: 'GymCraft workout', health: 'From your phone' };

/** The hero in words: what the big number is, the number, what it is out of, and one line of context. */
function heroText(p: ChallengeProgress, unit: ChallengeUnit): { label: string; value: string; of: string; line: string } {
  switch (p.rule) {
    case 'best_set':
      return { label: 'Best set', value: p.best != null ? String(p.best) : '—', of: `of ${amount(p.target, unit)}`, line: `${p.start != null ? `Started at ${amount(p.start, unit)}. ` : ''}Separate sets don’t add together.` };
    case 'reach_down':
      return {
        label: 'Latest check-in',
        value: p.latest != null ? String(p.latest) : '—',
        of: unit === 'kg' ? 'kg' : '%',
        line: `${amount(Math.max(0, p.changed), unit)} of ${amount(p.goalChange, unit)} ${unit === 'kg' ? 'lost' : 'down'}. Started at ${amount(p.start, unit)}, target ${amount(p.target, unit)}. Only you see this.`,
      };
    case 'weekly_sessions':
      return { label: `Week ${p.week} of ${p.weeks}`, value: String(p.thisWeek), of: `of ${p.perWeek} this week`, line: 'Meet each week’s schedule. Recorded sessions count by themselves.' };
    case 'total_sessions':
      return { label: 'Sessions done', value: String(p.done), of: `of ${p.target}`, line: 'Complete the agreed sessions. Recorded sessions count by themselves.' };
    case 'daily_target':
      return { label: 'Days met', value: String(p.daysMet), of: `of ${p.daysRequiredSoFar} so far`, line: `${todayLine(p, unit)} · ${p.daysRequired} required days in all` };
  }
}

/** Weekly goals: one mark per week. Met weeks are filled, this week is outlined, the rest wait. */
function Weeks({ p, tone }: { p: Extract<ChallengeProgress, { rule: 'weekly_sessions' }>; tone: Tone }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }} accessible accessibilityLabel={`${p.weeksMet} ${p.weeksMet === 1 ? 'week' : 'weeks'} met so far`}>
      {Array.from({ length: p.weeks }, (_, i) =>
        i < p.week - 1 ? (
          <View key={i} style={[styles.week, { backgroundColor: i < p.weeksMet ? TONE[tone].ink : 'rgba(255,255,255,0.12)' }]} />
        ) : (
          <View key={i} style={[styles.week, { borderWidth: 1, borderColor: i === p.week - 1 ? TONE[tone].ink : 'rgba(255,255,255,0.14)' }]} />
        ),
      )}
    </View>
  );
}

const SOURCE_ICON: Record<string, IconName> = { manual: 'edit', activity: 'record', gymcraft: 'dumbbell', health: 'phone' };

/** Your challenge: progress in its own shape, the one action, the rule, friends and your log. */
export default function MyChallengeScreen() {
  const router = useRouter();
  const { id, log } = useLocalSearchParams<{ id: string; log?: string }>();
  const q = useMyChallenge(id);
  const wins = useMyWins();
  const del = useDeleteChallengeLog(id);
  const leave = useLeaveChallenge(id);
  const [logging, setLogging] = useState(log === '1');
  const [sharing, setSharing] = useState(false);
  const [menu, setMenu] = useState(false);
  const run = q.data;
  useStepSync(id, run?.state === 'active' && run.challenge.rule === 'daily_target' && run.challenge.unit === 'steps', run?.startDate, run?.endDate);

  if (!run) {
    return (
      <FrostPage scene="challenges" title="Challenge" titleIcon="target" fallback="/challenges">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load this challenge" /> : <PageSkeleton hero={260} />}
      </FrostPage>
    );
  }

  const c = run.challenge;
  const look = GOAL_LOOK[c.goal];
  const win = run.winId ? ((wins.data ?? []).find((w) => w.id === run.winId) ?? null) : null;
  const active = run.state === 'active';
  const won = run.state === 'won';
  const tone: Tone = won ? 'reward' : 'move';
  const hero = heroText(run.progress, c.unit);

  return (
    <FrostPage
      scene="challenges"
      title={c.title}
      titleIcon={look.icon}
      fallback="/challenges"
      right={active ? <LiquidButton size={44} icon="more" accessibilityLabel="Challenge options" onPress={() => setMenu(true)} /> : undefined}
      contentStyle={{ gap: 32 }}
      onRefresh={() => Promise.all([q.refetch(), wins.refetch()])}
    >
      {/* The win moment: a won challenge opens with its trophy lifting and shining once. */}
      <Enter>
        <GlassCard radius={32} tone={tone} level="hero" style={{ padding: 22, gap: 16 }}>
          <CardHeader
            icon={won ? 'trophy' : look.icon}
            iconMotion={won ? 'trophy' : undefined}
            tone={tone}
            title={hero.label}
            meta={`${shortDate(run.startDate)} – ${shortDate(run.endDate)}`}
            metaIcon={c.bodyData ? 'lock' : 'calendar'}
            metaLabel={`${c.bodyData ? 'Private to you. ' : ''}${shortDate(run.startDate)} to ${shortDate(run.endDate)}`}
            trailing={won ? <CardChip label="Won" icon="check" tone="reward" /> : active ? <CardChip label="Active" icon="zap" tone="move" /> : <CardChip label="Ended" icon="clock" />}
          />
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }} accessible accessibilityLabel={`${hero.label}: ${hero.value} ${hero.of}`}>
              <Text style={{ fontFamily: font.family.dot, fontSize: 64, lineHeight: 70, letterSpacing: -2, color: INK.hi, fontVariant: ['tabular-nums'] }}>{hero.value}</Text>
              <Text style={{ fontFamily: font.family.meta, fontSize: 16, lineHeight: 21, color: INK.body }}>{hero.of}</Text>
            </View>
            <Text style={styles.body}>{hero.line}</Text>
          </View>
          {run.progress.rule === 'weekly_sessions' ? <Weeks p={run.progress} tone={tone} /> : null}
          <ProgressTrack value={run.progress.share} tone={tone} label="Progress to your goal" valueText={`${Math.round(Math.max(0, Math.min(1, run.progress.share)) * 100)}%`} />
          {active && run.logLabel ? <NeuButton label={run.logLabel} icon="plus" wellIcon height={54} onPress={() => setLogging(true)} /> : null}
        </GlassCard>
      </Enter>

      {won && win ? (
        <Enter index={1} style={{ gap: 14 }}>
          <SectionLabel title="Your win" style={{ marginHorizontal: 2 }} />
          <WinBadge win={win} />
          {!win.sharedPostId ? (
            <NeuButton label="Share my win" icon="share" height={50} onPress={() => setSharing(true)} />
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name="check" size={15} color={TONE.reward.ink} />
              <Text style={styles.meta}>Shared to your feed</Text>
            </View>
          )}
        </Enter>
      ) : null}

      <Enter index={2} style={{ gap: 14 }}>
        <SectionLabel title="Win condition" style={{ marginHorizontal: 2 }} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
          <IconWell icon="trophy" tone="reward" size={44} />
          <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 16, lineHeight: 23, color: INK.hi }}>{c.winCondition}</Text>
        </View>
      </Enter>

      {run.friends.length > 1 ? (
        <Enter index={3} style={{ gap: 6 }}>
          <SectionLabel title="Together" right={`${run.friends.length} in`} style={{ marginHorizontal: 2 }} />
          <View>
            {[...run.friends]
              .sort((a, b) => b.share - a.share)
              .map((f, i) => (
                <View key={f.user.id} style={[styles.friend, i ? styles.rule : null]}>
                  <Avatar name={f.user.displayName} url={f.user.avatarUrl} size={40} />
                  <View style={{ flex: 1, gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: f.isMe ? font.family.semibold : font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>
                        {f.isMe ? 'You' : f.user.displayName}
                      </Text>
                      <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 18, color: INK.muted, fontVariant: ['tabular-nums'] }}>{f.state === 'won' ? 'Won' : (f.line ?? `${Math.round(f.share * 100)} %`)}</Text>
                    </View>
                    <Bar share={f.share} tone={f.state === 'won' ? 'reward' : 'social'} height={6} />
                  </View>
                </View>
              ))}
          </View>
          <Text style={styles.note}>Each bar is progress from that person’s own start.{c.bodyData ? ' Measurements are never shown.' : ''}</Text>
        </Enter>
      ) : null}

      {active ? (
        // An invitation, apart from the facts above: one card to tap.
        <Enter index={4}>
          <PressCard
            level="row"
            radius={24}
            label="Post it as a challenge"
            hint="Friends tap the swords on your post to join from their own starting point"
            onPress={() => router.push({ pathname: '/post/compose', params: { linkedType: 'personal_challenge', linkedId: c.id, linkedTitle: c.title } })}
            style={{ paddingVertical: 14, paddingHorizontal: 16 }}
          >
            <CardHeader icon="swords" tone="social" title="Post it as a challenge" meta="Friends join from their own start" trailing={<Icon name="chevronRight" size={16} color={INK.subtle} />} />
          </PressCard>
        </Enter>
      ) : null}

      {run.logs.length ? (
        <Enter index={5} style={{ gap: 6 }}>
          <SectionLabel title="Your log" right={run.logs.length > 12 ? `Latest 12 of ${run.logs.length}` : undefined} style={{ marginHorizontal: 2 }} />
          <View>
            {run.logs.slice(0, 12).map((l, i) => (
              <View key={l.id} style={[styles.logRow, i ? styles.rule : null]}>
                <IconWell icon={SOURCE_ICON[l.source] ?? 'edit'} tone="neutral" size={40} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>{l.kind === 'session' ? 'Session' : c.unit === 'reps' ? `${amount(l.value, c.unit)} reps` : amount(l.value, c.unit)}</Text>
                  <Text style={styles.meta}>
                    {shortDate(l.localDate)} · {SOURCE[l.source]}
                  </Text>
                </View>
                {l.source === 'manual' && active ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Delete this entry"
                    accessibilityState={{ disabled: del.isPending }}
                    disabled={del.isPending}
                    onPress={() => del.mutate(l.id, { onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)) })}
                    style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10, opacity: del.isPending ? 0.4 : 1 }}
                  >
                    <Icon name="trash" size={18} color={INK.muted} />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        </Enter>
      ) : null}

      {active && run.logLabel ? <LogSheet visible={logging} onClose={() => setLogging(false)} run={run} /> : null}
      {win ? <ShareWinSheet visible={sharing} onClose={() => setSharing(false)} win={win} /> : null}
      <ActionMenu
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          {
            label: 'Leave challenge',
            icon: 'logout',
            destructive: true,
            onPress: () =>
              Alert.alert('Leave this challenge?', 'Your progress stops here. You can start it again later.', [
                { text: 'Stay', style: 'cancel' },
                { text: 'Leave', style: 'destructive', onPress: () => leave.mutate(undefined, { onSuccess: () => router.back(), onError: (e) => Alert.alert("Couldn't leave", errorMessage(e)) }) },
              ]),
          },
        ]}
      />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  meta: META,
  body: { fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' },
  note: { paddingHorizontal: 2, fontFamily: font.family.regular, fontSize: 13, lineHeight: 19, color: '#8B97A8' },
  week: { flex: 1, height: 8, borderRadius: 4 },
  friend: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 },
  rule: { borderTopWidth: 1, borderTopColor: HAIRLINE },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
});
