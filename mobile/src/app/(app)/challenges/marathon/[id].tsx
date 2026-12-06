import type { MarathonProgress } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { HAIRLINE, INK, LABEL, META, PageSkeleton, WinBadge, closesText, marathonShare } from '@/components/challenges/Parts';
import { MARATHON_LOOK, TIER_TEXT, shortDate } from '@/components/challenges/look';
import { ShareWinSheet } from '@/components/challenges/ShareWinSheet';
import { CARD_HAIRLINE, CardChip, CardHeader, ProgressTrack, StatBlock } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, TONE, type Tone } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { Avatar, Enter, ErrorState, Text } from '@/components/ui';
import { useChallengesHub, useJoinMarathon, useMarathonDetail, useMyWins } from '@/features/challenges/queries';
import { useToday } from '@/features/me/queries';
import { ApiError, errorMessage } from '@/lib/api';

/** "20 Nov" for an instant, in the member's own time zone. */
function localDay(iso: string, timeZone: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone });
}

/** TGIF: accepted and remaining. Mandala: the cycle day and qualifying days. Each number reads number, unit, label. */
function Progress({ p, timeZone }: { p: MarathonProgress; timeZone: string }) {
  if (p.kind === 'tgif') {
    const u = p.unit === 'km' ? 'km' : 'min';
    const f = (n: number) => (p.unit === 'km' ? (Math.round(n * 10) / 10).toFixed(1) : String(Math.round(n)));
    return (
      <>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <StatBlock style={{ flex: 1 }} size={40} value={f(p.accepted)} unit={u} label="Accepted" icon="check" tone="reward" />
          <StatBlock style={{ flex: 1 }} size={40} value={f(p.remaining)} unit={u} label="Remaining" icon="flag" tone="move" />
        </View>
        <ProgressTrack value={marathonShare(p)} tone="move" label={`Target ${f(p.target)} ${u}`} valueText={`${Math.round(Math.min(1, marathonShare(p)) * 100)}%`} accessibilityLabel={`${f(p.accepted)} of ${f(p.target)} ${u} accepted`} />
        <Fact icon="clock" text={`${closesText(p.closesAt, timeZone)}, your time`} />
      </>
    );
  }
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <StatBlock style={{ flex: 1 }} size={40} value={String(p.qualifyingDays)} unit={`of ${p.requiredDays}`} label="Qualifying days" icon="check" tone="reward" />
        <StatBlock style={{ flex: 1 }} size={40} value={String(p.cycleDay)} unit={`of ${p.cycleDays}`} label="Cycle day" icon="calendar" tone="move" />
      </View>
      <ProgressTrack value={marathonShare(p)} tone="move" label={`Target ${p.requiredDays} days`} valueText={`${Math.round(Math.min(1, marathonShare(p)) * 100)}%`} accessibilityLabel={`${p.qualifyingDays} of ${p.requiredDays} qualifying days`} />
      <Fact icon="clock" text={p.today === 'qualified' ? 'Today already counts' : p.today === 'not_yet' ? `Today counts once you have ${p.minMinutes} accepted minutes` : 'This cycle has ended'} />
      <Fact icon="calendar" text={`Cycle ${shortDate(p.cycleStart)} – ${shortDate(p.cycleEnd)}. Each accepted session counts once.`} />
    </>
  );
}

/** One fact about the edition: a small glyph (in a tone when it carries a meaning) and a line of words. */
function Fact({ icon, text, tone }: { icon: IconName; text: string; tone?: Tone }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
      <View style={{ paddingTop: 2 }}>
        <Icon name={icon} size={16} color={tone ? TONE[tone].ink : INK.muted} />
      </View>
      <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.body }}>{text}</Text>
    </View>
  );
}

/**
 * A marathon edition: what it asks, your progress in your own time zone, the
 * rules, eligibility (a Sneakers NFT for all four), and for Ambition the fee,
 * ranking and prize terms reviewed before you confirm entry.
 */
export default function MarathonScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { timeZone } = useToday();
  const q = useMarathonDetail(id);
  const hub = useChallengesHub();
  const wins = useMyWins();
  const join = useJoinMarathon(id);
  const [terms, setTerms] = useState(false);
  const [sharing, setSharing] = useState(false);
  const m = q.data;

  if (!m) {
    return (
      <FrostPage scene="challenges" title="Marathon" titleIcon="flag" fallback="/challenges">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load this marathon" /> : <PageSkeleton hero={230} />}
      </FrostPage>
    );
  }

  const look = MARATHON_LOOK[m.format];
  const tier = TIER_TEXT[m.tier];
  const ambition = m.tier === 'ambition';
  const hasSneaker = hub.data?.hasSneaker ?? true;
  const win = (wins.data ?? []).find((w) => w.refId === m.id) ?? null;
  const canEnter = !m.joined && m.status !== 'ended';
  // "Friday 27 Nov" or "16 Nov – 10 Dec", in the member's own time zone.
  const edition = m.edition ?? `${localDay(m.startsAt, timeZone)} – ${localDay(new Date(new Date(m.endsAt).getTime() - 1).toISOString(), timeZone)}`;

  const enter = (acceptTerms: boolean) =>
    join.mutate(acceptTerms, {
      onSuccess: () => setTerms(false),
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'no_sneaker') {
          Alert.alert('You need a Sneakers NFT', 'All four marathon options need a FitCraft Sneakers NFT. Claim your free starter sneaker in the Vault.', [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open the Vault', onPress: () => router.push('/vault') },
          ]);
          return;
        }
        Alert.alert("Couldn't join", errorMessage(e));
      },
    });

  return (
    <FrostPage
      scene="challenges"
      title={`${look.label.replace(' Marathon', '')} ${tier.name}`}
      titleIcon={look.icon}
      fallback="/challenges"
      contentStyle={{ gap: 32 }}
      onRefresh={() => Promise.all([q.refetch(), wins.refetch()])}
      footer={
        canEnter ? (
          hasSneaker ? (
            <NeuButton
              label={join.isPending ? 'Joining…' : ambition ? 'Review fee and terms' : 'Join free'}
              icon={ambition ? 'document' : 'plus'}
              wellIcon
              height={56}
              disabled={join.isPending}
              onPress={() => (ambition ? setTerms(true) : enter(false))}
            />
          ) : (
            <NeuButton label="Get your starter sneaker first" icon="sneaker" wellIcon height={56} onPress={() => router.push('/vault')} />
          )
        ) : undefined
      }
    >
      <Enter>
        <GlassCard radius={32} tone="move" level="hero" style={{ padding: 22, gap: 16 }}>
          <CardHeader size="lg" header icon={look.icon} tone="move" title={m.title} titleLines={2} meta={look.cadence} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {m.joined ? <CardChip label="You’re in" icon="check" tone="reward" /> : m.status === 'ended' ? <CardChip label="Ended" icon="clock" /> : <CardChip label={m.status === 'live' ? 'Live now' : 'Opens soon'} icon="live" tone="move" />}
            <CardChip label={ambition ? `${m.entryFee} FTC entry` : tier.line} icon={ambition ? 'wallet' : undefined} />
          </View>
          <View style={{ gap: 10, paddingTop: 16, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
            <Fact icon="calendar" text={edition} />
            <Fact icon="target" text={m.acceptedActivity ?? m.target} tone="move" />
            <Fact icon="sneaker" text={hasSneaker ? 'Sneakers NFT: you have one' : 'Needs a Sneakers NFT'} tone={hasSneaker ? 'reward' : undefined} />
            <Fact icon="users" text={`${m.entrants} ${m.entrants === 1 ? 'person' : 'people'} in${ambition ? ' · paid competition' : ''}`} />
          </View>
        </GlassCard>
      </Enter>

      {m.joined && m.progress ? (
        <Enter index={1} style={{ gap: 16 }}>
          <SectionLabel title="Your progress" style={{ marginHorizontal: 2 }} />
          <Progress p={m.progress} timeZone={timeZone} />
          {m.progress.pending > 0 ? <Fact icon="timer" text={`${m.progress.pending} ${m.progress.pending === 1 ? 'session is' : 'sessions are'} waiting for verification. Only accepted sessions count.`} /> : null}
        </Enter>
      ) : null}

      {win ? (
        <Enter index={2} style={{ gap: 14 }}>
          <SectionLabel title="Your win" style={{ marginHorizontal: 2 }} />
          <WinBadge win={win} />
          {ambition ? <Text style={[styles.body, { color: INK.muted }]}>Your completion badge and your final placement are shown separately. Placement is settled after the edition closes everywhere.</Text> : null}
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

      <Enter index={3} style={{ gap: 6 }}>
        <SectionLabel title="Rules" style={{ marginHorizontal: 2 }} />
        <View>
          {m.rules.map((r, i) => (
            <View key={r} style={[{ flexDirection: 'row', gap: 12, paddingVertical: 14 }, i ? styles.rule : null]}>
              <Text style={{ width: 20, fontFamily: font.family.metric, fontSize: 15, lineHeight: 22, color: INK.subtle, fontVariant: ['tabular-nums'] }}>{i + 1}</Text>
              <Text style={[styles.body, { flex: 1 }]}>{r}</Text>
            </View>
          ))}
        </View>
      </Enter>

      {ambition && 'standings' in m && m.standings.length ? (
        <Enter index={4} style={{ gap: 6 }}>
          <SectionLabel title="Standings" right={`${m.standings.length} in`} style={{ marginHorizontal: 2 }} />
          <View>
            {m.standings.slice(0, 10).map((s, i) => {
              const score = m.format === 'tgif' ? `${(Math.round(s.score * 10) / 10).toFixed(1)} km` : `${s.score} ${s.score === 1 ? 'day' : 'days'}`;
              return (
                <View key={s.user.id} style={[styles.row, i ? styles.rule : null]} accessible accessibilityLabel={`Rank ${s.rank}. ${s.isMe ? 'You' : s.user.displayName}. ${score}${s.completed ? '. Target met' : ''}`}>
                  <Text style={{ width: 26, fontFamily: font.family.metric, fontSize: 16, color: s.rank <= 3 ? INK.hi : INK.subtle, fontVariant: ['tabular-nums'] }}>{s.rank}</Text>
                  <Avatar name={s.user.displayName} url={s.user.avatarUrl} size={38} />
                  <Text numberOfLines={1} style={{ flex: 1, fontFamily: s.isMe ? font.family.semibold : font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>
                    {s.isMe ? 'You' : s.user.displayName}
                  </Text>
                  {s.completed ? <Icon name="check" size={16} color={TONE.reward.ink} /> : null}
                  <Text style={{ fontFamily: font.family.metric, fontSize: 15, lineHeight: 20, color: INK.body, fontVariant: ['tabular-nums'] }}>{score}</Text>
                </View>
              );
            })}
          </View>
        </Enter>
      ) : null}

      <FrostSheet
        visible={terms}
        onClose={() => setTerms(false)}
        title="Before you enter"
        footer={<NeuButton label={join.isPending ? 'Entering…' : `Confirm entry · ${m.entryFee} FTC`} icon="check" disabled={join.isPending} onPress={() => enter(true)} />}
      >
        <View>
          {[
            { k: 'Entry fee', v: `${m.entryFee} FTC from your Vault balance (demo tokens)` },
            { k: 'Prize pool', v: `${m.pool} FTC so far, split ${m.reward.payoutPct?.join(' / ') ?? '—'} % for places 1, 2 and 3` },
            { k: 'Ranking', v: m.target },
            { k: 'Counts', v: 'Only accepted (verified) sessions. Each session counts once.' },
            { k: 'Badge', v: 'Complete the target for the Challenge Winner badge; your placement is shown separately.' },
          ].map((r, i) => (
            <View key={r.k} style={[{ gap: 4, paddingVertical: 12 }, i ? styles.rule : null]}>
              <Text style={styles.label}>{r.k}</Text>
              <Text style={styles.body}>{r.v}</Text>
            </View>
          ))}
        </View>
      </FrostSheet>
      {win ? <ShareWinSheet visible={sharing} onClose={() => setSharing(false)} win={win} /> : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  label: LABEL,
  meta: META,
  body: { fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
  rule: { borderTopWidth: 1, borderTopColor: HAIRLINE },
});

