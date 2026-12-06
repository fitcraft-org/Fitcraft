import type { LiveFriend } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { canvasBase } from '@/components/frost/Canvas';
import { ACCENT, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { LiveRing, liveMinutes, MoverSheet } from '@/components/MovingNow';
import { FollowPill } from '@/components/PersonRow';
import { Avatar, PressableScale, Skeleton, Text } from '@/components/ui';
import { MarathonCard } from '@/components/vault/MarathonCard';
import { OpenList, Well } from '@/components/vault/VaultUi';
import { useClubs } from '@/features/community/queries';
import { useLiveFriends } from '@/features/live/queries';
import { useMeData } from '@/features/me/queries';
import { useSuggestedPeople } from '@/features/social/network';
import { useStories } from '@/features/stories/queries';
import { useMarathons } from '@/features/vault/queries';
import { sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

const BUBBLE = 64;
const RING = BUBBLE + 8;
/** Behind the bubbles: the Feed's Carbon canvas, so the gap inside each ring reads as space. */
const CARBON = canvasBase('feed');

/**
 * One round person in the stories row. A blue ring marks unseen stories, a
 * quiet grey one seen stories; an apricot breathing ring and "Live" mark
 * someone moving right now.
 */
function Bubble({
  name,
  url,
  label,
  caption,
  ring = 'none',
  live,
  onPress,
  onLongPress,
  badge,
}: {
  name: string;
  url?: string | null;
  label: string;
  caption: string;
  ring?: 'unseen' | 'seen' | 'none';
  live?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  badge?: 'plus';
}) {
  const t = useTheme();
  const edge = live ? { borderWidth: 2.5, borderColor: TONE.move.ink } : ring === 'unseen' ? { borderWidth: 2.5, borderColor: ACCENT.ink } : ring === 'seen' ? { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.24)' } : { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.08)' };
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} onPress={onPress} onLongPress={onLongPress} haptic="selection" scaleTo={0.92} style={styles.bubble}>
      <View style={styles.ringWrap}>
        {live ? <LiveRing size={RING} /> : null}
        <View style={[StyleSheet.absoluteFill, { borderRadius: RING / 2 }, edge]} />
        <View style={{ padding: 2, borderRadius: BUBBLE, backgroundColor: CARBON }}>
          <Avatar name={name} url={url} size={BUBBLE - 4} />
        </View>
        {live ? (
          <View style={[styles.live, { backgroundColor: TONE.move.ink, borderColor: CARBON }]}>
            <Text style={{ fontFamily: t.font.family.semibold, fontSize: 13, lineHeight: 17, color: CARBON }}>Live</Text>
          </View>
        ) : null}
        {badge === 'plus' ? (
          <View style={[styles.plus, { backgroundColor: ACCENT.ink, borderColor: CARBON }]}>
            <Icon name="plus" size={12} color={CARBON} strokeWidth={3} />
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.muted, maxWidth: RING + 4 }}>
        {caption}
      </Text>
    </PressableScale>
  );
}

/**
 * The stories row at the top of the Feed: your bubble first (tap to watch,
 * hold or + to add), then people with unseen 24-hour stories, then seen ones,
 * then people moving right now (tap to cheer), then Find people.
 */
export function StoriesRow({ gutter = 20 }: { gutter?: number }) {
  const router = useRouter();
  const me = useMeData();
  const stories = useStories();
  const live = useLiveFriends();
  const [mover, setMover] = useState<LiveFriend | null>(null);
  const groups = stories.data ?? [];
  const mine = groups.find((g) => g.isMine);
  const others = groups.filter((g) => !g.isMine).sort((a, b) => Number(b.hasUnseen) - Number(a.hasUnseen));
  const withStory = new Set(groups.map((g) => g.author.id));
  const movers = (live.data ?? []).filter((m) => !withStory.has(m.user.id));
  const watch = (authorId: string) => router.push({ pathname: '/stories/view', params: { start: authorId } });
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel="Stories and people moving now" style={{ marginHorizontal: -gutter, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: gutter, gap: 12 }}>
        <Bubble
          name={me.displayName}
          url={me.avatarUrl}
          caption="Your story"
          label={mine ? 'Your story. Tap to watch, hold to add' : 'Add to your story'}
          ring={mine ? (mine.hasUnseen ? 'unseen' : 'seen') : 'none'}
          badge="plus"
          onPress={() => (mine ? watch(me.id) : router.push('/stories/new'))}
          onLongPress={() => router.push('/stories/new')}
        />
        {others.map((g) => (
          <Bubble
            key={g.author.id}
            name={g.author.displayName}
            url={g.author.avatarUrl}
            caption={g.author.displayName.split(' ')[0] ?? g.author.displayName}
            ring={g.hasUnseen ? 'unseen' : 'seen'}
            label={`${g.author.displayName}, ${g.stories.length} ${g.stories.length === 1 ? 'story' : 'stories'}${g.hasUnseen ? ', new' : ''}${g.stories.some((s) => s.isDemo) ? ', sample' : ''}`}
            onPress={() => watch(g.author.id)}
          />
        ))}
        {movers.map((m) => (
          <Bubble
            key={m.user.id}
            name={m.user.displayName}
            url={m.user.avatarUrl}
            caption={m.user.displayName.split(' ')[0] ?? m.user.displayName}
            live
            label={`${m.user.displayName}, ${sportLabel(m.sport)} now, ${liveMinutes(m.movingSeconds)}. Cheer them on`}
            onPress={() => setMover(m)}
          />
        ))}
        <PressableScale accessibilityRole="button" accessibilityLabel="Find people" onPress={() => router.push('/people')} haptic="selection" scaleTo={0.92} style={styles.bubble}>
          <View style={styles.find}>
            <Icon name="userPlus" size={22} color={INK.muted} />
          </View>
          <Text style={{ fontSize: 13, lineHeight: 18, color: INK.muted }}>Find</Text>
        </PressableScale>
      </ScrollView>
      <MoverSheet mover={mover} onClose={() => setMover(null)} />
    </>
  );
}

/** A rail woven into the feed: a section title with its link, then the rail's own content. */
function Rail({ title, action, children }: { title: string; action?: { label: string; onPress: () => void }; children: React.ReactNode }) {
  return (
    <Section title={title} action={action?.label} onAction={action?.onPress}>
      {children}
    </Section>
  );
}

/** Rows shown in a suggestion rail; the rest are a "See all" away. */
const ROWS = 3;

/** Three people as rows on the page: their photo, name and why they're suggested, and a follow pill. */
function PeopleRail() {
  const t = useTheme();
  const router = useRouter();
  const q = useSuggestedPeople();
  const people = (q.data ?? []).slice(0, ROWS);
  if (!people.length) return null;
  return (
    <Rail title="People you may know" action={{ label: 'See all', onPress: () => router.push('/people') }}>
      <OpenList inset={58}>
        {people.map((p) => (
          <View key={p.id} style={styles.row}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`${p.displayName}${p.isVerifiedExpert ? ', verified expert' : ''}. ${p.reasonText}`}
              accessibilityHint="Opens their profile"
              onPress={() => router.push(`/users/${p.handle}`)}
              scaleTo={0.985}
              style={styles.rowMain}
            >
              <Avatar name={p.displayName} url={p.avatarUrl} size={44} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: t.font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.title }}>
                    {p.displayName}
                  </Text>
                  {p.isVerifiedExpert ? <Icon name="shield" size={13} color={ACCENT.ink} filled /> : null}
                </View>
                <Text numberOfLines={1} style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>
                  {p.reasonText}
                </Text>
              </View>
            </PressableScale>
            <FollowPill userId={p.id} status={p.followStatus} />
          </View>
        ))}
      </OpenList>
    </Rail>
  );
}

/** Three clubs you're not in, as rows: cover, name, members and price. */
function ClubsRail() {
  const t = useTheme();
  const router = useRouter();
  const q = useClubs();
  const clubs = (q.data ?? []).filter((c) => !c.myEnrolmentId).slice(0, ROWS);
  if (!clubs.length) return null;
  return (
    <Rail title="Clubs to join" action={{ label: 'See all', onPress: () => router.navigate('/clubs') }}>
      <OpenList inset={62}>
        {clubs.map((c) => {
          const line = `${c.memberCount.toLocaleString()} ${c.memberCount === 1 ? 'member' : 'members'}${c.durationDays ? ` · ${c.durationDays} days` : ''} · ${c.accessTier === 'free' ? 'Free' : 'Premium'}`;
          return (
            <PressableScale key={c.id} accessibilityRole="button" accessibilityLabel={`${c.name}. ${line}`} accessibilityHint="Opens the club" onPress={() => router.push(`/clubs/${c.slug}`)} scaleTo={0.985} haptic="light" style={styles.row}>
              {c.coverUrl ? (
                <View style={styles.clubCover}>
                  <Image source={{ uri: c.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={c.id} accessibilityIgnoresInvertColors />
                </View>
              ) : (
                <Well icon="users" tone="social" size={48} />
              )}
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.title }}>
                  {c.name}
                </Text>
                <Text numberOfLines={1} style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>
                  {line}
                </Text>
              </View>
              <Icon name="chevronRight" size={16} color={INK.faint} />
            </PressableScale>
          );
        })}
      </OpenList>
    </Rail>
  );
}

/** Marathons still open to join, as a row of cards. */
function MarathonsRail() {
  const router = useRouter();
  const q = useMarathons();
  const live = (q.data ?? []).filter((m) => m.status !== 'ended');
  if (!live.length) return null;
  return (
    <Rail title="Live marathons" action={{ label: 'Challenges', onPress: () => router.navigate('/challenges') }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
        {live.map((m) => (
          <View key={m.id} style={{ width: 290 }}>
            <MarathonCard m={m} />
          </View>
        ))}
      </ScrollView>
    </Rail>
  );
}

/** Further down the feed: live marathons while any are open, otherwise clubs to join. */
function LaterRail() {
  const q = useMarathons();
  const live = (q.data ?? []).some((m) => m.status !== 'ended');
  return live ? <MarathonsRail /> : <ClubsRail />;
}

/** `later`: live marathons when there are any, otherwise clubs. */
export type SuggestionKind = 'people' | 'clubs' | 'marathons' | 'later';

/** A suggestion rail woven into the feed: people, clubs or live marathons. */
export function FeedSuggestion({ kind }: { kind: SuggestionKind }) {
  return kind === 'people' ? <PeopleRail /> : kind === 'clubs' ? <ClubsRail /> : kind === 'marathons' ? <MarathonsRail /> : <LaterRail />;
}

/** Posts while the feed loads, in the same anatomy: who, the photo, the actions, the caption. */
export function PostSkeleton({ count = 2 }: { count?: number }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your feed" style={{ gap: 26 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ gap: 12 }}>
          <View style={styles.skelHead}>
            <Skeleton width={36} height={36} radius={18} />
            <View style={{ flex: 1, gap: 7 }}>
              <Skeleton width="38%" height={12} />
              <Skeleton width="24%" height={10} />
            </View>
          </View>
          <Skeleton height={i === 0 ? 300 : 220} radius={0} />
          <View style={[styles.skelHead, { gap: 18 }]}>
            <Skeleton width={46} height={20} radius={10} />
            <Skeleton width={46} height={20} radius={10} />
            <Skeleton width={24} height={20} radius={10} />
          </View>
          <View style={{ paddingHorizontal: 20 }}>
            <Skeleton width="72%" height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { alignItems: 'center', gap: 6, width: RING + 4 },
  ringWrap: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  live: { position: 'absolute', bottom: -4, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, borderWidth: 2 },
  plus: { position: 'absolute', right: 2, bottom: 2, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  find: { width: RING, height: RING, borderRadius: RING / 2, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.03)', alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 },
  clubCover: { width: 48, height: 48, borderRadius: 14, overflow: 'hidden', backgroundColor: '#16171B' },
  skelHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
});
