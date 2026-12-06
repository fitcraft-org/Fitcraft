import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, PageSkeleton } from '@/components/challenges/Parts';
import { clubStyles } from '@/components/clubs/Parts';
import { PremiumSheet } from '@/components/clubs/PremiumSheet';
import { sessionCountdown, whenText } from '@/components/clubs/look';
import { CARD_HAIRLINE, CardChip, CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, TONE, type Tone } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { Avatar, Enter, ErrorState, Text } from '@/components/ui';
import { useClubSession, useSessionReminder } from '@/features/clubs/queries';
import { cancelSessionReminder, scheduleSessionReminder } from '@/features/clubs/reminders';
import { useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useNow } from '@/lib/useNow';

function Fact({ icon, label, value, first, tone }: { icon: IconName; label: string; value: string; first?: boolean; tone?: Tone }) {
  return (
    <View style={[styles.fact, first ? null : clubStyles.rule]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Icon name={icon} size={18} color={tone ? TONE[tone].ink : INK.muted} />
      <Text style={[clubStyles.small, { fontSize: 14, lineHeight: 19, color: INK.muted }]}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

/**
 * An expert session (slide 2): topic, expert, date and time in your own time
 * zone, and who has access. Eligible members can join from 10 minutes before
 * it begins; "Remind me" sets a notification on this phone.
 */
export default function SessionScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { timeZone } = useToday();
  const now = useNow(30_000);
  const q = useClubSession(id);
  const remind = useSessionReminder(id);
  const [premiumSheet, setPremiumSheet] = useState(false);
  const s = q.data;

  if (!s) {
    return (
      <FrostPage scene="clubs" title="Session" titleIcon="live" fallback="/clubs">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't open this session" /> : <PageSkeleton hero={220} rows={4} />}
      </FrostPage>
    );
  }

  const joinable = s.eligible && !!s.joinUrl && (s.state === 'open' || s.state === 'live');
  const toggleReminder = async () => {
    const on = !s.reminded;
    try {
      if (on) {
        const set = await scheduleSessionReminder(s);
        if (!set) Alert.alert('Reminder saved', 'Turn on notifications for FitCraft to get it on this phone.');
      } else {
        await cancelSessionReminder(s.id);
      }
      remind.mutate(on, { onError: (e) => Alert.alert('Couldn’t update the reminder', errorMessage(e)) });
    } catch (e) {
      Alert.alert('Couldn’t set the reminder', errorMessage(e));
    }
  };

  const action = joinable ? (
    <NeuButton label="Join now" icon="live" wellIcon height={56} onPress={() => void Linking.openURL(s.joinUrl!)} />
  ) : s.state === 'ended' || s.state === 'cancelled' ? null : !s.eligible ? (
    s.access === 'premium' ? (
      <NeuButton label="Start Premium (demo)" icon="diamond" wellIcon height={56} onPress={() => setPremiumSheet(true)} />
    ) : s.club ? (
      <NeuButton label="Open the club to join it" icon="users" wellIcon height={56} onPress={() => router.push({ pathname: '/clubs/[slug]', params: { slug: s.club!.slug } })} />
    ) : null
  ) : (
    <NeuButton label={s.reminded ? 'Reminder on · tap to turn off' : 'Remind me'} icon="bell" wellIcon height={56} disabled={remind.isPending} onPress={() => void toggleReminder()} />
  );

  const over = s.state === 'cancelled' || s.state === 'ended';
  const liveNow = s.state === 'live' || s.state === 'open';

  return (
    <FrostPage
      scene="clubs"
      title="Expert session"
      titleIcon="live"
      fallback="/clubs"
      contentStyle={{ gap: 32 }}
      onRefresh={() => q.refetch()}
      footer={
        over || !action ? undefined : (
          <View style={{ gap: 10 }}>
            <Text style={[clubStyles.small, { textAlign: 'center', color: INK.muted }]}>{joinable ? 'Opens the expert’s meeting link.' : s.eligible ? 'Join opens 10 minutes before the start.' : (s.ineligibleReason ?? '')}</Text>
            {action}
          </View>
        )
      }
    >
      <Enter>
        <GlassCard radius={32} tone="social" level="hero" style={{ padding: 22, gap: 16 }}>
          <CardHeader size="lg" header icon="live" tone="social" title={s.topic} titleLines={3} meta={`${s.sample ? 'Sample · ' : ''}${s.club?.name ?? 'Expert session'}`} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {/* Where the session stands, in words: live and about-to-start take the apricot mark. */}
            <CardChip label={sessionCountdown(s, now)} icon={liveNow ? 'live' : 'clock'} tone={liveNow ? 'move' : undefined} />
            <CardChip label={whenText(s.startsAt, timeZone, now)} icon="calendar" />
          </View>
          {s.description ? <Text style={[clubStyles.body, { color: INK.body }]}>{s.description}</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 16, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }} accessible accessibilityLabel={`With ${s.expert.displayName}, ${s.expertTitle}`}>
            <Avatar name={s.expert.displayName} url={s.expert.avatarUrl} size={40} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: INK.hi }}>{s.expert.displayName}</Text>
              <Text style={[clubStyles.small, { color: INK.muted }]}>{s.expertTitle}</Text>
            </View>
          </View>
        </GlassCard>
      </Enter>

      <Enter index={1} style={{ gap: 6 }}>
        <SectionLabel title="Details" style={{ marginHorizontal: 2 }} />
        <View>
          <Fact icon="calendar" label="When (your time)" value={whenText(s.startsAt, timeZone, now)} first />
          <Fact icon="clock" label="Length" value={`${s.durationMin} min`} />
          <Fact icon="users" label="Who can join" value={s.accessLine} />
          <Fact icon={s.eligible ? 'check' : 'lock'} tone={s.eligible ? 'reward' : undefined} label="You" value={s.eligible ? 'You can join' : (s.ineligibleReason ?? 'Not open to you')} />
        </View>
      </Enter>

      {over ? (
        <Enter index={2} style={{ gap: 14 }}>
          <View style={styles.notice}>
            <Icon name="clock" size={18} color={INK.muted} />
            <Text style={[clubStyles.body, { flex: 1, color: INK.body }]}>{s.state === 'cancelled' ? 'This session was cancelled by the expert.' : 'This session has ended.'}</Text>
          </View>
          {s.club ? <NeuButton label="Open the club" icon="users" height={52} onPress={() => router.push({ pathname: '/clubs/[slug]', params: { slug: s.club!.slug } })} /> : null}
        </Enter>
      ) : null}

      <PremiumSheet visible={premiumSheet} onClose={() => setPremiumSheet(false)} reason="Join premium sessions with FitCraft experts." />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12 },
  factValue: { flex: 1, fontFamily: font.family.medium, fontSize: 15, lineHeight: 20, color: INK.hi, textAlign: 'right' },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 2 },
});
