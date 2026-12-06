import { completeSessionSchema } from '@fitcraft/shared';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { INK, StatGrid, type Stat } from '@/components/activity/Parts';
import { Anim } from '@/components/Anim';
import { EffortPicker } from '@/components/EffortPicker';
import { CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { EmptyState, Enter, InlineMessage, Text } from '@/components/ui';
import { EarningCard } from '@/components/vault/EarningCard';
import { useMeData, useToday } from '@/features/me/queries';
import { playerElapsedMs, usePlayer } from '@/features/move/playerStore';
import { useCompleteSession } from '@/features/move/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { formatDuration } from '@/lib/format';
import { isoWithOffset } from '@/lib/time';
import { useTheme } from '@/theme';

export default function CompleteSession() {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const p = usePlayer();
  const { timeZone } = useToday();
  const complete = useCompleteSession(p.sessionId ?? '');
  const [effort, setEffort] = useState<number | null>(null);
  const [validation, setValidation] = useState<string | null>(null);
  const elapsedSeconds = Math.round(playerElapsedMs(p) / 1000);

  if (!p.session || !p.startedAt || !p.idempotencyKey) {
    return (
      <FrostPage scene="activity" title="Session" fallback="/move">
        <EmptyState title="No session to save" action={{ label: 'Browse sessions', onPress: () => router.replace('/move') }} />
      </FrostPage>
    );
  }

  const activityId = p.completedActivityId ?? complete.data?.id ?? null;
  const tone = p.session.kind === 'yoga' ? 'calm' : 'move';
  // The session in three numbers, each with its label and a mark in the session's tone.
  const stats: Stat[] = [
    { label: 'Time', value: formatDuration(elapsedSeconds), icon: 'clock', tone },
    { label: 'Steps', value: String(p.session.steps.length), icon: 'list', tone },
    { label: 'Sets', value: String(p.sets.length), icon: 'dumbbell', tone },
  ];

  if (activityId) {
    const title = complete.data?.title ?? p.session.title;
    const firstName = me.displayName.split(' ')[0] ?? me.displayName;
    return (
      <FrostPage
        scene="activity"
        title="Session complete"
        fallback="/move"
        hideBack
        contentStyle={{ gap: 34 }}
        footerSpace={130}
        footer={
          <View style={{ gap: 10 }}>
            <NeuButton
              label="Done"
              icon="check"
              wellIcon
              height={56}
              onPress={() => {
                p.reset();
                router.replace('/move');
              }}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <NeuButton
                label="Share to feed"
                icon="send"
                height={48}
                style={{ flex: 1 }}
                onPress={() => router.push({ pathname: '/post/compose', params: { linkedType: 'activity', linkedId: activityId, linkedTitle: title, type: 'activity' } })}
              />
              <NeuButton label="View activity" height={48} style={{ flex: 1 }} onPress={() => router.replace(`/activity/${activityId}`)} />
            </View>
          </View>
        }
      >
        <Stack.Screen options={{ gestureEnabled: false }} />
        <Enter>
          <GlassCard radius={32} tone="reward" style={{ padding: 24, gap: 22 }}>
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Anim name="celebrate" width={120} loop={false} />
              <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title, textAlign: 'center' }}>
                Session done, {firstName}.
              </Text>
              <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body, textAlign: 'center' }}>{p.session.title} is saved to your journey. Eligible club tasks are checked in automatically.</Text>
            </View>
            <StatGrid items={stats} size={26} />
          </GlassCard>
        </Enter>
        <Enter index={1}>
          <View style={{ gap: 10, paddingHorizontal: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name="check" size={17} color={TONE.reward.ink} />
              <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>Guided session, completed in app</Text>
            </View>
            <Text style={{ fontSize: 14, lineHeight: 20, color: INK.meta }}>Nothing is posted unless you tap Share.</Text>
          </View>
        </Enter>
        <Enter index={2}>
          <EarningCard activityId={activityId} />
        </Enter>
      </FrostPage>
    );
  }

  const save = () => {
    const parsed = completeSessionSchema.safeParse({
      idempotencyKey: p.idempotencyKey,
      startedAt: isoWithOffset(p.startedAt!),
      timeZone,
      elapsedSeconds,
      perceivedEffort: effort ?? undefined,
      sets: p.sets,
    });
    if (!parsed.success) {
      const tooShort = parsed.error.issues.some((i) => i.path[0] === 'elapsedSeconds');
      setValidation(tooShort ? 'Sessions shorter than 30 seconds cannot be saved.' : (parsed.error.issues[0]?.message ?? 'Invalid session'));
      return;
    }
    setValidation(null);
    // The same idempotency key is reused on every retry, so a timeout never creates a duplicate.
    complete.mutate(parsed.data, { onSuccess: (a) => p.markCompleted(a.id) });
  };

  return (
    <FrostPage
      scene="activity"
      title="Finish session"
      fallback="/move"
      contentStyle={{ gap: 34 }}
      footerSpace={130}
      footer={
        <View style={{ gap: 10 }}>
          <NeuButton label={complete.isPending ? 'Saving…' : complete.isError ? 'Try again' : 'Save session'} icon="check" wellIcon height={56} disabled={complete.isPending} onPress={save} />
          <NeuButton label="Back to session" height={48} disabled={complete.isPending} onPress={() => router.replace('/move/player')} />
        </View>
      }
    >
      <Enter>
        <GlassCard radius={32} tone={tone} style={{ padding: 24, gap: 22 }}>
          <CardHeader header icon={p.session.kind === 'yoga' ? 'lotus' : 'dumbbell'} tone={tone} size="lg" titleLines={3} title={p.session.title} meta="Almost there: save it to your journey" />
          <StatGrid items={stats} size={26} />
        </GlassCard>
      </Enter>
      <Enter index={1}>
        <View style={{ gap: 14, paddingHorizontal: 2 }}>
          <EffortPicker value={effort} onChange={setEffort} />
          {validation ? <InlineMessage text={validation} /> : null}
          {complete.isError ? (
            <InlineMessage text={complete.error instanceof ApiError && complete.error.isRetryable ? `${errorMessage(complete.error)} Retrying is safe: it won't create a duplicate.` : errorMessage(complete.error)} />
          ) : null}
        </View>
      </Enter>
    </FrostPage>
  );
}
