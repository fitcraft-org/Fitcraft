import type { ChallengesHub, Marathon, MarathonFormat, MyChallenge, Win } from '@fitcraft/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font } from '@fitcraft/ui-tokens';

import { Bar, HAIRLINE, INK, IconWell, META, Ring, closesText, marathonShare, paletteTone, type MarkTone } from '@/components/challenges/Parts';
import { GOAL_LOOK, MARATHON_LOOK, TIER_TEXT, progressLine, ringValue, shortDate } from '@/components/challenges/look';
import { PressCard } from '@/components/activity/Parts';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { CardFooter, CardHeader } from '@/components/frost/CardParts';
import { LiquidButton } from '@/components/frost/Liquid';
import { ACCENT, NeuSegment, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useChallengeSuggestions, useChallengesHub } from '@/features/challenges/queries';
import { useChallenges } from '@/features/community/queries';
import { useToday } from '@/features/me/queries';
import { usePacts } from '@/features/pacts/queries';
import { useNow } from '@/lib/useNow';

type Tab = 'marathons' | 'personal';

// ---------------------------------------------------------------- shared pieces

/**
 * The one thing to look at first: what it is, a ring with the number that
 * matters, and where it leads. The card stays neutral; the goal's colour is
 * only on its icon well and its ring.
 */
function Focus({ icon, tone, share, value, of, label, title, line, note, action, onPress }: { icon: IconName; tone: MarkTone; share: number; value: string; of: string; label: string; title: string; line: string; note?: string | null; action?: string; onPress: () => void }) {
  return (
    <PressCard onPress={onPress} label={`${label}. ${title}. ${line}${note ? `. ${note}` : ''}`} hint={action ?? 'Opens it'} radius={32} level="hero" style={styles.focus}>
      <CardHeader icon={icon} tone={paletteTone(tone)} title={label} titleLines={2} trailing={<Icon name="chevronRight" size={18} color={INK.subtle} />} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
        <Ring share={share} tone={tone} size={116} stroke={8}>
          <Text style={{ fontFamily: font.family.dot, fontSize: 34, lineHeight: 38, letterSpacing: -0.8, color: INK.hi, fontVariant: ['tabular-nums'] }}>{value}</Text>
          <Text style={styles.ringOf}>{of}</Text>
        </Ring>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={{ fontFamily: font.family.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.2, color: INK.hi }}>{title}</Text>
          <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 21, color: INK.body }}>{line}</Text>
          {note ? (
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
              <View style={{ marginTop: 2 }}>
                <Icon name="clock" size={14} color={INK.muted} />
              </View>
              <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 13, lineHeight: 18, color: INK.muted }}>{note}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {action ? <CardFooter label={action} /> : null}
    </PressCard>
  );
}

/** My Wins as one card to tap: the count in Sora and the latest badge by name. Only shown once there is a win. */
function WinsCard({ wins, onPress }: { wins: Win[]; onPress: () => void }) {
  const latest = wins[0];
  return (
    <PressCard onPress={onPress} label={`My Wins, ${wins.length}. Marathon History`} hint="Opens your badges" level="row" radius={24} style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
      <CardHeader
        icon="trophy"
        tone="reward"
        title="My Wins"
        // The badge by its own name: "TGIF Mission Marathon", not the full "… Challenge Winner" that would be cut off.
        meta={latest ? `Latest: ${latest.title.replace(/ Challenge Winner$/, '')}` : 'Badges and Marathon History'}
        trailing={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontFamily: font.family.metric, fontSize: 22, lineHeight: 27, color: INK.hi, fontVariant: ['tabular-nums'] }}>{wins.length}</Text>
            <Icon name="chevronRight" size={16} color={INK.subtle} />
          </View>
        }
      />
    </PressCard>
  );
}

// ---------------------------------------------------------------- marathons

/** One format, both ways in: Mission and Ambition as two rows of an open list. */
function FormatList({ format, editions, timeZone }: { format: MarathonFormat; editions: Marathon[]; timeZone: string }) {
  const router = useRouter();
  const look = MARATHON_LOOK[format];
  // The edition this list is about; the focus card above carries the closing time.
  const live = editions.find((e) => e.progress) ?? editions[0];
  const when = live?.progress?.kind === 'mandala' ? `Day ${live.progress.cycleDay} of ${live.progress.cycleDays}` : (editions.find((e) => e.edition)?.edition ?? (live ? closesText(live.endsAt, timeZone) : ''));
  return (
    <View style={{ gap: 6 }}>
      <SectionLabel title={look.label} right={when || undefined} style={{ marginHorizontal: 2 }} />
      <Text style={[styles.meta, { marginHorizontal: 2, marginTop: -4 }]}>{look.cadence}</Text>
      <View>
        {editions.map((m, i) => {
          const tier = TIER_TEXT[m.tier];
          const p = m.progress;
          const mine = m.joined && p ? (p.kind === 'tgif' ? `${p.accepted.toFixed(1)} / ${p.target} km` : `${p.qualifyingDays} / ${p.requiredDays} days`) : null;
          return (
            <Pressable
              key={m.id}
              accessibilityRole="button"
              accessibilityLabel={`${look.label.replace(' Marathon', '')} ${tier.name}. ${m.tier === 'ambition' ? `Paid, ${m.entryFee} FTC` : 'Free entry'}. ${m.joined ? 'You are in' : 'Open to join'}`}
              onPress={() => router.push(`/challenges/marathon/${m.id}`)}
              style={({ pressed }) => [styles.tierRow, i ? styles.rule : null, { opacity: pressed ? 0.7 : 1 }]}
            >
              <IconWell icon={m.tier === 'ambition' ? 'trophy' : look.icon} tone={m.joined ? look.tone : 'neutral'} size={46} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>{tier.name}</Text>
                <Text numberOfLines={1} style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>
                  {m.tier === 'ambition' ? `Paid · ${m.entryFee} FTC · ${m.entrants} in` : `Free entry · ${m.entrants} in`}
                </Text>
              </View>
              {mine ? (
                <View style={{ alignItems: 'flex-end', gap: 1 }}>
                  <Text style={{ fontFamily: font.family.metric, fontSize: 15, lineHeight: 20, color: INK.hi, fontVariant: ['tabular-nums'] }}>{mine}</Text>
                  <Text style={styles.meta}>You&apos;re in</Text>
                </View>
              ) : m.status !== 'ended' ? (
                <Text style={{ fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: ACCENT.ink }}>{m.tier === 'ambition' ? 'Review' : 'Join'}</Text>
              ) : (
                <Text style={styles.meta}>Ended</Text>
              )}
              <Icon name="chevronRight" size={16} color={INK.subtle} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Entry needs a Sneakers NFT. It matters before you're in a marathon: without
 * one it is the step to take first (Get one); with one it confirms you can
 * join. Once you're in a marathon it has done its job and is not shown.
 */
function Eligibility({ hub }: { hub: ChallengesHub }) {
  const router = useRouter();
  if (hub.hasSneaker && hub.marathons.some((m) => m.joined)) return null;
  if (hub.hasSneaker) {
    return (
      <View accessible accessibilityLabel="Your Sneakers NFT covers all four marathons" style={styles.eligible}>
        <Icon name="sneaker" size={18} color={TONE.reward.ink} />
        <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>Your Sneakers NFT covers all four marathons</Text>
        <Icon name="check" size={16} color={TONE.reward.ink} />
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="All four marathons need a Sneakers NFT. Get one in the Vault" onPress={() => router.push('/vault')} style={({ pressed }) => [styles.eligible, { opacity: pressed ? 0.7 : 1 }]}>
      <Icon name="sneaker" size={18} color={INK.muted} />
      <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>Entry needs a Sneakers NFT</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text style={{ fontFamily: font.family.semibold, fontSize: 14, lineHeight: 19, color: ACCENT.ink }}>Get one</Text>
        <Icon name="chevronRight" size={14} color={ACCENT.ink} />
      </View>
    </Pressable>
  );
}

function MarathonsPage({ hub, timeZone }: { hub: ChallengesHub; timeZone: string }) {
  const router = useRouter();
  const of = (f: MarathonFormat) => hub.marathons.filter((m) => m.format === f).sort((a, b) => Number(b.tier === 'mission') - Number(a.tier === 'mission'));
  const joined = hub.marathons.filter((m) => m.joined && m.status === 'live' && m.progress);
  const focus = joined.find((m) => m.progress?.kind === 'tgif' && m.progress.remaining > 0) ?? joined[0] ?? null;
  const p = focus?.progress ?? null;
  const eligibility = <Eligibility hub={hub} />;
  return (
    <View style={{ gap: 32 }}>
      <View style={{ gap: 14 }}>
        {focus && p ? (
          <Enter>
            <Focus
              icon={MARATHON_LOOK[focus.format].icon}
              tone={MARATHON_LOOK[focus.format].tone}
              share={marathonShare(p)}
              value={p.kind === 'tgif' ? p.accepted.toFixed(1) : String(p.qualifyingDays)}
              of={p.kind === 'tgif' ? `of ${p.target} km` : `of ${p.requiredDays} days`}
              label={`${MARATHON_LOOK[focus.format].label.replace(' Marathon', '')} ${TIER_TEXT[focus.tier].name} · you're in`}
              title={p.kind === 'tgif' ? closesText(p.closesAt, timeZone) : `Day ${p.cycleDay} of ${p.cycleDays}`}
              line={p.kind === 'tgif' ? `${p.remaining.toFixed(1)} km to go, run or walk` : p.today === 'qualified' ? 'Today already counts' : `Today counts after ${p.minMinutes} accepted minutes`}
              note={p.pending ? `${p.pending} ${p.pending === 1 ? 'session' : 'sessions'} waiting for verification` : null}
              onPress={() => router.push(`/challenges/marathon/${focus.id}`)}
            />
          </Enter>
        ) : null}
        {eligibility}
      </View>

      <Enter index={1}>
        <FormatList format="tgif" editions={of('tgif')} timeZone={timeZone} />
      </Enter>
      <Enter index={2}>
        <FormatList format="mandala" editions={of('mandala')} timeZone={timeZone} />
      </Enter>
      <Text style={styles.note}>Check the dates, activity target and eligibility before joining. For Ambition, review the fee, ranking and prize terms before you confirm.</Text>
    </View>
  );
}

// ---------------------------------------------------------------- personalised

/**
 * No active challenge: the next step as the hero, so it can be tapped. With a
 * suggestion from the member's own records it leads with that (what's next,
 * and why); otherwise it opens the goal templates. `first` when the member
 * has never had one.
 */
function StartHero({ first }: { first: boolean }) {
  const router = useRouter();
  const suggestions = useChallengeSuggestions();
  const top = suggestions.data?.[0];
  // Loading → loaded crossfades: the skeleton fades out as the card rises in (the card brings its own Enter).
  if (suggestions.isLoading)
    return (
      <SkeletonOut>
        <Skeleton height={196} radius={32} />
      </SkeletonOut>
    );
  if (top) {
    return (
      <Enter>
        <PressCard
          onPress={() => router.push({ pathname: '/challenges/new', params: { mode: 'suggested' } })}
          label={`Suggested for you: ${top.title}. ${top.reason}`}
          hint="Opens your suggestions to review and start"
          radius={32}
          level="hero"
          style={styles.focus}
        >
          <CardHeader icon={GOAL_LOOK[top.goal].icon} tone="calm" size="lg" title={first ? 'Your first challenge' : 'Your next challenge'} meta="Suggested from your records" metaIcon="sparkle" metaTone="calm" />
          <View style={{ gap: 6 }}>
            <Text style={{ fontFamily: font.family.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.2, color: INK.hi }}>{top.title}</Text>
            <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>{top.reason}</Text>
          </View>
          <CardFooter label="Review and start" />
        </PressCard>
      </Enter>
    );
  }
  return (
    <Enter>
      <PressCard onPress={() => router.push('/challenges/new')} label={`Set your ${first ? 'first' : 'next'} goal. Pick a template or write your own rule, solo or with friends`} hint="Opens the goal templates" radius={32} level="hero" style={styles.focus}>
        <CardHeader icon="target" size="lg" title={first ? 'Set your first goal' : 'Set your next goal'} meta="Solo or with friends" />
        <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>Pick a template like 25 push-ups or a daily walk, or write your own rule: the goal, the days and what counts as a win.</Text>
        <CardFooter label="Choose a goal" />
      </PressCard>
    </Enter>
  );
}

/** One row of an open list that goes somewhere: a neutral icon well, title, one line, chevron. */
function LinkRow({ icon, title, line, label, onPress, first }: { icon: IconName; title: string; line: string; label?: string; onPress: () => void; first?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? `${title}. ${line}`} onPress={onPress} style={({ pressed }) => [styles.winsRow, first ? null : styles.rule, { opacity: pressed ? 0.7 : 1 }]}>
      <IconWell icon={icon} tone="neutral" size={46} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>
          {title}
        </Text>
        <Text numberOfLines={2} style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>
          {line}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} color={INK.subtle} />
    </Pressable>
  );
}

/**
 * Doing it with others: your pact (or starting one), and the community's
 * consistency challenges only when there is one to see: the one you're in
 * with your days, or how many are open now.
 */
function Together() {
  const router = useRouter();
  const now = useNow(60_000);
  const pacts = usePacts();
  const community = useChallenges();
  const pact = pacts.data?.[0];
  const more = (pacts.data?.length ?? 0) - 1;
  const live = (community.data ?? []).filter((c) => new Date(c.endsAt).getTime() > now);
  const mine = live.find((c) => c.joined);
  const open = live.filter((c) => !c.joined);
  const days = mine ? `${mine.progress?.qualifyingDays ?? 0} of ${mine.progress?.targetDays ?? mine.rules.targetDays} qualifying days` : '';
  return (
    <View style={{ gap: 6 }}>
      <SectionLabel title="Together" style={{ marginHorizontal: 2 }} />
      <View>
        {pact ? (
          <LinkRow
            first
            icon="handshake"
            title={`Your pact · ${pact.name}`}
            line={`${pact.streakWeeks} ${pact.streakWeeks === 1 ? 'week' : 'weeks'} in a row · ${pact.metThisWeek} of ${pact.memberCount} made it this week${more > 0 ? ` · ${more} more ${more === 1 ? 'pact' : 'pacts'}` : ''}`}
            onPress={() => router.push('/pacts')}
          />
        ) : (
          <LinkRow first icon="handshake" title="Start a pact with friends" line="A weekly goal and one shared streak, for 2 to 5 people" onPress={() => router.push('/pacts')} />
        )}
        {mine ? (
          <LinkRow
            icon="flag"
            title={`Community · ${mine.title}`}
            line={`You're in · ${days}${open.length ? ` · ${open.length} more open` : ''}`}
            label={`Community challenge ${mine.title}. You're in, ${days}${open.length ? `. ${open.length} more open to join` : ''}`}
            onPress={() => router.push('/challenges/community')}
          />
        ) : open.length ? (
          <LinkRow
            icon="flag"
            title={`${open.length} community ${open.length === 1 ? 'challenge' : 'challenges'} open`}
            line={`${open[0]!.title} · ${open[0]!.rules.targetDays} days, ${open[0]!.rules.minMinutes}+ min a day`}
            onPress={() => router.push('/challenges/community')}
          />
        ) : null}
      </View>
    </View>
  );
}

function PersonalPage({ hub }: { hub: ChallengesHub }) {
  const router = useRouter();
  const active = hub.personal.filter((r) => r.state === 'active');
  const focus = active.find((r) => r.logLabel) ?? active[0] ?? null;
  const rest = hub.personal.filter((r) => r !== focus);
  const open = (r: MyChallenge, log?: boolean) => router.push({ pathname: '/challenges/my/[id]', params: { id: r.id, ...(log ? { log: '1' } : {}) } });
  const ring = focus ? ringValue(focus.progress, focus.challenge.unit) : null;
  return (
    <View style={{ gap: 32 }}>
      {focus && ring ? (
        <Enter>
          <Focus
            icon={GOAL_LOOK[focus.challenge.goal].icon}
            tone={GOAL_LOOK[focus.challenge.goal].tone}
            share={focus.progress.share}
            value={ring.value}
            of={ring.of}
            label={`${focus.challenge.title}${focus.withFriends ? ' · with friends' : ''}`}
            title={ring.title}
            line={`${ring.line} · until ${shortDate(focus.endDate)}`}
            action={focus.logLabel ?? 'Open'}
            onPress={() => open(focus, !!focus.logLabel)}
          />
        </Enter>
      ) : (
        <StartHero first={!hub.personal.length} />
      )}

      {rest.length ? (
        <Enter index={1}>
          <View style={{ gap: 6 }}>
            <SectionLabel title="Your challenges" right={String(rest.length)} style={{ marginHorizontal: 2 }} />
            <View>
              {rest.map((r, i) => {
                const look = GOAL_LOOK[r.challenge.goal];
                const won = r.state === 'won';
                return (
                  <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={`${r.challenge.title}. ${won ? 'Won. ' : ''}${progressLine(r.progress, r.challenge.unit)}`} onPress={() => open(r)} style={({ pressed }) => [styles.runRow, i ? styles.rule : null, { opacity: pressed ? 0.7 : 1 }]}>
                    <IconWell icon={won ? 'trophy' : look.icon} tone={won ? 'reward' : look.tone} size={46} />
                    <View style={{ flex: 1, gap: 7 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                        <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>
                          {r.challenge.title}
                        </Text>
                        <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 18, color: INK.muted, fontVariant: ['tabular-nums'] }}>{won ? 'Won' : `${Math.round(r.progress.share * 100)}%`}</Text>
                      </View>
                      <Bar share={r.progress.share} tone={won ? 'reward' : look.tone} />
                      <Text numberOfLines={1} style={{ fontFamily: font.family.regular, fontSize: 13, lineHeight: 18, color: INK.muted }}>
                        {progressLine(r.progress, r.challenge.unit)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Enter>
      ) : null}

      <Enter index={2}>
        <Together />
      </Enter>
    </View>
  );
}

// ---------------------------------------------------------------- screen

/**
 * Challenges: two ways to take part, one focus at a time. Marathons show the
 * edition you're in first, then each format with its Mission and Ambition as
 * an open list. Personalised shows your top challenge with its next action
 * and the rest as a list; with none yet, the first step is the hero. The +
 * starts a new one (template, your own or suggested). Surfaces and text stay
 * neutral: a goal's colour marks only its icon well and progress, and sage
 * marks wins. My Wins appears once there is a win.
 */
export default function Challenges() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { timeZone } = useToday();
  const q = useChallengesHub();
  const hub = q.data;
  const [tab, setTab] = useState<Tab | null>(null);
  const shown: Tab = tab ?? (hub && !hub.marathons.some((m) => m.joined) && hub.personal.length ? 'personal' : 'marathons');

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('challenges') }}>
      <Canvas scene="challenges" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + 18, paddingHorizontal: 20, paddingBottom: 150, gap: 32 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={ACCENT.ink} progressViewOffset={insets.top} />}
      >
        <View style={{ gap: 20 }}>
          <View style={styles.header}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text accessibilityRole="header" style={{ fontFamily: font.family.serif, fontSize: 32, lineHeight: 38, letterSpacing: -0.6, color: INK.hi }}>
                Challenges
              </Text>
              <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 21, color: INK.muted }}>{shown === 'marathons' ? 'Scheduled events with the community.' : 'Your goal, your schedule, your rule.'}</Text>
            </View>
            <LiquidButton size={44} icon="plus" accessibilityLabel="Start a personalised challenge" onPress={() => router.push('/challenges/new')} />
          </View>

          <NeuSegment
            accessibilityLabel="Two ways to take part"
            options={[
              { key: 'marathons', label: 'Marathons' },
              { key: 'personal', label: 'Personalised' },
            ]}
            value={shown}
            onChange={setTab}
            height={46}
          />
        </View>

        {q.isLoading ? (
          <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading challenges" style={{ gap: 32 }}>
            <Skeleton height={236} radius={32} />
            <View style={{ gap: 18 }}>
              <Skeleton width="46%" height={20} radius={8} />
              {[0, 1].map((i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <Skeleton width={46} height={46} radius={23} />
                  <View style={{ flex: 1, gap: 8 }}>
                    <Skeleton width="50%" height={15} radius={6} />
                    <Skeleton width="68%" height={13} radius={6} />
                  </View>
                </View>
              ))}
            </View>
          </SkeletonOut>
        ) : q.isError || !hub ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load challenges" />
        ) : (
          <>
            {shown === 'marathons' ? <MarathonsPage hub={hub} timeZone={timeZone} /> : <PersonalPage hub={hub} />}
            {hub.wins.length ? <WinsCard wins={hub.wins} onPress={() => router.push('/challenges/wins')} /> : null}
          </>
        )}
      </ScrollView>
      <LinearGradient pointerEvents="none" colors={[canvasFade('challenges', 0.9), canvasFade('challenges', 0)]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 16 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 2 },
  meta: META,
  ringOf: { fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: '#A9B6C6' },
  focus: { padding: 22, gap: 18 },
  eligible: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 2 },
  tierRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 },
  note: { paddingHorizontal: 2, fontFamily: font.family.regular, fontSize: 13, lineHeight: 19, color: '#8B97A8' },
  runRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 88, paddingVertical: 14 },
  rule: { borderTopWidth: 1, borderTopColor: HAIRLINE },
  winsRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 },
});
