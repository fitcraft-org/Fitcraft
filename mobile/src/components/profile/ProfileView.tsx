import type { PublicProfile } from '@fitcraft/shared';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { interpolate, runOnJS, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, G, Image as SvgImage, LinearGradient as SvgGradient, Mask, Path, Rect, Stop } from 'react-native-svg';

import { INK, Section } from '@/components/activity/Parts';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { CardChip } from '@/components/frost/CardParts';
import { ACCENT, GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { LiquidButton } from '@/components/frost/Liquid';
import { Icon } from '@/components/Icon';
import { ReportSheet } from '@/components/ReportSheet';
import { ActionMenu, Avatar, Button, Enter, ErrorState, Skeleton, SkeletonOut, Text, type MenuAction } from '@/components/ui';
import { useCheer, useLiveFriends } from '@/features/live/queries';
import { useJourney, useMeData } from '@/features/me/queries';
import { useCreatePact } from '@/features/pacts/queries';
import { useDetailLevel } from '@/features/profile/detail';
import { buildInsightCards, profileSports, useProfileInsights } from '@/features/profile/insights';
import { useCreateConversation } from '@/features/share/queries';
import { useFollowRequests, useSetProfilePhoto, useUserPosts } from '@/features/social/network';
import { flattenPages, useBlock, useFollow, useUserActivities, useUserProfile } from '@/features/social/queries';
import { refreshVault } from '@/features/vault/queries';
import { errorMessage } from '@/lib/api';
import { sportLabel } from '@/lib/format';
import { pickPhoto, type PhotoSource } from '@/lib/media';
import { SPORT_ICON } from '@/lib/sports';
import { useTheme } from '@/theme';

import { ExplainSheet } from './Explain';
import { Orbit } from './Orbit';
import { BlocksSkeleton, Commitments, Highlights, minutesShown, OtherInsight, periodDelta, RecentActivities, SelfInsight, StartCard, TrainingCard, type HighlightCell } from './ProfileBlocks';
import { ActivityList, PostGrid, ProfileTabs, RecordsPanel, type ProfileTab } from './ProfileSections';
import { WalletCard } from './ProfileWallet';
import { ShareCardSheet } from './ShareCard';
import { MyTrophyCase, TheirTrophyCase } from './TrophyCase';
import { HealthSleepSync, MyMoments } from './Wellness';
import { ProfileStoryRow } from '../real-stories/ProfileStoryRow';

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** The cover's height below the status bar; the Orbit's centre sits on its lower edge. */
const COVER_H = 190;
const ORBIT = 236;

/** "12.4K" past ten thousand, plain digits below. */
function compact(n: number) {
  if (n >= 10_000_000) return `${(n / 1_000_000).toFixed(0)}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}K`;
  return String(n);
}

/** "Mar 2026" from a local date. */
function monthYear(localDate: string) {
  const [y, m] = localDate.slice(0, 10).split('-').map(Number);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${MONTHS[((m ?? 1) - 1 + 12) % 12]} ${y}`;
}

const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

function Count({ value, label, onPress }: { value: number; label: string; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${value} ${label.toLowerCase()}`} disabled={!onPress} onPress={onPress} style={({ pressed }) => ({ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2, opacity: pressed ? 0.7 : 1 })}>
      <Text style={{ fontFamily: t.font.family.metric, fontSize: 24, lineHeight: 30, letterSpacing: -0.4, color: '#F4F8FC' }}>{compact(value)}</Text>
      <Text style={{ fontFamily: t.font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>{label}</Text>
    </Pressable>
  );
}

function VerifiedMark() {
  return (
    <View accessible accessibilityLabel="Verified expert" style={{ width: 20, height: 20 }}>
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Path fill={ACCENT.ink} d="M12 2.5l2.3 1.9 3-.2.9 2.9 2.6 1.6-1 2.8 1 2.8-2.6 1.6-.9 2.9-3-.2L12 21.5l-2.3-1.9-3 .2-.9-2.9-2.6-1.6 1-2.8-1-2.8 2.6-1.6.9-2.9 3 .2z" />
        <Path d="M8.3 12.2l2.5 2.5 4.9-5.2" fill="none" stroke="#06121F" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

/**
 * The cover across the top: the member's photo, or a quiet cool wash when
 * there is none. The photo is masked to fade out toward its foot, so the page
 * (its grain and light) shows through and the Orbit sits on a soft edge
 * rather than a line.
 */
function Cover({ url, height, onPress }: { url: string | null; height: number; onPress?: () => void }) {
  const { width } = useWindowDimensions();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const art = url ? (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <Defs>
        <SvgGradient id={`${uid}f`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
          <Stop offset="0.38" stopColor="#FFFFFF" stopOpacity={0.92} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
        </SvgGradient>
        <SvgGradient id={`${uid}s`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={canvasBase('profile')} stopOpacity={0.5} />
          <Stop offset="0.35" stopColor={canvasBase('profile')} stopOpacity={0.18} />
          <Stop offset="1" stopColor={canvasBase('profile')} stopOpacity={0.45} />
        </SvgGradient>
        <Mask id={`${uid}m`} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}>
          <Rect x="0" y="0" width={width} height={height} fill={`url(#${uid}f)`} />
        </Mask>
      </Defs>
      <G mask={`url(#${uid}m)`}>
        <SvgImage href={{ uri: url }} x="0" y="0" width={width} height={height} preserveAspectRatio="xMidYMid slice" />
        <Rect x="0" y="0" width={width} height={height} fill={`url(#${uid}s)`} />
      </G>
    </Svg>
  ) : (
    <LinearGradient colors={['rgba(150,170,200,0.13)', 'rgba(150,170,200,0.05)', 'rgba(150,170,200,0)']} locations={[0, 0.5, 1]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
  );
  if (!onPress)
    return (
      <View pointerEvents="none" style={[styles.cover, { height }]}>
        {art}
      </View>
    );
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={url ? 'Cover photo. Change or remove it' : 'Add a cover photo'} onPress={onPress} style={[styles.cover, { height }]}>
      {art}
    </Pressable>
  );
}

/** An empty or private part of a profile: a short line in a quiet card, and one action when it helps. */
function Quiet({ title, body, icon, action }: { title: string; body?: string; icon?: 'lock'; action?: { label: string; onPress: () => void } }) {
  const t = useTheme();
  return (
    <GlassCard radius={26} style={{ padding: 22, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {icon ? <Icon name={icon} size={17} color={INK.muted} /> : null}
        <Text style={{ flex: 1, fontSize: 17, lineHeight: 23, fontFamily: t.font.family.semibold, color: INK.title }}>{title}</Text>
      </View>
      {body ? <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.muted }}>{body}</Text> : null}
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} style={{ marginTop: 6, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: ACCENT.ink }}>{action.label} ›</Text>
        </Pressable>
      ) : null}
    </GlassCard>
  );
}

/**
 * A member's profile, the same screen for you and for everyone else:
 *
 * 1. the header: cover, the Orbit (12 weeks around the photo), name, handle,
 *    sports, when they joined, bio, counts and the two actions;
 * 2. highlights: streak, the last 7 days and the last 4 weeks, each against
 *    the period before (and, for you, the one link to Your progress);
 * 3. your wallet (yours only);
 * 4. the trophy case: wins, marathon medals, records and badges that exist;
 * 5. training: 12 weeks of minutes, the sport mix and one insight;
 * 6. the last three activities;
 * 7. your clubs, pacts and goals (yours only);
 * 8. moments, when there are photos;
 * 9. Posts, Activities and Records.
 *
 * Someone else's profile drops the owner-only parts and respects what they
 * keep private (Orbit, insights, records).
 */
export function ProfileView({ handle }: { handle: string }) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const me = useMeData();
  const simple = useDetailLevel() === 'simple';
  const q = useUserProfile(handle);
  const p = q.data;
  const isSelf = p ? p.id === me.id : handle.toLowerCase() === me.handle.toLowerCase();
  const canSee = isSelf || !!p?.canViewActivity;

  const [tab, setTab] = useState<ProfileTab>('posts');
  const ins = useProfileInsights(p?.id, canSee && !!p);
  const posts = useUserPosts(p?.id, tab === 'posts' && !!p && canSee);
  // Recent activities and the Activities tab share one list.
  const acts = useUserActivities(p?.id, !!p && canSee);
  const journey = useJourney();
  const live = useLiveFriends();
  const follow = useFollow(handle);
  const block = useBlock();
  const photo = useSetProfilePhoto();
  const cheer = useCheer();
  const createPact = useCreatePact();
  const chat = useCreateConversation();
  const requests = useFollowRequests();
  const [menu, setMenu] = useState<null | 'options' | 'avatar' | 'cover'>(null);
  const [reporting, setReporting] = useState(false);
  const [cheered, setCheered] = useState(false);
  const [barOn, setBarOn] = useState(false);
  const [explain, setExplain] = useState<string | null>(null);
  const [card, setCard] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const name = p?.displayName ?? (isSelf ? me.displayName : `@${handle}`);
  const firstName = first(name);
  const avatarUrl = isSelf ? me.avatarUrl : (p?.avatarUrl ?? null);
  const coverUrl = isSelf ? (me.coverUrl ?? p?.coverUrl ?? null) : (p?.coverUrl ?? null);
  const liveNow = p ? (live.data ?? []).find((l) => l.user.id === p.id) : undefined;
  const liveText = liveNow ? `Live · ${sportLabel(liveNow.sport)} · ${liveNow.distanceM > 100 ? `${(liveNow.distanceM / 1000).toFixed(1)} km` : `${Math.max(1, Math.round(liveNow.movingSeconds / 60))} min`}` : null;

  const insight = ins.data;
  const goalShare = useMemo(() => {
    if (!isSelf) return null;
    const today = journey.data?.days.at(-1)?.minutes ?? 0;
    return today / (me.health?.minutesPerDay || 30);
  }, [isSelf, journey.data, me.health?.minutesPerDay]);
  const orbitDays = insight?.orbit ?? (isSelf ? (journey.data?.days.map((d) => d.active) ?? []) : []);
  const sports = profileSports(insight);
  const cards = useMemo(() => (insight ? buildInsightCards(insight, { self: isSelf, firstName }) : []), [insight, isSelf, firstName]);
  const pending = isSelf && me.isPrivate ? flattenPages(requests.data).length : 0;
  const isNew = !!insight && insight.sessions === 0;

  // Highlights: yours from your journey (it counts club check-ins too), theirs from what they share with you.
  const highlights = useMemo<{ cells: HighlightCell[]; caption: string | null } | null>(() => {
    if (!p || !canSee) return null;
    const streakCell = (s: { current: number; best: number }): HighlightCell => ({
      key: 'streak',
      value: String(s.current),
      unit: s.current === 1 ? 'day' : 'days',
      label: 'Streak',
      note: s.best > s.current ? { label: `Best ${s.best}`, icon: 'award', spoken: `best streak ${s.best} days` } : s.current > 1 ? { label: 'Best yet', icon: 'award', spoken: 'the longest streak so far' } : null,
    });
    const periodCells = (week: number, prevWeek: number | null, month: number, prevMonth: number | null): HighlightCell[] => {
      const w = minutesShown(week);
      const m = minutesShown(month);
      return [
        { key: 'week', value: w.value, unit: w.unit, label: 'Last 7 days', delta: periodDelta(week, prevWeek, 'the 7 days before') },
        { key: 'month', value: m.value, unit: m.unit, label: 'Last 4 weeks', delta: periodDelta(month, prevMonth, 'the 4 weeks before') },
      ];
    };
    const caption = 'Moving minutes. Arrows compare with the 7 days and the 4 weeks before.';
    if (isSelf && journey.data) {
      const days = journey.data.days.map((d) => d.minutes);
      return {
        cells: [streakCell(journey.data.streak), ...periodCells(sum(days.slice(-7)), days.length >= 14 ? sum(days.slice(-14, -7)) : null, sum(days.slice(-28)), days.length >= 56 ? sum(days.slice(-56, -28)) : null)],
        caption,
      };
    }
    if (!insight) return null;
    const cells: HighlightCell[] = insight.hidden.orbit ? [] : [streakCell(insight.streak)];
    if (!insight.hidden.insights) {
      const wk = insight.momentum.weekly;
      cells.push(...periodCells(wk.at(-1) ?? 0, wk.length > 1 ? (wk.at(-2) ?? 0) : null, insight.momentum.last28, insight.momentum.prev28));
      return { cells, caption };
    }
    // Insights are private: only the 4-week totals the activity list already shows.
    if (p.stats) {
      const m = minutesShown(p.stats.movingMinutesLast4Weeks);
      cells.push({ key: 'sessions', value: String(p.stats.activitiesLast4Weeks), label: 'Sessions, 4 weeks' }, { key: 'minutes', value: m.value, unit: m.unit, label: 'Moving, 4 weeks' });
    }
    return cells.length ? { cells, caption: null } : null;
  }, [p, canSee, isSelf, journey.data, insight]);

  // The compact bar (photo, name and tabs) fades in once the inline tabs scroll under it.
  const y = useSharedValue(0);
  const tabsY = useSharedValue(10_000);
  const shown = useSharedValue(false);
  const barTop = insets.top + 64;
  const onScroll = useAnimatedScrollHandler((e) => {
    y.set(e.contentOffset.y);
    const show = e.contentOffset.y > tabsY.get() - barTop;
    if (show !== shown.get()) {
      shown.set(show);
      runOnJS(setBarOn)(show);
    }
  });
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const toTabs = (next: ProfileTab) => {
    setTab(next);
    scroll.current?.scrollTo({ y: Math.max(0, tabsY.get() - barTop + 8), animated: true });
  };
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.get() - (tabsY.get() - barTop), [-40, 0], [0, 1], 'clamp') }));

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([q.refetch(), ins.refetch(), acts.refetch(), isSelf ? journey.refetch() : null, isSelf ? refreshVault() : null, tab === 'posts' ? posts.refetch() : null]);
    } finally {
      setRefreshing(false);
    }
  };
  const share = () => void Share.share({ message: `${name} (@${p?.handle ?? handle}) on FitCraft` }).catch(() => undefined);

  const changePhoto = (kind: 'avatar' | 'cover', source: PhotoSource) => {
    void (async () => {
      try {
        const picked = await pickPhoto(kind, source);
        if (!picked?.[0]) return;
        photo.mutate({ kind, asset: picked[0], userId: me.id }, { onError: (e) => Alert.alert("Couldn't update your photo", errorMessage(e)) });
      } catch (e) {
        Alert.alert('Photo not available', errorMessage(e));
      }
    })();
  };
  const photoActions: MenuAction[] = [
    { label: 'What is the Orbit?', icon: 'info', onPress: () => setExplain('orbit') },
    { label: 'Take a photo', icon: 'camera', onPress: () => changePhoto('avatar', 'camera') },
    { label: 'Choose from library', icon: 'image', onPress: () => changePhoto('avatar', 'library') },
    ...(me.avatarUrl ? [{ label: 'Remove profile photo', icon: 'trash' as const, destructive: true, onPress: () => photo.mutate({ kind: 'avatar', asset: null, userId: me.id }) }] : []),
  ];
  const coverActions: MenuAction[] = [
    { label: 'Take a photo', icon: 'camera', onPress: () => changePhoto('cover', 'camera') },
    { label: 'Choose from library', icon: 'image', onPress: () => changePhoto('cover', 'library') },
    ...(me.coverUrl ? [{ label: 'Remove cover photo', icon: 'trash' as const, destructive: true, onPress: () => photo.mutate({ kind: 'cover', asset: null, userId: me.id }) }] : []),
  ];

  const onFollow = (profile: PublicProfile) => {
    if (profile.followStatus === 'none') {
      follow.mutate({ userId: profile.id, follow: true });
      return;
    }
    Alert.alert(profile.followStatus === 'pending' ? 'Cancel follow request?' : `Unfollow ${profile.displayName}?`, undefined, [
      { text: 'Keep', style: 'cancel' },
      { text: profile.followStatus === 'pending' ? 'Cancel request' : 'Unfollow', style: 'destructive', onPress: () => follow.mutate({ userId: profile.id, follow: false }) },
    ]);
  };

  const message = (profile: PublicProfile) =>
    chat.mutate(
      { kind: 'direct', userId: profile.id },
      {
        onSuccess: (c) => router.push(`/share/${c.id}`),
        onError: (e) => Alert.alert("Couldn't open the chat", errorMessage(e)),
      },
    );

  const startPact = (profile: PublicProfile) => {
    const pactName = `${first(me.displayName)} & ${first(profile.displayName)}`;
    Alert.alert(`Start a pact with ${first(profile.displayName)}?`, 'You both aim for 3 active days a week. You get a code to send them.', [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Start pact',
        onPress: () =>
          createPact.mutate(
            { name: pactName, daysPerWeek: 3, minMinutes: 20 },
            {
              onSuccess: (pact) => {
                void Share.share({ message: `Join my FitCraft pact "${pact.name}": 3 active days a week. Code ${pact.inviteCode}` }).catch(() => undefined);
                router.push(`/pacts/${pact.id}`);
              },
              onError: (e) => Alert.alert("Couldn't start the pact", errorMessage(e)),
            },
          ),
      },
    ]);
  };

  const sendCheer = (profile: PublicProfile) => {
    if (cheered) return;
    setCheered(true);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    cheer.mutate(profile.id, { onError: () => setCheered(false) });
  };

  const postList = flattenPages(posts.data);
  const actList = flattenPages(acts.data);

  const tabContent = () => {
    if (!p || !canSee) return null;
    if (tab === 'posts') {
      if (posts.isLoading) return <Skeleton height={240} radius={22} style={{ marginHorizontal: 20, width: 'auto' }} />;
      if (posts.isError) return <ErrorState error={posts.error} onRetry={() => void posts.refetch()} />;
      if (!postList.length)
        return (
          <View style={{ marginHorizontal: 20 }}>
            <Quiet title={isSelf ? 'Share your first post' : 'No posts yet'} body={isSelf ? 'A photo from a walk, a small win, a question for your club.' : undefined} action={isSelf ? { label: 'Write a post', onPress: () => router.push('/post/compose') } : undefined} />
          </View>
        );
      return (
        <View style={{ gap: 14 }}>
          <PostGrid posts={postList} />
          {posts.hasNextPage ? <Button label="Load more" variant="ghost" loading={posts.isFetchingNextPage} onPress={() => void posts.fetchNextPage()} /> : null}
        </View>
      );
    }
    if (tab === 'activities') {
      if (acts.isLoading) return <Skeleton height={200} radius={22} style={{ marginHorizontal: 20, width: 'auto' }} />;
      if (acts.isError) return <ErrorState error={acts.error} onRetry={() => void acts.refetch()} />;
      if (!actList.length)
        return (
          <View style={{ marginHorizontal: 20 }}>
            <Quiet title="No sessions to show" action={isSelf ? { label: 'Record one', onPress: () => router.navigate('/record') } : undefined} />
          </View>
        );
      return (
        <View style={{ gap: 14 }}>
          <ActivityList activities={actList} simple={simple} />
          {acts.hasNextPage ? <Button label="Load more" variant="ghost" loading={acts.isFetchingNextPage} onPress={() => void acts.fetchNextPage()} /> : null}
        </View>
      );
    }
    if (ins.isLoading) return <Skeleton height={320} radius={28} style={{ marginHorizontal: 20, width: 'auto' }} />;
    if (ins.isError || !insight) return <ErrorState error={ins.error} onRetry={() => void ins.refetch()} title="Couldn't load records" />;
    if (!isSelf && insight.hidden.records)
      return (
        <View style={{ marginHorizontal: 20 }}>
          <Quiet icon="lock" title={`${firstName} keeps their records private`} />
        </View>
      );
    return <RecordsPanel insights={insight} simple={simple} />;
  };

  /** The body under the header, in reading order; each part hides when it has nothing real to say. */
  const body = () => {
    // While the profile itself loads, the blocks' shapes stand where they will be (not an empty page).
    if (!p)
      return q.isLoading ? (
        <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading the profile" style={{ marginTop: 32, marginHorizontal: 20 }}>
          <BlocksSkeleton />
        </SkeletonOut>
      ) : null;
    if (!canSee) return null;
    const parts: { key: string; node: ReactNode }[] = [];
    const add = (key: string, node: ReactNode) => parts.push({ key, node });
    if (!insight) {
      if (ins.isError)
        add('numbers-error', <Quiet title="Couldn't load the numbers" body={isSelf ? 'Your sessions are safe. Check your connection and try again.' : 'Check your connection and try again.'} action={{ label: 'Try again', onPress: () => void ins.refetch() }} />);
      else add('loading', <BlocksSkeleton />);
    } else if (isNew) {
      add('start', isSelf ? <StartCard /> : <Quiet title={`${firstName} hasn’t recorded a session yet`} body="Their streak, training and trophies appear here once they do." />);
    } else if (highlights) {
      add('highlights', <Highlights cells={highlights.cells} caption={highlights.caption} onProgress={isSelf ? () => router.push('/progress') : undefined} />);
    }
    if (isSelf) add('wallet', <WalletCard />);
    if (insight) add('trophies', isSelf ? <MyTrophyCase insights={insight} onRecords={() => toTabs('records')} /> : <TheirTrophyCase handle={p.handle} insights={insight} onRecords={() => toTabs('records')} />);
    if (insight && !isNew) {
      add(
        'training',
        <Section title="Training">
          {!isSelf && insight.hidden.insights ? (
            <Quiet icon="lock" title={`${firstName} keeps their training private`} body="You can still see the sessions they share below." />
          ) : (
            <View style={{ gap: 14 }}>
              <TrainingCard ins={insight} self={isSelf} firstName={firstName} />
              {isSelf ? <SelfInsight cards={cards} onExplain={setExplain} onRecords={() => toTabs('records')} /> : <OtherInsight cards={cards} onExplain={setExplain} />}
            </View>
          )}
        </Section>,
      );
      add('recent', <RecentActivities items={actList} loading={acts.isLoading} error={acts.isError} onRetry={() => void acts.refetch()} onSeeAll={() => toTabs('activities')} />);
    }
    if (isSelf) add('commitments', <Commitments />);
    add('moments', <MyMoments moments={p.moments ?? []} self={isSelf} onViewAll={() => toTabs('posts')} />);
    return (
      <View style={{ marginTop: 32, marginHorizontal: 20, gap: 34 }}>
        {parts.map((x, i) =>
          // The numbers' skeleton fades out as the blocks that replace it rise in.
          x.key === 'loading' ? (
            <SkeletonOut key={x.key} accessible accessibilityRole="progressbar" accessibilityLabel="Loading the numbers">
              {x.node}
            </SkeletonOut>
          ) : (
            <Enter key={x.key} index={Math.min(i, 6)}>
              {x.node}
            </Enter>
          ),
        )}
      </View>
    );
  };

  const metaLine = [`@${p?.handle ?? handle}`, insight?.joinedOn ? `Member since ${monthYear(insight.joinedOn)}` : null].filter(Boolean).join(' · ');

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('profile') }}>
      <Canvas scene="profile" live={!!liveNow} />
      {isSelf ? <HealthSleepSync /> : null}

      <Animated.ScrollView
        ref={scroll}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.colors.primaryText} progressViewOffset={insets.top + 64} />}
        contentContainerStyle={{ paddingBottom: insets.bottom + 72 }}
      >
        <Cover url={coverUrl} height={insets.top + COVER_H} onPress={isSelf ? () => setMenu('cover') : undefined} />

        <View pointerEvents="box-none" style={{ alignItems: 'center', paddingTop: insets.top + COVER_H - ORBIT / 2 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isSelf ? 'Your Orbit and photo. Change photo or learn about the Orbit' : 'What the Orbit means'}
            onPress={() => (isSelf ? setMenu('avatar') : setExplain('orbit'))}
            style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.98 : 1 }] })}
          >
            <Orbit days={orbitDays} photoUrl={avatarUrl} name={name} goal={goalShare} live={liveText} hidden={!isSelf && !!insight?.hidden.orbit} />
            {photo.isPending ? (
              <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
                <ActivityIndicator color="#EEF3F9" />
              </View>
            ) : null}
          </Pressable>

          <View style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 24 }}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1, fontSize: 28, lineHeight: 34, letterSpacing: -0.6, fontFamily: t.font.family.semibold, color: '#F4F8FC' }}>
              {name}
            </Text>
            {p?.isVerifiedExpert ? <VerifiedMark /> : null}
          </View>

          <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center', paddingHorizontal: 24 }}>
            <Text style={{ fontFamily: t.font.family.meta, fontSize: 14, lineHeight: 19, color: INK.muted, textAlign: 'center' }}>{metaLine}</Text>
            {p?.isPrivate ? (
              <View accessible accessibilityLabel="Private account" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name="lock" size={13} color={INK.meta} />
                <Text style={{ fontFamily: t.font.family.meta, fontSize: 14, lineHeight: 19, color: INK.meta }}>Private</Text>
              </View>
            ) : null}
          </View>

          {sports.length ? (
            <View accessible accessibilityLabel={`Top sports: ${sports.map((s) => sportLabel(s)).join(', ')}`} style={{ marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingHorizontal: 24 }}>
              {sports.map((s) => (
                <CardChip key={s} label={sportLabel(s)} icon={SPORT_ICON[s] ?? 'run'} />
              ))}
            </View>
          ) : null}

          {q.isLoading ? (
            <SkeletonOut style={{ marginTop: 16, width: 290, gap: 8, alignItems: 'center' }}>
              <Skeleton height={14} width={240} />
              <Skeleton height={14} width={180} />
            </SkeletonOut>
          ) : q.isError || !p ? (
            <View style={{ marginTop: 20, alignSelf: 'stretch', paddingHorizontal: 20 }}>
              <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Profile not available" />
            </View>
          ) : (
            <>
              {p.bio ? (
                <Text style={{ marginTop: 14, maxWidth: 320, textAlign: 'center', fontSize: 15.5, lineHeight: 23, fontFamily: t.font.family.regular, color: INK.body }}>{p.bio}</Text>
              ) : isSelf ? (
                <Pressable accessibilityRole="button" onPress={() => router.push('/settings/profile')} style={{ marginTop: 6, minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}>
                  <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: ACCENT.ink }}>+ Add a short bio</Text>
                </Pressable>
              ) : null}

              {!isSelf && p.mutuals?.length ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/connections/[userId]', params: { userId: p.id, tab: 'followers', name: p.displayName } })}
                  accessibilityLabel={`Followed by ${first(p.mutuals[0]!.displayName)}${p.mutuals.length > 1 ? ` and ${p.mutuals.length - 1} more you follow` : ''}. See followers`}
                  style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 44 }}
                >
                  <View style={{ flexDirection: 'row' }}>
                    {p.mutuals.slice(0, 3).map((m, i) => (
                      <View key={m.id} style={{ marginLeft: i ? -7 : 0, borderRadius: 12, borderWidth: 2, borderColor: canvasBase('profile') }}>
                        <Avatar name={m.displayName} url={m.avatarUrl} size={20} />
                      </View>
                    ))}
                  </View>
                  <Text style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.muted }}>
                    Followed by <Text style={{ fontSize: 13.5, lineHeight: 18, color: INK.title }}>{first(p.mutuals[0]!.displayName)}</Text>
                    {p.mutuals.length > 1 ? ` and ${p.mutuals.length - 1} more you follow` : ''}
                  </Text>
                </Pressable>
              ) : null}

              <Enter style={{ marginTop: 18, width: 330, maxWidth: '100%', flexDirection: 'row' }}>
                <Count value={p.postCount ?? 0} label="Posts" onPress={() => toTabs('posts')} />
                <Count value={p.followerCount} label="Followers" onPress={() => router.push({ pathname: '/connections/[userId]', params: { userId: p.id, tab: 'followers', name: p.displayName } })} />
                <Count value={p.followingCount} label="Following" onPress={() => router.push({ pathname: '/connections/[userId]', params: { userId: p.id, tab: 'following', name: p.displayName } })} />
              </Enter>

              <Enter index={1} style={{ marginTop: 20, alignSelf: 'stretch', marginHorizontal: 20, flexDirection: 'row', gap: 12 }}>
                {isSelf ? (
                  <>
                    <NeuButton label="Edit profile" icon="edit" onPress={() => router.push('/settings/profile')} style={{ flex: 1 }} />
                    <NeuButton label="Share" icon="share" accessibilityHint="Opens your profile card to share" onPress={() => setCard(true)} style={{ flex: 1 }} />
                  </>
                ) : (
                  <>
                    {p.followStatus === 'none' ? (
                      <NeuButton label={follow.isPending ? 'Sending…' : p.followsYou ? 'Follow back' : p.isPrivate ? 'Request' : 'Follow'} icon="userPlus" wellIcon disabled={follow.isPending} onPress={() => onFollow(p)} style={{ flex: 1 }} />
                    ) : (
                      <NeuButton label={follow.isPending ? 'Updating…' : p.followStatus === 'following' ? 'Following' : 'Requested'} icon={p.followStatus === 'following' ? 'userCheck' : 'clock'} accessibilityHint="Unfollow or cancel the request" disabled={follow.isPending} onPress={() => onFollow(p)} style={{ flex: 1 }} />
                    )}
                    <NeuButton label={chat.isPending ? 'Opening…' : 'Message'} icon="chat" disabled={chat.isPending} onPress={() => message(p)} style={{ flex: 1 }} />
                    {liveNow ? <NeuButton round={50} icon={cheered ? 'check' : 'confetti'} accessibilityLabel={cheered ? 'Cheer sent' : `Cheer ${first(p.displayName)} on, live now`} onPress={() => sendCheer(p)} /> : null}
                  </>
                )}
              </Enter>
              {follow.isError ? (
                <View accessibilityLiveRegion="polite" style={{ marginTop: 10, marginHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Icon name="alert" size={14} color={t.colors.danger} />
                  <Text style={{ flexShrink: 1, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.regular, color: t.colors.danger }}>{errorMessage(follow.error)}</Text>
                </View>
              ) : null}

              {pending > 0 ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`${pending} follow ${pending === 1 ? 'request' : 'requests'}. Review`} onPress={() => router.push('/follow-requests')} style={{ marginTop: 14, alignSelf: 'stretch', marginHorizontal: 20 }}>
                  <GlassCard radius={22} level="row" style={styles.requests}>
                    <View style={styles.reqDot}>
                      <Text style={{ fontFamily: t.font.family.metricStrong, fontSize: 13, lineHeight: 17, color: '#EEF3F9' }}>{pending}</Text>
                    </View>
                    <Text style={{ flex: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: '#EEF3F9' }}>Follow {pending === 1 ? 'request' : 'requests'}</Text>
                    <Icon name="chevronRight" size={16} color={INK.muted} />
                  </GlassCard>
                </Pressable>
              ) : null}

              {/* Real stories: "Read Asha's story", or your own story's status. */}
              <ProfileStoryRow userId={p.id} self={isSelf} name={first(p.displayName)} />
            </>
          )}
        </View>

        {body()}

        {p && !canSee ? (
          <GlassCard radius={28} style={{ marginHorizontal: 20, marginTop: 34, padding: 24, alignItems: 'center' }}>
            <Icon name="lock" size={22} color={INK.muted} />
            <Text style={{ marginTop: 12, fontSize: 19, lineHeight: 25, fontFamily: t.font.family.semibold, color: '#EEF3F9' }}>This account is private</Text>
            <Text style={{ marginTop: 6, textAlign: 'center', fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.muted }}>
              {p.followStatus === 'pending' ? 'Your request is waiting for approval.' : 'Follow to see their sessions, trophies and posts once they approve.'}
            </Text>
          </GlassCard>
        ) : null}

        {p && canSee ? (
          <View
            style={{ marginTop: 36 }}
            onLayout={(e) => {
              tabsY.set(e.nativeEvent.layout.y);
            }}
          >
            <ProfileTabs value={tab} onChange={setTab} large={simple} />
            <View style={{ marginTop: 18 }}>{tabContent()}</View>
          </View>
        ) : null}
      </Animated.ScrollView>

      <LinearGradient pointerEvents="none" colors={[canvasFade('profile', 0.7), canvasFade('profile', 0)]} style={[styles.fade, { height: insets.top + 64 }]} />

      {/* Compact bar: appears once the tabs reach the top, so they stay in reach. */}
      <Animated.View pointerEvents={barOn ? 'box-none' : 'none'} style={[styles.bar, { height: insets.top + 112 }, barStyle]}>
        {Platform.OS === 'ios' || Platform.OS === 'web' ? <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} /> : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: canvasFade('profile', Platform.OS === 'android' ? 0.97 : 0.76) }]} />
        <View style={{ position: 'absolute', left: 80, right: 120, top: insets.top + 10, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <View style={{ borderRadius: 13, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)', overflow: 'hidden' }}>
            <Avatar name={name} url={avatarUrl} size={23} />
          </View>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: '#EEF3F9' }}>
            {name}
          </Text>
        </View>
        <View style={{ position: 'absolute', left: 0, right: 0, top: insets.top + 64 }}>
          <ProfileTabs value={tab} onChange={setTab} large={simple} />
        </View>
      </Animated.View>

      <View pointerEvents="box-none" style={[styles.header, { top: insets.top + 10 }]}>
        <LiquidButton size={44} icon="chevronLeft" accessibilityLabel="Back" onPress={back} />
        {isSelf ? (
          <LiquidButton size={44} icon="settings" accessibilityLabel="Settings" onPress={() => router.push('/settings')} />
        ) : (
          <LiquidButton size={44} icon="more" accessibilityLabel="More: share, start a pact, report or block" onPress={() => setMenu('options')} />
        )}
      </View>

      <ExplainSheet topic={explain} onClose={() => setExplain(null)} />
      {isSelf ? <ShareCardSheet visible={card} onClose={() => setCard(false)} name={name} handle={p?.handle ?? handle} photoUrl={avatarUrl} insights={insight} /> : null}
      <ActionMenu visible={menu === 'avatar'} onClose={() => setMenu(null)} title="Your Orbit and photo" actions={photoActions} />
      <ActionMenu visible={menu === 'cover'} onClose={() => setMenu(null)} title="Cover photo" actions={coverActions} />
      {p && !isSelf ? (
        <>
          <ActionMenu
            visible={menu === 'options'}
            onClose={() => setMenu(null)}
            actions={[
              { label: 'Share profile', icon: 'share', onPress: share },
              { label: `Start a pact with ${first(p.displayName)}`, icon: 'handshake', onPress: () => startPact(p) },
              { label: 'Report profile', icon: 'flag', onPress: () => setReporting(true) },
              {
                label: `Block ${p.displayName}`,
                icon: 'shield',
                destructive: true,
                onPress: () =>
                  Alert.alert(`Block ${p.displayName}?`, "They won't see your profile, posts or activities, and you won't see theirs. You can unblock them in Settings.", [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Block', style: 'destructive', onPress: () => block.mutate(p.id, { onSuccess: () => back(), onError: (e) => Alert.alert("Couldn't block", errorMessage(e)) }) },
                  ]),
              },
            ]}
          />
          <ReportSheet visible={reporting} onClose={() => setReporting(false)} targetType="user" targetId={p.id} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden' },
  header: { position: 'absolute', left: 14, right: 14, height: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bar: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.05)' },
  fade: { position: 'absolute', left: 0, right: 0, top: 0 },
  requests: { height: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  reqDot: { minWidth: 28, height: 28, borderRadius: 14, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.social.soft },
});
