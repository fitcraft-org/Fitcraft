import type { Story, StoryGroup } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { ReportSheet } from '@/components/ReportSheet';
import { RouteMap } from '@/components/RouteMap';
import { ActionMenu, Avatar, Button, ErrorState, IconButton, SampleTag, Sheet, Skeleton, Text } from '@/components/ui';
import { useUnits } from '@/features/me/queries';
import { STORY_GRADIENTS, useDeleteStory, useStories, useStoryViewers, useViewStory } from '@/features/stories/queries';
import { errorMessage } from '@/lib/api';
import { formatDistance, formatDuration, formatRelative, sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

const DURATION = 6000;

/** One segment of the progress bar at the top. */
function Bar({ state, progress }: { state: 'done' | 'active' | 'todo'; progress: ReturnType<typeof useSharedValue<number>> }) {
  const fill = useAnimatedStyle(() => ({ width: `${(state === 'done' ? 1 : state === 'todo' ? 0 : progress.get()) * 100}%` }));
  return (
    <View style={styles.bar}>
      <Animated.View style={[styles.barFill, fill]} />
    </View>
  );
}

function StoryBody({ s }: { s: Story }) {
  const t = useTheme();
  const units = useUnits();
  const router = useRouter();
  const { width } = useWindowDimensions();
  if (s.kind === 'photo' && s.mediaUrl) {
    return <Image source={{ uri: s.mediaUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityLabel={s.body || 'Story photo'} />;
  }
  const colors = STORY_GRADIENTS[s.background ?? (s.kind === 'activity' ? 'dusk' : 'bloom')] ?? STORY_GRADIENTS.bloom!;
  return (
    <View style={StyleSheet.absoluteFill}>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {s.kind === 'text' ? (
        <View style={styles.center}>
          <Text variant="display" align="center" style={{ fontSize: 34, lineHeight: 42, color: '#FFFFFF', paddingHorizontal: 28 }}>
            {s.body}
          </Text>
        </View>
      ) : s.activity ? (
        <View style={[styles.center, { gap: t.space[4], paddingHorizontal: 24 }]}>
          <Text variant="smallStrong" style={{ color: 'rgba(255,255,255,0.8)' }}>
            {sportLabel(s.activity.sport)}
          </Text>
          <Text variant="title" align="center" style={{ color: '#FFFFFF', fontSize: 30, lineHeight: 34 }}>
            {s.activity.title}
          </Text>
          {s.activity.polyline ? (
            <View style={{ width: width - 48, borderRadius: 28, overflow: 'hidden' }}>
              <RouteMap polyline={s.activity.polyline} height={Math.min(320, width * 0.8)} markers />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 28 }}>
            {s.activity.distanceM > 0 ? (
              <View style={{ alignItems: 'center' }}>
                <Text variant="hero" style={{ color: '#FFFFFF', fontSize: 40, lineHeight: 44 }}>
                  {formatDistance(s.activity.distanceM, units)}
                </Text>
                <Text variant="caption" style={{ fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.75)' }}>
                  Distance
                </Text>
              </View>
            ) : null}
            <View style={{ alignItems: 'center' }}>
              <Text variant="hero" style={{ color: '#FFFFFF', fontSize: 40, lineHeight: 44 }}>
                {formatDuration(s.activity.movingSeconds)}
              </Text>
              <Text variant="caption" style={{ fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.75)' }}>
                Time
              </Text>
            </View>
          </View>
          <Button label="View activity" variant="white" size="sm" onPress={() => router.push(`/activity/${s.activity!.id}`)} />
        </View>
      ) : null}
    </View>
  );
}

/** Full-screen stories: tap right for next, left for previous, hold to pause, swipe down to close. */
export default function StoryViewer() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { start } = useLocalSearchParams<{ start?: string }>();
  const q = useStories();
  // Freeze the order for this viewing, so groups don't jump as stories are marked seen.
  const [groups, setGroups] = useState<StoryGroup[] | null>(null);
  useEffect(() => {
    if (!groups && q.data) {
      const id = setTimeout(() => setGroups(q.data), 0);
      return () => clearTimeout(id);
    }
  }, [groups, q.data]);
  const initialGroup = useMemo(() => Math.max(0, groups?.findIndex((g) => g.author.id === start) ?? 0), [groups, start]);
  const [pos, setPos] = useState<{ g: number; s: number } | null>(null);
  const g = pos?.g ?? initialGroup;
  const group = groups?.[g];
  const sIndex = pos ? pos.s : Math.max(0, group?.stories.findIndex((x) => !x.viewed) ?? 0);
  const story = group?.stories[sIndex];
  const view = useViewStory();
  const del = useDeleteStory();
  const [menu, setMenu] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const viewers = useStoryViewers(viewersOpen && story ? story.id : null);
  const progress = useSharedValue(0);
  const dragY = useSharedValue(0);

  const close = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['stories'] });
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [qc, router]);

  const next = useCallback(() => {
    if (!groups || !group) return;
    if (sIndex < group.stories.length - 1) setPos({ g, s: sIndex + 1 });
    else if (g < groups.length - 1) {
      const ng = groups[g + 1]!;
      setPos({ g: g + 1, s: Math.max(0, ng.stories.findIndex((x) => !x.viewed)) });
    } else close();
  }, [groups, group, g, sIndex, close]);

  const prev = useCallback(() => {
    if (!groups) return;
    if (sIndex > 0) setPos({ g, s: sIndex - 1 });
    else if (g > 0) setPos({ g: g - 1, s: groups[g - 1]!.stories.length - 1 });
    else progress.set(0);
  }, [groups, g, sIndex, progress]);

  // Play the current story; mark it seen.
  const storyId = story?.id;
  const isMine = story?.isMine;
  useEffect(() => {
    if (!storyId) return;
    progress.set(0);
    progress.set(withTiming(1, { duration: DURATION, easing: Easing.linear }, (done) => {
      if (done) runOnJS(next)();
    }));
    if (!isMine) view.mutate(storyId);
    return () => cancelAnimation(progress);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only when the story changes
  }, [storyId]);

  const pause = () => cancelAnimation(progress);
  const resume = () => {
    const left = (1 - progress.get()) * DURATION;
    progress.set(withTiming(1, { duration: left, easing: Easing.linear }, (done) => {
      if (done) runOnJS(next)();
    }));
  };

  const swipe = Gesture.Pan()
    .activeOffsetY(15)
    .onUpdate((e) => {
      dragY.set(Math.max(0, e.translationY));
    })
    .onEnd((e) => {
      if (e.translationY > 120) runOnJS(close)();
      else dragY.set(withTiming(0));
    });
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.get() }], opacity: 1 - Math.min(0.5, dragY.get() / 600) }));

  if (!groups || !group || !story) {
    // Still on its way: the story's top bar in quiet grey, where the real one will be. Otherwise say why, with a way out.
    const waiting = q.isLoading || (!!q.data && !groups);
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {waiting ? (
          <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading stories" style={[styles.header, { top: insets.top }]}>
            <View style={styles.bars}>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} height={3} radius={2} style={{ flex: 1 }} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 52 }}>
              <Skeleton width={36} height={36} radius={18} />
              <View style={{ flex: 1, gap: 6 }}>
                <Skeleton width="42%" height={14} />
                <Skeleton width="24%" height={12} />
              </View>
            </View>
          </View>
        ) : (
          <View style={[styles.center, { paddingHorizontal: 24 }]}>
            {q.isError ? (
              <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load stories" />
            ) : (
              <Text tone="subtle" style={{ textAlign: 'center' }}>
                No stories right now.
              </Text>
            )}
          </View>
        )}
        <View style={{ position: 'absolute', top: insets.top + 10 + 13, right: 12 }}>
          <IconButton icon="close" accessibilityLabel="Close stories" color="#FFFFFF" onPress={close} />
        </View>
      </View>
    );
  }

  return (
    <GestureDetector gesture={swipe}>
      <Animated.View style={[{ flex: 1, backgroundColor: '#000' }, dragStyle]}>
        <View style={[StyleSheet.absoluteFill, { borderRadius: 18, overflow: 'hidden', top: insets.top }]}>
          <StoryBody s={story} />
          <LinearGradient colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0)']} style={styles.topShade} pointerEvents="none" />
          <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)']} style={styles.bottomShade} pointerEvents="none" />

          {/* Tap zones: left goes back, right goes forward; holding pauses. */}
          <View style={StyleSheet.absoluteFill}>
            <View style={{ flex: 1, flexDirection: 'row' }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous story" style={{ flex: 3 }} onPress={prev} onLongPress={pause} onPressOut={resume} delayLongPress={200} />
              <Pressable accessibilityRole="button" accessibilityLabel="Next story" style={{ flex: 7 }} onPress={next} onLongPress={pause} onPressOut={resume} delayLongPress={200} />
            </View>
          </View>

          <View style={[styles.header]} pointerEvents="box-none">
            <View style={styles.bars}>
              {group.stories.map((x, i) => (
                <Bar key={x.id} state={i < sIndex ? 'done' : i === sIndex ? 'active' : 'todo'} progress={progress} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={`${group.author.displayName}, view profile`} onPress={() => router.push(`/users/${group.author.handle}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <Avatar name={group.author.displayName} url={group.author.avatarUrl} size={36} />
                <View style={{ flex: 1 }}>
                  <Text variant="smallStrong" style={{ color: '#FFFFFF' }} numberOfLines={1}>
                    {group.isMine ? 'Your story' : group.author.displayName}
                  </Text>
                  <Text variant="caption" style={{ fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.75)' }}>
                    {formatRelative(story.createdAt)}
                  </Text>
                </View>
              </Pressable>
              {story.isDemo ? <SampleTag /> : null}
              <IconButton icon="more" accessibilityLabel="Story options" color="#FFFFFF" onPress={() => (pause(), setMenu(true))} />
              <IconButton icon="close" accessibilityLabel="Close stories" color="#FFFFFF" onPress={close} />
            </View>
          </View>

          <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]} pointerEvents="box-none">
            {story.kind === 'photo' && story.body ? (
              <Text style={{ color: '#FFFFFF', fontSize: 17, lineHeight: 24 }}>{story.body}</Text>
            ) : story.kind === 'activity' && story.body ? (
              <Text style={{ color: '#FFFFFF', fontSize: 17, lineHeight: 24 }}>{story.body}</Text>
            ) : null}
            {story.isMine ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Seen by ${story.viewCount ?? 0}`} onPress={() => (pause(), setViewersOpen(true))} style={styles.seen}>
                <Icon name="users" size={16} color="#FFFFFF" />
                <Text variant="smallStrong" style={{ color: '#FFFFFF' }}>
                  Seen by {story.viewCount ?? 0}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <ActionMenu
          visible={menu}
          onClose={() => (setMenu(false), resume())}
          actions={
            story.isMine
              ? [
                  {
                    label: 'Delete story',
                    icon: 'trash',
                    destructive: true,
                    onPress: () =>
                      del.mutate(story.id, {
                        onSuccess: close,
                        onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)),
                      }),
                  },
                ]
              : [{ label: 'Report', icon: 'flag', onPress: () => (pause(), setReporting(true)) }]
          }
        />
        <ReportSheet visible={reporting} onClose={() => (setReporting(false), resume())} targetType="story" targetId={story.id} />
        <Sheet visible={viewersOpen} onClose={() => (setViewersOpen(false), resume())} title={`Seen by ${story.viewCount ?? 0}`}>
          <View style={{ gap: t.space[2] }}>
            {viewers.data?.viewers.length ? (
              viewers.data.viewers.map((u) => (
                <View key={u.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Avatar name={u.displayName} url={u.avatarUrl} size={36} />
                  <Text variant="bodyStrong">{u.displayName}</Text>
                </View>
              ))
            ) : (
              <Text tone="subtle">No views yet.</Text>
            )}
          </View>
        </Sheet>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, height: 140 },
  bottomShade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 200 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12, paddingTop: 10, gap: 10 },
  bars: { flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  barFill: { height: 3, backgroundColor: '#FFFFFF' },
  footer: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 18, gap: 12 },
  seen: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.35)' },
});
