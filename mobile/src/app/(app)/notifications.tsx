import type { Notification } from '@fitcraft/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { ACCENT, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { Avatar, EmptyState, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { flattenPages, useMarkNotificationsRead, useNotifications } from '@/features/social/queries';
import { formatRelative, humanize } from '@/lib/format';
import { useTheme } from '@/theme';

const KIND_TEXT: Record<string, string> = {
  kudos: 'gave you kudos',
  cheer: 'cheered your post',
  comment: 'commented on your post',
  follow: 'started following you',
  follow_request: 'asked to follow you',
  follow_accepted: 'accepted your follow request',
  mention: 'mentioned you',
  milestone: 'You reached a club milestone',
  expert_request: 'Your expert request was updated',
  pact_joined: 'joined your pact',
  pact_nudge: 'gave you a nudge: your pact is counting on you this week',
  live_cheer: 'cheered you on during your workout',
  weekly_recap: 'Your week in short is ready',
  goal_reached: 'You reached a goal. Well earned.',
  circle_request: 'asked to join your Circle',
  circle_approved: 'approved your request. The Circle is open to you.',
  club_note: 'left a note on your checkpoint',
  life_story_published: 'Your story is published',
  life_story_needs_changes: 'One change is needed before your story is published',
  life_story_featured: 'Your story is featured in Explore',
  life_story_kind_word: 'sent you a kind word about your story',
  life_story_helped: 'found your story helpful',
  life_story_update: 'added an update to their story',
  reel_explore_approved: 'Your reel is now in Explore',
  reel_explore_held: "Your reel isn't shown in Explore. Tap to see why",
  reel_form_check: 'posted a form check on your reel',
};

/** Real-story notices with no person behind them still read as a sentence. */
const KIND_TEXT_ALONE: Record<string, string> = {
  life_story_kind_word: 'Someone sent you a kind word about your story',
  life_story_helped: 'Your story helped someone today',
  life_story_update: 'A story that helped you has an update',
  reel_form_check: 'An expert posted a form check on your reel',
};

/** A small neutral glyph on the avatar so the kind reads at a glance. */
const KIND_ICON: Record<string, { icon: IconName }> = {
  kudos: { icon: 'heart' },
  cheer: { icon: 'confetti' },
  comment: { icon: 'comment' },
  follow: { icon: 'userPlus' },
  follow_request: { icon: 'userPlus' },
  follow_accepted: { icon: 'userCheck' },
  mention: { icon: 'comment' },
  milestone: { icon: 'award' },
  expert_request: { icon: 'send' },
  pact_joined: { icon: 'handshake' },
  pact_nudge: { icon: 'flame' },
  live_cheer: { icon: 'zap' },
  weekly_recap: { icon: 'sparkle' },
  goal_reached: { icon: 'target' },
  circle_request: { icon: 'userPlus' },
  circle_approved: { icon: 'handshake' },
  club_note: { icon: 'award' },
  life_story_published: { icon: 'book' },
  life_story_needs_changes: { icon: 'edit' },
  life_story_featured: { icon: 'sparkle' },
  life_story_kind_word: { icon: 'handHeart' },
  life_story_helped: { icon: 'handHeart' },
  life_story_update: { icon: 'book' },
  reel_explore_approved: { icon: 'reel' },
  reel_explore_held: { icon: 'eyeOff' },
  reel_form_check: { icon: 'video' },
};

/** Notices that mark something earned or approved: these take sage. */
const WINS = new Set(['milestone', 'goal_reached', 'challenge_won', 'life_story_published', 'life_story_featured', 'reel_explore_approved']);

/** The words after the actor's name, or the whole sentence when no one is behind it. */
function verbFor(n: Notification): string {
  if (!n.actor && KIND_TEXT_ALONE[n.kind]) return KIND_TEXT_ALONE[n.kind]!;
  return KIND_TEXT[n.kind] ?? humanize(n.kind);
}

function describe(n: Notification): string {
  const verb = verbFor(n);
  return n.actor ? `${n.actor.displayName} ${verb}` : verb;
}

function hrefFor(n: Notification): string | null {
  // An update to someone else's story you found helpful opens that story.
  if (n.kind === 'life_story_update') return n.targetId ? `/real-stories/${n.targetId}` : null;
  // Reels: Explore decisions open your reel (a held one shows why); a form check opens the expert's reply.
  if (n.kind.startsWith('reel_')) return n.targetId ? `/reels/${n.targetId}` : null;
  // Real stories: published and featured open the story; the rest open your story's page (status, kind words, reads).
  if (n.kind.startsWith('life_story_')) {
    if ((n.kind === 'life_story_published' || n.kind === 'life_story_featured') && n.targetId) return `/real-stories/${n.targetId}`;
    return '/real-stories/mine';
  }
  if (n.kind === 'weekly_recap' || n.kind === 'goal_reached') return '/progress';
  if (n.kind === 'follow_request') return n.actor ? `/users/${n.actor.handle}` : '/follow-requests';
  if (!n.targetId) return n.actor ? `/users/${n.actor.handle}` : null;
  switch (n.targetType) {
    case 'post':
      return `/post/${n.targetId}`;
    case 'activity':
      return `/activity/${n.targetId}`;
    case 'enrolment':
      return `/enrolment/${n.targetId}`;
    case 'expert_request':
      return '/experts/requests';
    case 'pact':
      return `/pacts/${n.targetId}`;
    case 'circle':
      return `/clubs/circle/${n.targetId}`;
    default:
      return n.actor ? `/users/${n.actor.handle}` : null;
  }
}

function sameLocalDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

type Row = { type: 'header'; id: string; label: string } | { type: 'item'; id: string; n: Notification; first: boolean; last: boolean; index: number };

function NotificationRow({ n, first }: { n: Notification; first: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const href = hrefFor(n);
  const kind = KIND_ICON[n.kind] ?? { icon: 'bell' as IconName };
  // Two tones only: sage for something you earned or had approved, sky for everything about people.
  const tone = WINS.has(n.kind) ? TONE.reward : TONE.social;
  const verb = verbFor(n);
  const when = formatRelative(n.createdAt);

  const body = (
    <>
      {n.actor ? (
        <View>
          <Avatar name={n.actor.displayName} url={n.actor.avatarUrl} size={46} />
          <View style={[styles.kind, { backgroundColor: '#232831', borderColor: canvasBase('base') }]}>
            <Icon name={kind.icon} size={11} color={INK.title} strokeWidth={2.6} filled={kind.icon === 'heart'} />
          </View>
        </View>
      ) : (
        // System notices (milestones, request updates) have no person behind them.
        <View style={[styles.system, { backgroundColor: tone.soft }]}>
          <Icon name={kind.icon} size={20} color={tone.ink} strokeWidth={2.2} />
        </View>
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 21, color: n.read ? INK.muted : INK.title }} numberOfLines={3}>
          {n.actor ? (
            <>
              <Text style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 21, color: INK.title }}>{n.actor.displayName}</Text> {verb}
            </>
          ) : (
            <Text style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 21, color: INK.title }}>{verb}</Text>
          )}
        </Text>
        {/* Unread is said in words beside the time, with the title in full white. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.meta }}>{when}</Text>
          {!n.read ? (
            <Animated.View entering={FadeIn} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.unread, { backgroundColor: TONE.action.soft, borderColor: TONE.action.wash }]}>
              <Text style={{ fontFamily: t.font.family.medium, fontSize: 13, lineHeight: 16, color: INK.title }}>New</Text>
            </Animated.View>
          ) : null}
        </View>
      </View>
    </>
  );

  return (
    <View style={styles.row}>
      {!first ? <View style={styles.divider} /> : null}
      {href ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`${n.read ? '' : 'Unread. '}${describe(n)}, ${when}`}
          onPress={() => router.push(href)}
          scaleTo={0.98}
          style={styles.main}
        >
          {body}
        </PressableScale>
      ) : (
        <View style={styles.main} accessible accessibilityLabel={`${n.read ? '' : 'Unread. '}${describe(n)}, ${when}`}>
          {body}
        </View>
      )}
      {n.kind === 'follow_request' ? (
        // A separate button beside the row (never nested inside it).
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Review follow requests"
          onPress={() => router.push('/follow-requests')}
          haptic="selection"
          scaleTo={0.92}
          hitSlop={8}
          style={[styles.review, { backgroundColor: t.colors.inverse }]}
        >
          <Text style={{ fontSize: 14, lineHeight: 18, color: t.colors.onInverse, fontFamily: t.font.family.semibold }}>Review</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

export default function Notifications() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const q = useNotifications();
  const markRead = useMarkNotificationsRead();
  const items = flattenPages(q.data);
  const unread = items.filter((n) => !n.read).length;
  const hasUnread = unread > 0;

  // Mark what the member has seen as read when leaving the list loaded.
  useEffect(() => {
    return () => {
      if (hasUnread) markRead.mutate(undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run on unmount with the latest unread state
  }, [hasUnread]);

  const rows = useMemo<Row[]>(() => {
    const now = new Date();
    const today = items.filter((n) => sameLocalDay(new Date(n.createdAt), now));
    const earlier = items.filter((n) => !sameLocalDay(new Date(n.createdAt), now));
    const out: Row[] = [];
    let index = 0;
    for (const [label, group] of [
      ['Today', today],
      ['Earlier', earlier],
    ] as const) {
      if (!group.length) continue;
      out.push({ type: 'header', id: `h-${label}`, label });
      group.forEach((n, i) => out.push({ type: 'item', id: n.id, n, first: i === 0, last: i === group.length - 1, index: index++ }));
    }
    return out;
  }, [items]);

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <Canvas />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: insets.top + 76, paddingBottom: insets.bottom + 48 }}
        renderItem={({ item }) =>
          item.type === 'header' ? (
            <SectionLabel
              title={item.label}
              style={{ marginTop: item.id === rows[0]?.id ? 0 : 34, marginBottom: 6, marginHorizontal: 2, minHeight: 44 }}
              right={
                item.id === rows[0]?.id && hasUnread ? (
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={`Mark all ${unread} as read`}
                    accessibilityState={{ disabled: markRead.isPending, busy: markRead.isPending }}
                    disabled={markRead.isPending}
                    onPress={() => markRead.mutate(undefined)}
                    haptic="selection"
                    hitSlop={10}
                    style={styles.markAll}
                  >
                    <Text style={{ fontSize: 14, lineHeight: 18, color: ACCENT.ink, fontFamily: t.font.family.medium }}>{markRead.isPending ? 'Marking…' : 'Mark all as read'}</Text>
                  </PressableScale>
                ) : undefined
              }
            />
          ) : (
            <Enter index={item.index}>
              <NotificationRow n={item.n} first={item.first} />
            </Enter>
          )
        }
        ListEmptyComponent={
          q.isLoading ? (
            <SkeletonOut style={{ gap: 22, paddingTop: 8 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading notifications">
              {[0, 1, 2, 3, 4].map((i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Skeleton width={46} height={46} radius={23} />
                  <View style={{ flex: 1, gap: 8 }}>
                    <Skeleton width="85%" height={15} />
                    <Skeleton width="30%" height={13} />
                  </View>
                </View>
              ))}
            </SkeletonOut>
          ) : q.isError ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          ) : (
            <EmptyState icon="bell" title="You're all caught up" body="Kudos, cheers, comments, follows and club milestones show up here." />
          )
        }
        ListFooterComponent={
          q.isFetchingNextPage ? (
            // Older notifications on their way: one row in their own shape.
            <SkeletonOut style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: t.space[4] }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading more notifications">
              <Skeleton width={46} height={46} radius={23} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="85%" height={15} />
                <Skeleton width="30%" height={13} />
              </View>
            </SkeletonOut>
          ) : undefined
        }
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={t.colors.primaryText} progressViewOffset={insets.top + 64} />}
      />
      <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0.97), canvasFade('base', 0.82), canvasFade('base', 0)]} locations={[0, 0.55, 1]} style={[styles.fade, { height: insets.top + 96 }]} />
      <View style={[styles.top, { top: insets.top + 10 }]}>
        <LiquidButton icon="chevronLeft" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          <LiquidGlass radius={22} style={styles.pill}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              Notifications
            </Text>
          </LiquidGlass>
        </View>
        <View style={{ width: 44 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, paddingVertical: 14 },
  divider: { position: 'absolute', top: 0, left: 60, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.06)' },
  fade: { position: 'absolute', top: 0, left: 0, right: 0 },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
  kind: { position: 'absolute', right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  unread: { height: 22, paddingHorizontal: 8, borderRadius: 11, borderWidth: 1, justifyContent: 'center' },
  system: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  review: { height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: 'center' },
  markAll: { minHeight: 44, justifyContent: 'center' },
});
