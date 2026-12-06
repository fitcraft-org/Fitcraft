import type { ClubDetail } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, PageSkeleton } from '@/components/challenges/Parts';
import { Bullet, CircleRow, Group, OrganiserLine, SessionRow, Steps, Tag, clubStyles } from '@/components/clubs/Parts';
import { PremiumSheet } from '@/components/clubs/PremiumSheet';
import { CreateCircleSheet, EnrolSheet } from '@/components/clubs/Sheets';
import { ACCESS_TEXT, KIND_LOOK, cohortLine, plural } from '@/components/clubs/look';
import { PressCard } from '@/components/activity/Parts';
import { CARD_HAIRLINE, CardChip, CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton, NeuSegment } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { PostCard } from '@/components/PostCard';
import { AvatarStack, EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useClubDetail, useJoinClubDiscussion, useLeaveClubDiscussion } from '@/features/clubs/queries';
import { useMe, useToday } from '@/features/me/queries';
import { flattenPages, useClubPosts } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { useNow } from '@/lib/useNow';

type Section = 'about' | 'discussion' | 'circles';

/** Who it is for, what is included and how to join, as open sections (slide 2). */
function About({ club, timeZone, now }: { club: ClubDetail; timeZone: string; now: number }) {
  const router = useRouter();
  return (
    <View style={{ gap: 32 }}>
      {club.description ? <Text style={[clubStyles.body, { fontSize: 16, lineHeight: 24, color: INK.body, marginHorizontal: 2 }]}>{club.description}</Text> : null}
      <View style={{ gap: 14 }}>
        <SectionLabel title="Who it’s for" style={{ marginHorizontal: 2 }} />
        <Text style={[clubStyles.body, { color: INK.body, marginHorizontal: 2 }]}>{club.forWho}</Text>
      </View>
      <View style={{ gap: 14 }}>
        <SectionLabel title="What’s included" style={{ marginHorizontal: 2 }} />
        <View style={{ gap: 12, marginHorizontal: 2 }}>
          {club.includes.map((i) => (
            <Bullet key={i} text={i} tone="social" />
          ))}
        </View>
      </View>
      <View style={{ gap: 14 }}>
        <SectionLabel title="How to join" style={{ marginHorizontal: 2 }} />
        <View style={{ marginHorizontal: 2 }}>
          <Steps steps={club.howToJoin} />
        </View>
      </View>

      {club.program && club.kind !== 'community' ? (
        <PressCard level="row" radius={24} label={`View the program: ${club.program.title}`} hint="Opens the program" onPress={() => router.push({ pathname: '/clubs/program/[slug]', params: { slug: club.slug } })} style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
          <CardHeader
            icon="target"
            tone="move"
            title={`Program · ${club.program.title}`}
            meta={`${club.program.durationDays} days${club.nextCohort ? ` · ${cohortLine(club.nextCohort)}` : ''}`}
            trailing={<Icon name="chevronRight" size={16} color={INK.subtle} />}
          />
        </PressCard>
      ) : null}

      {club.sessions.length ? (
        <Group title="Session schedule">
          {club.sessions.map((s, i) => (
            <SessionRow key={s.id} session={s} timeZone={timeZone} now={now} first={i === 0} />
          ))}
        </Group>
      ) : null}
    </View>
  );
}

function Discussion({ club }: { club: ClubDetail }) {
  const router = useRouter();
  const posts = useClubPosts(club.slug);
  const list = flattenPages(posts.data);
  return (
    <View style={{ gap: 20 }}>
      {club.member ? (
        <NeuButton
          label="Post a check-in"
          icon="compose"
          height={52}
          onPress={() => router.push({ pathname: '/post/compose', params: { linkedType: 'club', linkedId: club.id } })}
        />
      ) : (
        <View style={styles.notice}>
          <Icon name="chat" size={16} color={INK.muted} />
          <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 20, color: INK.muted }]}>Anyone can read. Join the club to post check-ins and encourage others.</Text>
        </View>
      )}
      {posts.isLoading ? (
        <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading posts" style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Skeleton width={40} height={40} radius={20} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton width="45%" height={14} radius={6} />
              <Skeleton width="28%" height={13} radius={6} />
            </View>
          </View>
          <Skeleton height={15} radius={6} />
          <Skeleton width="80%" height={15} radius={6} />
          <Skeleton height={180} radius={22} />
        </SkeletonOut>
      ) : posts.isError ? (
        <ErrorState error={posts.error} onRetry={() => void posts.refetch()} />
      ) : list.length ? (
        <>
          {list.map((p, i) => (
            <Enter key={p.id} index={Math.min(i, 9)}>
              <PostCard post={p} />
            </Enter>
          ))}
          {posts.hasNextPage ? <NeuButton label={posts.isFetchingNextPage ? 'Loading…' : 'Load more'} height={48} disabled={posts.isFetchingNextPage} onPress={() => void posts.fetchNextPage()} /> : null}
        </>
      ) : (
        <EmptyState
          icon="chat"
          title="No posts yet"
          body="Check-ins and encouragement from members show here."
          action={club.member ? { label: 'Post the first check-in', onPress: () => router.push({ pathname: '/post/compose', params: { linkedType: 'club', linkedId: club.id } }) } : undefined}
        />
      )}
    </View>
  );
}

function Circles({ club, onCreate }: { club: ClubDetail; onCreate: () => void }) {
  return (
    <View style={{ gap: 20 }}>
      <Text style={[clubStyles.note, { fontSize: 14, lineHeight: 20 }]}>Invite-only groups of 10 to 20 inside this club, with private check-ins and a group chat. The organiser approves each request.</Text>
      {club.circles.length ? (
        <Group>
          {club.circles.map((c, i) => (
            <CircleRow key={c.id} circle={c} first={i === 0} />
          ))}
        </Group>
      ) : (
        <EmptyState icon="handshake" title="No Circles yet" body="Start one for the people you walk, run or train with." action={club.member ? { label: 'Create a Circle', onPress: onCreate } : undefined} />
      )}
      {club.member ? (
        club.circles.length ? (
          <NeuButton label="Create a Circle" icon="plus" height={52} onPress={onCreate} />
        ) : null
      ) : (
        <Text style={[clubStyles.small, { textAlign: 'center' }]}>Join the club to create or join a Circle.</Text>
      )}
    </View>
  );
}

/**
 * A club page: the header says what kind of club it is and who runs it; the
 * one main action changes with the type (Join club, Enrol, or Join discussion
 * with View 40-day program); then at most three sections.
 */
export default function ClubScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { timeZone } = useToday();
  const now = useNow(60_000);
  const me = useMe().data;
  const q = useClubDetail(slug);
  const join = useJoinClubDiscussion(slug);
  const leave = useLeaveClubDiscussion(slug);
  const [section, setSection] = useState<Section | null>(null);
  const [sheet, setSheet] = useState<'premium' | 'enrol' | 'circle' | null>(null);
  const c = q.data;

  if (!c) {
    return (
      <FrostPage scene="clubs" title="Club" titleIcon="users" fallback="/clubs">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't open this club" /> : <PageSkeleton hero={320} />}
      </FrostPage>
    );
  }

  const look = KIND_LOOK[c.kind];
  const shown: Section = section ?? (c.member || c.enrolment ? 'discussion' : 'about');
  const premium = !!me?.premium.active;
  const startEnrol = () => setSheet(premium ? 'enrol' : 'premium');
  const joinFree = () => join.mutate(undefined, { onError: (e) => Alert.alert('Couldn’t join', errorMessage(e)) });
  const openProgram = () => c.enrolment && router.push({ pathname: '/enrolment/[id]', params: { id: c.enrolment.id } });
  const programLine = c.enrolment ? (c.enrolment.startsInDays && c.enrolment.startsInDays > 0 ? `Starts in ${plural(c.enrolment.startsInDays, 'day')}` : `Day ${c.enrolment.dayIndex} of ${c.enrolment.durationDays}`) : null;

  const action = c.isPreview ? (
    <View style={styles.notice}>
      <Icon name="clock" size={16} color={INK.muted} />
      <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 20, color: INK.muted }]}>This club opens soon. It’s here so you can see what’s coming.</Text>
    </View>
  ) : c.enrolment ? (
    <NeuButton label={`Open my program · ${programLine}`} icon="target" wellIcon height={56} onPress={openProgram} />
  ) : c.kind === 'community' ? (
    c.member ? null : <NeuButton label={join.isPending ? 'Joining…' : 'Join club · free'} icon="userPlus" wellIcon height={56} disabled={join.isPending} onPress={joinFree} />
  ) : c.kind === 'expert' ? (
    <NeuButton label="Enrol · Premium" icon="award" wellIcon height={56} onPress={startEnrol} />
  ) : (
    <View style={{ gap: 10 }}>
      {c.member ? null : <NeuButton label={join.isPending ? 'Joining…' : 'Join discussion · free'} icon="chat" height={50} disabled={join.isPending} onPress={joinFree} />}
      <NeuButton label="View 40-day program" icon="target" wellIcon height={56} onPress={() => router.push({ pathname: '/clubs/program/[slug]', params: { slug: c.slug } })} />
    </View>
  );

  return (
    <FrostPage
      scene="clubs"
      title={look.label}
      titleIcon={look.icon}
      fallback="/clubs"
      contentStyle={{ gap: 24 }}
      onRefresh={() => q.refetch()}
      right={
        c.member ? (
          <LiquidButton
            size={44}
            icon="more"
            accessibilityLabel="Club options"
            onPress={() =>
              Alert.alert(c.name, undefined, [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Leave club',
                  style: 'destructive',
                  onPress: () => leave.mutate(undefined, { onSuccess: () => router.back(), onError: (e) => Alert.alert('Couldn’t leave', errorMessage(e)) }),
                },
              ])
            }
          />
        ) : undefined
      }
    >
      <Enter>
        <GlassCard radius={32} tone="social" level="hero" blur={false} style={{ overflow: 'hidden' }}>
          {c.coverUrl ? (
            <View style={{ height: 150 }}>
              <Image source={{ uri: c.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
              <LinearGradient colors={['rgba(21,27,41,0)', 'rgba(21,27,41,0.62)', 'rgba(21,27,41,1)']} locations={[0.3, 0.8, 1]} style={StyleSheet.absoluteFill} />
            </View>
          ) : null}
          <View style={{ paddingHorizontal: 22, paddingBottom: 22, paddingTop: c.coverUrl ? 6 : 22, gap: 16 }}>
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <CardChip label={c.kind === 'transformation' ? '40-day transformation' : look.label} icon={look.icon} tone="social" />
                {c.city ? <CardChip label={c.city} icon="pin" /> : null}
                {c.sample ? <Tag label="Sample" /> : null}
              </View>
              <View style={{ gap: 6 }}>
                <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: INK.hi }}>
                  {c.name}
                </Text>
                <Text style={[clubStyles.body, { color: INK.body }]}>{c.goal}</Text>
              </View>
            </View>
            <OrganiserLine organiser={c.organiser} />
            <View style={styles.facts}>
              {c.faces.length ? <AvatarStack people={c.faces} size={28} max={3} extra={Math.max(0, c.memberCount - Math.min(3, c.faces.length))} /> : <Icon name="users" size={16} color={INK.muted} />}
              <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 19, color: INK.body }]}>{plural(c.memberCount, 'member')}</Text>
              <Text style={[clubStyles.meta, { fontSize: 14, lineHeight: 19, color: INK.body }]}>{c.access === 'free_premium' ? 'Free + Premium' : ACCESS_TEXT[c.access]}</Text>
            </View>
          </View>
        </GlassCard>
      </Enter>

      {action ? <Enter index={1}>{action}</Enter> : null}

      <Enter index={2}>
        <NeuSegment
          accessibilityLabel="Club sections"
          options={[
            { key: 'about', label: 'About' },
            { key: 'discussion', label: 'Discussion' },
            { key: 'circles', label: c.circles.length ? `Circles · ${c.circles.length}` : 'Circles' },
          ]}
          value={shown}
          onChange={setSection}
          height={46}
        />
      </Enter>

      {/* Keyed by the section, so switching sections fades the new one in. */}
      <Enter key={shown} index={3}>
        {shown === 'about' ? <About club={c} timeZone={timeZone} now={now} /> : shown === 'discussion' ? <Discussion club={c} /> : <Circles club={c} onCreate={() => setSheet('circle')} />}
      </Enter>

      <PremiumSheet visible={sheet === 'premium'} onClose={() => setSheet(null)} reason={`Enrol in ${c.name} and review your progress with ${c.organiser.user.displayName}.`} onActive={() => setSheet('enrol')} />
      <EnrolSheet visible={sheet === 'enrol'} onClose={() => setSheet(null)} slug={c.slug} clubName={c.name} cohort={c.nextCohort} expertName={c.organiser.kind === 'expert' ? c.organiser.user.displayName : null} />
      <CreateCircleSheet visible={sheet === 'circle'} onClose={() => setSheet(null)} slug={c.slug} />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 2 },
  facts: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 16, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE },
});
