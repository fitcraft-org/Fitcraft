import { REEL_FEEDS, type Reel, type ReelFeed, type ReelHideInput } from '@fitcraft/shared';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, StyleSheet, View, type ListViewToken, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { CommentsSheet } from '@/components/reels/CommentsSheet';
import { SaveSheet } from '@/components/reels/Collections';
import { FormChecksSheet } from '@/components/reels/FormChecks';
import { canReplyWithFormCheck, ReelPage, type ReelSheet } from '@/components/reels/ReelPage';
import { EditReelSheet, WhySheet } from '@/components/reels/ReelSheets';
import { ReportSheet } from '@/components/ReportSheet';
import { SendSheet } from '@/components/share/Sheets';
import { ActionMenu, Skeleton, SkeletonOut, Text, type MenuAction } from '@/components/ui';
import { setExplorePref, useExplorePrefs, useReduceMotion } from '@/features/explore/prefs';
import { useMeData, useUnits } from '@/features/me/queries';
import { firstName } from '@/features/reels/format';
import { IS_WEB, markNudged, shouldNudge, useAppActive } from '@/features/reels/playback';
import { useDeleteReel, useHideReel, useReel, useReelList, type ReelFeedKey, type ReelSource } from '@/features/reels/queries';
import { flattenPages } from '@/features/social/queries';
import { ApiError, errorMessage } from '@/lib/api';

type Open = { kind: ReelSheet | 'report' | 'edit' | 'why'; reel: Reel };

const VIEWABILITY = { itemVisiblePercentThreshold: 80 };

/**
 * The reel while it loads: its frame on black, with the rail and the caption
 * in quiet grey where the real ones will be (no spinner over the video).
 */
function ReelSkeleton({ bottomInset }: { bottomInset: number }) {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading the reel" style={StyleSheet.absoluteFill}>
      <View style={{ position: 'absolute', right: 10, bottom: bottomInset + 22, alignItems: 'center', gap: 20 }}>
        <Skeleton width={44} height={44} radius={22} />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} width={34} height={34} radius={17} />
        ))}
      </View>
      <View style={{ position: 'absolute', left: 16, right: 84, bottom: bottomInset + 22, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Skeleton width={36} height={36} radius={18} />
          <Skeleton width="40%" height={15} />
        </View>
        <Skeleton width="88%" height={14} />
        <Skeleton width="62%" height={14} />
      </View>
    </SkeletonOut>
  );
}

/** A full-screen message (removed, offline, can't play) with one way on. */
function Notice({ title, body, action, onAction, onClose }: { title: string; body: string; action?: string; onAction?: () => void; onClose: () => void }) {
  return (
    <View style={styles.notice}>
      <Text accessibilityRole="header" style={{ textAlign: 'center', fontFamily: font.family.semibold, fontSize: 20, lineHeight: 26, color: INK.title }}>
        {title}
      </Text>
      <Text style={{ textAlign: 'center', fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.muted, maxWidth: 300 }}>{body}</Text>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
        {action && onAction ? <NeuButton label={action} icon="refresh" onPress={onAction} /> : null}
        <NeuButton label="Close" onPress={onClose} />
      </View>
    </View>
  );
}

/**
 * The reel player: black, full screen, one reel per page. It carries on
 * through the list it was opened from (`?feed=`, with `&collection=` for a
 * saved collection, or `?repliesOf=` for a reel's form checks), keeps at most
 * three players (the reel on screen and one either side), pauses when you
 * leave or the app goes to the background, and stays muted until you turn
 * sound on once.
 */
export default function ReelPlayer() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string; feed?: string; collection?: string; repliesOf?: string; review?: string }>();
  // `?review=1` (the moderators' review queue): this one reel only, no view counted, no cheer, save or next step.
  const review = params.review === '1';
  const id = params.id ?? '';
  const feedKey: ReelFeedKey = (REEL_FEEDS as readonly string[]).includes(params.feed ?? '') ? (params.feed as ReelFeed) : 'for_you';
  const source: ReelSource = params.repliesOf ? { repliesOf: params.repliesOf } : { feed: feedKey, collection: feedKey === 'saved' ? (params.collection ?? null) : null };
  const first = useReel(id);
  const more = useReelList(source, { frozen: true, enabled: !review });
  const me = useMeData();
  const units = useUnits();
  const prefs = useExplorePrefs();
  const reduce = useReduceMotion();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const hide = useHideReel();
  const del = useDeleteReel();
  const list = useRef<FlatList<string>>(null);

  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [activeId, setActiveId] = useState(id);
  const [gone, setGone] = useState<string[]>([]);
  const [hold, setHold] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [nudge, setNudge] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // The reel you opened, then the rest of its feed after it (or the whole feed when it isn't in it).
  const head = first.data;
  const feedItems = flattenPages(more.data);
  const byId = new Map<string, Reel>();
  for (const r of feedItems) byId.set(r.id, r);
  if (head) byId.set(head.id, head);
  const at = head ? feedItems.findIndex((r) => r.id === head.id) : -1;
  const rest = at >= 0 ? feedItems.slice(at + 1) : feedItems.filter((r) => r.id !== head?.id);
  const ids = head ? (review ? [head.id] : [head.id, ...rest.map((r) => r.id)].filter((x) => !gone.includes(x))) : [];
  const activeIndex = Math.max(0, ids.indexOf(activeId));

  const close = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/explore')), [router]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  // After a reel leaves the list (hidden, deleted), keep the page on screen lined up.
  const count = ids.length;
  useEffect(() => {
    if (size && count) list.current?.scrollToOffset({ offset: activeIndex * size.h, animated: false });
    // Only when the list shrinks or grows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const v = viewableItems.find((t) => t.isViewable);
    if (typeof v?.item === 'string') setActiveId(v.item);
  }, []);

  const onWatched = useCallback(() => {
    if (prefs.moveNudge && shouldNudge()) {
      markNudged();
      setNudge(true);
    }
  }, [prefs.moveNudge]);
  const onSheet = useCallback((kind: ReelSheet, reel: Reel) => setOpen({ kind, reel }), []);
  const onReport = useCallback((reel: Reel) => setOpen({ kind: 'report', reel }), []);

  /** Take reels out of this viewing and move on to the next one. */
  const leave = (removed: string[]) => {
    const left = ids.filter((x) => !removed.includes(x));
    setGone((g) => [...g, ...removed]);
    if (!left.length) return close();
    if (removed.includes(activeId)) {
      const after = ids.slice(activeIndex).find((x) => !removed.includes(x));
      setActiveId(after ?? left[left.length - 1]!);
    }
  };

  const hideReel = (r: Reel, scope: ReelHideInput['scope']) => {
    leave(scope === 'author' ? ids.filter((x) => byId.get(x)?.author.id === r.author.id) : [r.id]);
    setToast(scope === 'author' ? `You won't see ${firstName(r.author.displayName)}'s reels in Explore` : "Got it. You'll see fewer reels like this");
    hide.mutate({ reel: r, scope }, { onError: (e) => setToast(errorMessage(e)) });
  };

  const copyLink = (r: Reel) => {
    void Clipboard.setStringAsync(Linking.createURL(`/reels/${r.id}`))
      .then(() => setToast('Link copied'))
      .catch(() => setToast("Couldn't copy the link"));
  };

  const confirmDelete = (r: Reel) =>
    Alert.alert('Delete this reel?', 'It is removed from Explore, your profile and the Feed. This cannot be undone. Your activity stays.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => del.mutate(r.id, { onSuccess: () => leave([r.id]), onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)) }) },
    ]);

  const replyWithFormCheck = (r: Reel) => router.push({ pathname: '/reels/new', params: { replyTo: r.id } });
  const playFormCheck = (of: Reel, reply: Reel) => {
    setOpen(null);
    router.push({ pathname: '/reels/[id]', params: { id: reply.id, repliesOf: of.id } });
  };

  const menu = (r: Reel): MenuAction[] =>
    review && !r.isMine
      ? [
          { label: 'Copy link', icon: 'share', onPress: () => copyLink(r) },
          { label: 'Report', icon: 'flag', destructive: true, onPress: () => setOpen({ kind: 'report', reel: r }) },
        ]
      : r.isMine
      ? [
          { label: 'Insights', icon: 'trend', onPress: () => router.push({ pathname: '/reels/insights/[id]', params: { id: r.id } }) },
          { label: 'Edit reel', icon: 'edit', onPress: () => setOpen({ kind: 'edit', reel: r }) },
          { label: 'Copy link', icon: 'share', onPress: () => copyLink(r) },
          { label: 'Delete reel', icon: 'trash', destructive: true, onPress: () => confirmDelete(r) },
        ]
      : [
          ...(canReplyWithFormCheck(r, me) ? [{ label: 'Reply with a form check', icon: 'video' as const, onPress: () => replyWithFormCheck(r) }] : []),
          { label: 'Not interested', icon: 'eyeOff', onPress: () => hideReel(r, 'reel') },
          { label: 'Hide this person', icon: 'user', onPress: () => hideReel(r, 'author') },
          ...(r.whyShown ? [{ label: 'Why am I seeing this?', icon: 'info' as const, onPress: () => setOpen({ kind: 'why', reel: r }) }] : []),
          { label: 'Copy link', icon: 'share', onPress: () => copyLink(r) },
          { label: 'Report', icon: 'flag', destructive: true, onPress: () => setOpen({ kind: 'report', reel: r }) },
        ];

  // Swipe down past the first reel (iOS overscroll), or drag the top bar down, to close.
  const onDragEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (e.nativeEvent.contentOffset.y < -90) close();
  };
  const pullDown = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY(18)
    .failOffsetX([-24, 24])
    .onEnd((e) => {
      if (e.translationY > 90) close();
    });

  const canPlay = focused && appActive && !open && !nudge;
  const muted = IS_WEB || !prefs.sound;

  let body: React.ReactNode;
  if (!head && first.isError) {
    const err = first.error;
    body =
      err instanceof ApiError && err.status === 404 ? (
        <Notice title="This reel was removed" body="It may have been deleted, or it's no longer shared with you." onClose={close} />
      ) : err instanceof ApiError && err.isNetwork ? (
        <Notice title="Reels need a connection" body="Check your connection and try again." action="Try again" onAction={() => void first.refetch()} onClose={close} />
      ) : (
        <Notice title="This reel can't play right now" body={errorMessage(err)} action="Try again" onAction={() => void first.refetch()} onClose={close} />
      );
  } else if (!head || !size) {
    body = <ReelSkeleton bottomInset={insets.bottom} />;
  } else {
    body = (
      <FlatList
        ref={list}
        data={ids}
        keyExtractor={(x) => x}
        extraData={[activeIndex, canPlay, muted, hold, byId]}
        renderItem={({ item, index }) => {
          const r = byId.get(item);
          if (!r) return <View style={{ width: size.w, height: size.h }} />;
          return (
            <ReelPage
              reel={r}
              width={size.w}
              height={size.h}
              active={index === activeIndex}
              near={Math.abs(index - activeIndex) <= 1}
              canPlay={canPlay}
              muted={muted}
              autoStart={!reduce || index === 0}
              reduceMotion={reduce}
              overlayHidden={hold}
              bottomInset={insets.bottom}
              units={units}
              onHold={setHold}
              onSheet={onSheet}
              onReport={onReport}
              onWatched={onWatched}
              review={review}
            />
          );
        }}
        pagingEnabled
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        getItemLayout={(_, index) => ({ length: size.h, offset: size.h * index, index })}
        windowSize={3}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        removeClippedSubviews={false}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        onScrollEndDrag={onDragEnd}
        onEndReached={() => {
          if (more.hasNextPage && !more.isFetchingNextPage) void more.fetchNextPage();
        }}
        onEndReachedThreshold={2}
      />
    );
  }

  return (
    <View style={styles.root} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <StatusBar style="light" hidden={hold} />
      {body}

      {hold ? null : (
        <GestureDetector gesture={pullDown}>
          <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
            <LiquidButton variant="clear" size={44} icon="close" accessibilityLabel="Close reels" onPress={close} />
            <View style={{ flex: 1 }} />
            {IS_WEB || !head ? null : prefs.sound ? (
              <LiquidButton variant="clear" size={44} icon="volume" accessibilityLabel="Sound is on. Turn sound off" onPress={() => setExplorePref('sound', false)} />
            ) : (
              <LiquidButton variant="clear" size={44} icon="volumeOff" label="Sound on" accessibilityLabel="Turn sound on" onPress={() => setExplorePref('sound', true)} />
            )}
          </View>
        </GestureDetector>
      )}

      {toast ? (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} pointerEvents="none" style={[styles.toast, { top: insets.top + 66 }]} accessibilityLiveRegion="polite">
          <Text style={{ fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: '#F4F8FC' }}>{toast}</Text>
        </Animated.View>
      ) : null}

      {nudge ? (
        <View style={[styles.nudgeWrap, { paddingBottom: insets.bottom + 24 }]}>
          <Animated.View entering={reduce ? undefined : FadeIn.duration(280)}>
            <GlassCard radius={28} tone="calm" style={{ padding: 22, gap: 16 }}>
              <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 19, lineHeight: 25, color: INK.title }}>
                You&apos;ve watched for 20 minutes. Ready to move?
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <NeuButton
                  label="Record a walk"
                  icon="walk"
                  style={{ flex: 1 }}
                  onPress={() => {
                    setNudge(false);
                    router.push('/record');
                  }}
                />
                <NeuButton label="Keep watching" style={{ flex: 1 }} onPress={() => setNudge(false)} />
              </View>
            </GlassCard>
          </Animated.View>
        </View>
      ) : null}

      {open?.kind === 'more' ? <ActionMenu visible onClose={() => setOpen(null)} actions={menu(open.reel)} /> : null}
      {open?.kind === 'comments' ? <CommentsSheet reel={byId.get(open.reel.id) ?? open.reel} onClose={() => setOpen(null)} /> : null}
      {open?.kind === 'send' ? <SendSheet visible onClose={() => setOpen(null)} share={{ type: 'post', id: open.reel.id }} what="this reel" /> : null}
      {open?.kind === 'report' ? <ReportSheet visible onClose={() => setOpen(null)} targetType="post" targetId={open.reel.id} /> : null}
      {open?.kind === 'edit' ? <EditReelSheet reel={byId.get(open.reel.id) ?? open.reel} onClose={() => setOpen(null)} /> : null}
      {open?.kind === 'save' ? <SaveSheet reel={byId.get(open.reel.id) ?? open.reel} onClose={() => setOpen(null)} /> : null}
      {open?.kind === 'formChecks' ? (
        <FormChecksSheet
          reel={byId.get(open.reel.id) ?? open.reel}
          canReply={canReplyWithFormCheck(open.reel, me)}
          onPlay={(reply) => playFormCheck(open.reel, reply)}
          onReply={() => {
            setOpen(null);
            replyWithFormCheck(open.reel);
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open?.kind === 'why' && open.reel.whyShown ? <WhySheet reason={open.reel.whyShown} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 10 },
  toast: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: 'rgba(20,21,25,0.86)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  notice: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
  nudgeWrap: { position: 'absolute', left: 16, right: 16, bottom: 0 },
});
