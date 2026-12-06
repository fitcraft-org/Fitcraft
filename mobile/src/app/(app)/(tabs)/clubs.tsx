import type { ClubCard, ClubKind, ClubsDiscover, ClubsHome, ProgramFocus } from '@fitcraft/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font } from '@fitcraft/ui-tokens';

import { PressCard } from '@/components/activity/Parts';
import { INK, IconWell, PageSkeleton, Ring } from '@/components/challenges/Parts';
import { CircleRow, ClubRow, Group, OrganiserLine, SessionRow, clubStyles } from '@/components/clubs/Parts';
import { KIND_LOOK, cohortLine, plural } from '@/components/clubs/look';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { CARD_HAIRLINE, CardFooter, CardHeader } from '@/components/frost/CardParts';
import { LiquidButton } from '@/components/frost/Liquid';
import { ACCENT, GlassCard, NeuButton, NeuSegment, TONE } from '@/components/frost/Matte';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Icon } from '@/components/Icon';
import { EmptyState, Enter, ErrorState, Text } from '@/components/ui';
import { useClubsDiscover, useClubsHome, useJoinClubDiscussion } from '@/features/clubs/queries';
import { useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useNow } from '@/lib/useNow';

type Tab = 'mine' | 'discover';
type Filter = 'all' | ClubKind;

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'community', label: 'Community' },
  { key: 'expert', label: 'Expert-led' },
  { key: 'transformation', label: '40-day' },
];

// ---------------------------------------------------------------- my clubs

/** The program that needs you next: the day, the next check-in, and "Continue my program". */
function FocusCard({ focus }: { focus: ProgramFocus }) {
  const router = useRouter();
  const before = focus.startsInDays != null && focus.startsInDays > 0;
  const cp = focus.checkpoint;
  const title = before ? `Starts in ${plural(focus.startsInDays!, 'day')}` : `Day ${focus.dayIndex} of ${focus.durationDays}`;
  const line = before
    ? 'Set your baseline before Day 1'
    : focus.nextTask
      ? `Next check-in: ${focus.nextTask.title}${focus.nextTask.targetMinutes ? ` · ${focus.nextTask.targetMinutes} min` : ''}`
      : 'Today’s check-ins are done';
  const note = cp ? (cp.state === 'open' ? `Day ${cp.day} · ${cp.title} is open` : `Day ${cp.day} · ${cp.title} in ${plural(cp.inDays, 'day')}`) : null;
  const open = () =>
    focus.continueTo.kind === 'checkpoint'
      ? router.push({ pathname: '/enrolment/[id]/checkpoint/[day]', params: { id: focus.enrolmentId, day: String(focus.continueTo.day) } })
      : router.push({ pathname: '/enrolment/[id]', params: { id: focus.enrolmentId } });
  return (
    <PressCard onPress={open} label={`${focus.club.name}. ${title}. ${line}. ${note ?? ''}`} hint="Continue my program" radius={32} tone="move" level="hero" style={styles.focus}>
      <CardHeader icon={KIND_LOOK[focus.club.kind].icon} tone="move" title={focus.club.name} meta={before ? 'Your program · not started yet' : 'Your program'} trailing={<Icon name="chevronRight" size={18} color={INK.subtle} />} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
        <Ring share={before ? 0 : focus.dayIndex / Math.max(1, focus.durationDays)} tone="move" size={116} stroke={8}>
          <Text style={styles.ringValue}>{before ? focus.startsInDays : focus.dayIndex}</Text>
          <Text style={styles.ringOf}>{before ? 'days to go' : `of ${focus.durationDays}`}</Text>
        </Ring>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={{ fontFamily: font.family.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.2, color: INK.hi }}>{title}</Text>
          <Text style={[clubStyles.body, { fontSize: 15, lineHeight: 21, color: INK.body }]}>{line}</Text>
          {note ? (
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
              <View style={{ marginTop: 2 }}>
                <Icon name={cp?.state === 'open' ? 'flag' : 'clock'} size={14} color={cp?.state === 'open' ? TONE.move.ink : INK.muted} />
              </View>
              <Text style={[clubStyles.small, { flex: 1, color: cp?.state === 'open' ? INK.body : INK.muted }]}>{note}</Text>
            </View>
          ) : null}
        </View>
      </View>
      <CardFooter label="Continue my program" tone="move" />
    </PressCard>
  );
}

function MinePage({ home, timeZone, now, onDiscover }: { home: ClubsHome; timeZone: string; now: number; onDiscover: () => void }) {
  const router = useRouter();
  const empty = !home.clubs.length && !home.circles.length;
  return (
    <View style={{ gap: 32 }}>
      {home.focus ? (
        <Enter>
          <FocusCard focus={home.focus} />
        </Enter>
      ) : null}

      {empty ? (
        <GlassCard radius={32} tone={home.focus ? undefined : 'social'} style={{ padding: 22, gap: 12 }}>
          <IconWell icon="users" tone="social" size={46} />
          <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.2, color: INK.hi }}>
            Find your club
          </Text>
          <Text style={[clubStyles.body, { color: INK.body }]}>Walk, run or train with people who share your goal: free community clubs, expert-led programs and 40-day cohorts.</Text>
          <NeuButton label="Discover clubs" icon="compass" wellIcon onPress={onDiscover} height={54} style={{ marginTop: 6 }} />
        </GlassCard>
      ) : null}

      {home.clubs.length ? (
        <Enter index={1}>
          <Group title="Your clubs" right={String(home.clubs.length)}>
            {home.clubs.map((r, i) => (
              <ClubRow key={r.club.id} club={r.club} status={r.status} first={i === 0} />
            ))}
          </Group>
        </Enter>
      ) : null}

      {home.circles.length ? (
        <Enter index={2}>
          <Group title="Your Circles" right={home.requestsToReview ? <Text style={[clubStyles.meta, { color: INK.body }]}>{home.requestsToReview} to review</Text> : undefined}>
            {home.circles.map((r, i) => (
              <CircleRow key={r.circle.id} circle={r.circle} status={r.status} first={i === 0} showClub />
            ))}
          </Group>
        </Enter>
      ) : null}

      {home.sessions.length ? (
        <Enter index={3}>
          <Group title="Next for you">
            {home.sessions.map((s, i) => (
              <SessionRow key={s.id} session={s} timeZone={timeZone} now={now} first={i === 0} />
            ))}
          </Group>
        </Enter>
      ) : null}

      {home.expert ? (
        // For members who are also experts: one card to tap, apart from their own clubs.
        <PressCard level="row" radius={24} label={`Expert review${home.expert.demo ? ', demo' : ''}. ${plural(home.expert.notesDue, 'note')} due`} hint="Opens your members" onPress={() => router.push('/clubs/expert')} style={styles.linkCard}>
          <CardHeader
            icon="award"
            tone="social"
            title="Expert review"
            meta={`${home.expert.demo ? 'Demo · ' : ''}${plural(home.expert.clubs, 'club')} · ${home.expert.notesDue ? `${plural(home.expert.notesDue, 'note')} due` : 'all notes written'}`}
            trailing={<Icon name="chevronRight" size={16} color={INK.subtle} />}
          />
        </PressCard>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- discover

/** The 40-day club: focus, expert, cohort start and what members track, with both ways in (slide 2). */
function FeaturedCard({ club }: { club: ClubCard }) {
  const router = useRouter();
  const join = useJoinClubDiscussion(club.slug);
  const look = KIND_LOOK[club.kind];
  return (
    <GlassCard radius={32} tone="social" level="hero" style={{ padding: 22, gap: 18 }}>
      <CardHeader size="lg" header icon={look.icon} tone="social" title={club.name} titleLines={2} meta={`${club.sample ? 'Sample · ' : ''}Featured club`} />
      <Text style={[clubStyles.body, { color: INK.body }]}>{club.goal}</Text>
      <OrganiserLine organiser={club.organiser} />
      <View>
        <View style={[styles.fact, styles.cardRule]}>
          <Icon name="calendar" size={16} color={INK.muted} />
          <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.muted }]}>Next cohort</Text>
          <Text style={styles.factValue}>{club.nextCohort ? cohortLine(club.nextCohort) : 'Dates soon'}</Text>
        </View>
        {club.tracks.length ? (
          <View style={[styles.fact, styles.cardRule]}>
            <Icon name="list" size={16} color={INK.muted} />
            <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.muted }]}>You track</Text>
            <Text numberOfLines={2} style={[styles.factValue, { flexShrink: 1, textAlign: 'right', maxWidth: '62%' }]}>
              {club.tracks.join(' · ')}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ gap: 6 }}>
        <NeuButton label="View 40-day program" icon="target" wellIcon height={54} onPress={() => router.push({ pathname: '/clubs/program/[slug]', params: { slug: club.slug } })} />
        <CardFooter
          label={club.joined ? 'Open discussion' : join.isPending ? 'Joining…' : 'Join discussion · free'}
          icon="chat"
          style={{ borderTopWidth: 0, paddingTop: 0 }}
          onPress={() => {
            if (join.isPending) return;
            if (club.joined) return router.push({ pathname: '/clubs/[slug]', params: { slug: club.slug } });
            join.mutate(undefined, {
              onSuccess: () => router.push({ pathname: '/clubs/[slug]', params: { slug: club.slug } }),
              onError: (e) => Alert.alert('Couldn’t join', errorMessage(e)),
            });
          }}
        />
      </View>
    </GlassCard>
  );
}

function FilterRow({ value, onChange }: { value: Filter; onChange: (f: Filter) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="tablist" accessibilityLabel="Club type">
      {FILTERS.map((f) => {
        const on = f.key === value;
        const label = (
          <Text numberOfLines={1} style={{ fontFamily: on ? font.family.semibold : font.family.regular, fontSize: 14, lineHeight: 19, color: on ? INK.hi : INK.muted }}>
            {f.label}
          </Text>
        );
        return (
          <Pressable key={f.key} accessibilityRole="tab" accessibilityLabel={f.label} accessibilityState={{ selected: on }} onPress={() => onChange(f.key)} style={{ flexGrow: 1 }}>
            {on ? (
              <SoftRaised radius={22} style={styles.chip}>
                {label}
              </SoftRaised>
            ) : (
              <SoftWell radius={22} style={styles.chip}>
                {label}
              </SoftWell>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The experts directory: trainers, teachers and dieticians whose credentials FitCraft checked. */
function ExpertsRow() {
  const router = useRouter();
  return (
    <PressCard level="row" radius={24} label="Verified experts. Trainers, yoga teachers and dieticians, checked by FitCraft" hint="Opens the experts list" onPress={() => router.push('/experts')} style={styles.linkCard}>
      <CardHeader icon="shield" tone="social" title="Verified experts" meta="Trainers, yoga teachers and dieticians" trailing={<Icon name="chevronRight" size={16} color={INK.subtle} />} />
    </PressCard>
  );
}

function DiscoverPage({ data, premium, timeZone, now }: { data: ClubsDiscover; premium: boolean; timeZone: string; now: number }) {
  const [filter, setFilter] = useState<Filter>('all');
  const featured = data.featured && (filter === 'all' || filter === 'transformation') ? data.featured : null;
  const clubs = data.clubs.filter((c) => filter === 'all' || c.kind === filter);
  return (
    <View style={{ gap: 32 }}>
      <View style={{ gap: 20 }}>
        <FilterRow value={filter} onChange={setFilter} />
        {featured ? (
          <Enter>
            <FeaturedCard club={featured} />
          </Enter>
        ) : null}
      </View>
      {clubs.length ? (
        <Enter index={1}>
          <Group title={filter === 'all' ? 'Clubs' : FILTERS.find((f) => f.key === filter)!.label} right={String(clubs.length)}>
            {clubs.map((c, i) => (
              <ClubRow key={c.id} club={c} first={i === 0} />
            ))}
          </Group>
        </Enter>
      ) : !featured ? (
        <EmptyState icon="users" title="No clubs of this type yet" body="New clubs are added by FitCraft and verified experts." action={{ label: 'Show all clubs', onPress: () => setFilter('all') }} />
      ) : null}
      {data.sessions.length && filter === 'all' ? (
        <Enter index={2}>
          <Group title="Upcoming expert sessions">
            {data.sessions.map((s, i) => (
              <SessionRow key={s.id} session={s} timeZone={timeZone} now={now} first={i === 0} />
            ))}
          </Group>
        </Enter>
      ) : null}
      {filter === 'all' || filter === 'expert' ? (
        <Enter index={3}>
          <ExpertsRow />
        </Enter>
      ) : null}
      {!premium ? <Text style={clubStyles.note}>Community clubs are free. Expert-led clubs, 40-day cohorts and premium sessions use Premium (demo), with no payment.</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------- screen

/**
 * Clubs (slide 2): new members start on Discover, returning members on My
 * Clubs. My Clubs leads with the program that needs you next, then your clubs,
 * Circles and next sessions as quiet groups. Discover offers one filter row,
 * the 40-day cohort, every club with its organiser and access, and upcoming
 * expert sessions.
 */
export default function Clubs() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { timeZone } = useToday();
  const now = useNow(60_000);
  const home = useClubsHome();
  const discover = useClubsDiscover();
  const [tab, setTab] = useState<Tab | null>(null);
  const shown: Tab = tab ?? home.data?.landing ?? 'discover';
  const q = shown === 'mine' ? home : discover;

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('clubs') }}>
      <Canvas scene="clubs" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + 18, paddingHorizontal: 20, paddingBottom: 150, gap: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={home.isRefetching || discover.isRefetching}
            onRefresh={() => {
              void home.refetch();
              void discover.refetch();
            }}
            tintColor={ACCENT.ink}
            progressViewOffset={insets.top}
          />
        }
      >
        <View style={{ gap: 20 }}>
          <View style={styles.header}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text accessibilityRole="header" style={{ fontFamily: font.family.serif, fontSize: 32, lineHeight: 38, letterSpacing: -0.6, color: INK.hi }}>
                Clubs
              </Text>
              <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 21, color: INK.muted }}>{shown === 'mine' ? 'Your clubs, Circles and program.' : 'Find people who share your goal.'}</Text>
            </View>
            {home.data?.canCreateClub ? <LiquidButton size={44} icon="plus" accessibilityLabel="Create a club" onPress={() => router.push('/clubs/new')} /> : null}
          </View>

          <NeuSegment
            accessibilityLabel="My Clubs or Discover"
            options={[
              { key: 'mine', label: 'My Clubs' },
              { key: 'discover', label: 'Discover' },
            ]}
            value={shown}
            onChange={setTab}
            height={46}
          />
        </View>

        {q.isLoading || (shown === 'mine' && !home.data && !home.isError) ? (
          <PageSkeleton hero={236} />
        ) : shown === 'mine' ? (
          home.data ? (
            <MinePage home={home.data} timeZone={timeZone} now={now} onDiscover={() => setTab('discover')} />
          ) : (
            <ErrorState error={home.error} onRetry={() => void home.refetch()} title="Couldn't load your clubs" />
          )
        ) : discover.data ? (
          <DiscoverPage data={discover.data} premium={!!home.data?.premium.active} timeZone={timeZone} now={now} />
        ) : (
          <ErrorState error={discover.error} onRetry={() => void discover.refetch()} title="Couldn't load clubs" />
        )}
      </ScrollView>
      <LinearGradient pointerEvents="none" colors={[canvasFade('clubs', 0.9), canvasFade('clubs', 0)]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 16 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 2 },
  focus: { padding: 22, gap: 18 },
  linkCard: { paddingVertical: 14, paddingHorizontal: 16 },
  ringValue: { fontFamily: font.family.dot, fontSize: 34, lineHeight: 38, letterSpacing: -0.8, color: INK.hi, fontVariant: ['tabular-nums'] },
  ringOf: { fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: '#A9B6C6' },
  chip: { height: 44, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 10 },
  cardRule: { borderTopWidth: 1, borderTopColor: CARD_HAIRLINE },
  factValue: { fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: INK.hi },
});
