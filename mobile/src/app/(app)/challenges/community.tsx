import type { ChallengeSummary } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { PressCard } from '@/components/activity/Parts';
import { HAIRLINE, INK, IconWell, META } from '@/components/challenges/Parts';
import { CardChip, CardFooter, CardHeader, ProgressTrack } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useChallenges } from '@/features/community/queries';
import { useNow } from '@/lib/useNow';

const DAY = 86_400_000;

/** "15 days left", "Starts in 4 days" or "Ended". */
function whenText(c: ChallengeSummary, now: number) {
  const start = new Date(c.startsAt).getTime();
  const end = new Date(c.endsAt).getTime();
  if (start > now) {
    const d = Math.ceil((start - now) / DAY);
    return `Starts in ${d} ${d === 1 ? 'day' : 'days'}`;
  }
  if (end <= now) return 'Ended';
  const d = Math.max(1, Math.ceil((end - now) / DAY));
  return `${d} ${d === 1 ? 'day' : 'days'} left`;
}

/** A challenge you're in, as a card: who runs it, your qualifying days against the goal, and the time left. */
function JoinedCard({ c, now, hero }: { c: ChallengeSummary; now: number; hero: boolean }) {
  const router = useRouter();
  const when = whenText(c, now);
  const p = c.progress;
  const days = p ? `${p.qualifyingDays} of ${p.targetDays}` : `0 of ${c.rules.targetDays}`;
  return (
    <PressCard onPress={() => router.push(`/challenges/${c.slug}`)} label={`${c.title}. ${c.organiser}. ${when}. You're in, ${days} days`} hint="Opens the challenge" radius={hero ? 32 : 28} tone="move" level={hero ? 'hero' : 'card'} style={{ padding: hero ? 22 : 18, gap: 16 }}>
      <CardHeader icon="flag" tone="move" size={hero ? 'lg' : 'md'} title={c.title} titleLines={2} meta={`Run by ${c.organiser}`} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <CardChip label="You’re in" icon="check" tone="reward" />
        <CardChip label={when} icon="clock" />
      </View>
      <ProgressTrack value={p && p.targetDays ? p.qualifyingDays / p.targetDays : 0} tone="move" label="Qualifying days" valueText={days} />
      <CardFooter label="Open challenge" tone="move" />
    </PressCard>
  );
}

/** One challenge open to join: who runs it, the time left, and what it asks. */
function ChallengeRow({ c, now, first }: { c: ChallengeSummary; now: number; first: boolean }) {
  const router = useRouter();
  const when = whenText(c, now);
  const line = `${c.rules.targetDays} qualifying days · ${c.rules.minMinutes}+ min a day`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${c.title}. ${c.organiser}. ${when}. ${line}`} onPress={() => router.push(`/challenges/${c.slug}`)} style={({ pressed }) => [styles.row, first ? null : styles.rule, { opacity: pressed ? 0.7 : 1 }]}>
      <IconWell icon="flag" tone="move" size={46} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={2} style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>
          {c.title}
        </Text>
        <Text numberOfLines={1} style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>
          {line}
        </Text>
        <Text numberOfLines={1} style={META}>
          {c.organiser} · {when}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} color={INK.subtle} />
    </Pressable>
  );
}

/**
 * Community challenges (from Challenges › Personalised): consistency
 * challenges anyone can join. Days count, not intensity, and every rule is
 * on the challenge's page before you join.
 */
export default function CommunityChallenges() {
  const router = useRouter();
  const now = useNow(60_000);
  const q = useChallenges();
  const list = q.data ?? [];
  const open = list.filter((c) => new Date(c.endsAt).getTime() > now);
  const joined = open.filter((c) => c.joined);
  const rest = open.filter((c) => !c.joined);

  return (
    <FrostPage title="Community challenges" fallback="/challenges" scene="challenges" contentStyle={{ gap: 32 }} onRefresh={() => q.refetch()}>
      <Enter>
        <View style={{ gap: 6, paddingHorizontal: 2 }}>
          <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.4, color: INK.hi }}>
            Show up with everyone
          </Text>
          <Text style={{ fontFamily: font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>The days you move count, not how hard. Every rule is shown before you join.</Text>
        </View>
      </Enter>

      {q.isLoading ? (
        <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading challenges" style={{ gap: 22 }}>
          <Skeleton height={210} radius={32} />
          <Skeleton width="40%" height={20} radius={8} />
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Skeleton width={46} height={46} radius={23} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="60%" height={16} radius={6} />
                <Skeleton width="42%" height={13} radius={6} />
              </View>
            </View>
          ))}
        </SkeletonOut>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load challenges" />
      ) : !open.length ? (
        <EmptyState icon="flag" title="No community challenges right now" body="New consistency challenges appear here when they open. You can start your own any time." action={{ label: 'Start my own', onPress: () => router.push('/challenges/new') }} />
      ) : (
        <>
          {joined.length ? (
            <View style={{ gap: 14 }}>
              {joined.map((c, i) => (
                <Enter key={c.id} index={i + 1}>
                  <JoinedCard c={c} now={now} hero={i === 0} />
                </Enter>
              ))}
            </View>
          ) : null}
          {rest.length ? (
            <Enter index={joined.length + 1}>
              <View style={{ gap: 6 }}>
                <SectionLabel title="Open to join" right={String(rest.length)} style={{ marginHorizontal: 2 }} />
                <View>
                  {rest.map((c, i) => (
                    <ChallengeRow key={c.id} c={c} now={now} first={i === 0} />
                  ))}
                </View>
              </View>
            </Enter>
          ) : null}
        </>
      )}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 88, paddingVertical: 14 },
  rule: { borderTopWidth: 1, borderTopColor: HAIRLINE },
});
