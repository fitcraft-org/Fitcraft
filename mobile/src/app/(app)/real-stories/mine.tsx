import { LIFE_STORY_THEME_LABEL, type LifeStory, type LifeStoryKindWord } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { CardWell } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { StoryInsights } from '@/components/real-stories/Insights';
import { HairlineList, readTime, savedAgo, storyDate, StoryThumb, WeekMark } from '@/components/real-stories/Parts';
import { StoryUpdates, UpdateSheet } from '@/components/real-stories/Updates';
import { ReportSheet } from '@/components/ReportSheet';
import { ActionMenu, Avatar, EmptyState, Enter, ErrorState, InlineMessage, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useDeleteLifeStory, useKindWords, useLifeStoryInsights, useMyLifeStory, useUnpublishLifeStory } from '@/features/life-stories/queries';
import { useMeData, useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** Where your story stands, in words. */
function statusLine(s: LifeStory): { icon: IconName; text: string } {
  switch (s.state) {
    case 'draft':
      return { icon: 'edit', text: `Draft · ${savedAgo(s.updatedAt)}` };
    case 'in_review':
      return { icon: 'clock', text: 'With our team · usually within 2 days' };
    case 'needs_changes':
      return { icon: 'info', text: "One change needed before it's published" };
    case 'removed':
      return { icon: 'info', text: 'Removed by our team' };
    case 'published':
      return { icon: 'check', text: s.visibility === 'everyone' ? 'Published · in Explore' : s.visibility === 'followers' ? 'Published · followers can read it' : 'Published · only you can see it' };
  }
}

function KindWordRow({ w, timeZone, onMore }: { w: LifeStoryKindWord; timeZone: string; onMore: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 14 }}>
      <Avatar name={w.from.displayName} url={w.from.avatarUrl} size={38} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>
          {w.from.displayName}
          <Text style={{ fontSize: 13, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta }}> · {storyDate(w.createdAt, timeZone)}</Text>
        </Text>
        <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>{w.body}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`More about the note from ${w.from.displayName}`} onPress={onMore} hitSlop={4} style={styles.more}>
        <Icon name="more" size={18} color={INK.muted} />
      </Pressable>
    </View>
  );
}

/**
 * Your real story: where it stands, how it is doing in plain words, the
 * kind words readers sent (only you see them), and Edit, Unpublish, Delete.
 */
export default function MyLifeStoryScreen() {
  const t = useTheme();
  const router = useRouter();
  const { timeZone } = useToday();
  const me = useMeData();
  const q = useMyLifeStory();
  const s = q.data ?? null;
  const published = s?.state === 'published';
  const words = useKindWords(s?.id ?? '', !!s && s.state !== 'draft');
  const insights = useLifeStoryInsights(s?.id ?? '', published);
  const unpublish = useUnpublishLifeStory();
  const del = useDeleteLifeStory(me.id);
  const [wordMenu, setWordMenu] = useState<LifeStoryKindWord | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const edit = () => s && router.push({ pathname: '/real-stories/write', params: { id: s.id } });
  const confirmUnpublish = () => {
    if (!s) return;
    Alert.alert('Unpublish your story?', "It stays saved and only you can see it. You can share it again any time by choosing who can read it.", [
      { text: 'Keep it published', style: 'cancel' },
      { text: 'Unpublish', onPress: () => unpublish.mutate(s.id, { onError: (e) => Alert.alert("Couldn't unpublish", errorMessage(e)) }) },
    ]);
  };
  const confirmDelete = () => {
    if (!s) return;
    Alert.alert('Delete your story?', "This removes your story, its photos, its updates and the kind words sent to it. It can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          del.mutate(s.id, {
            onSuccess: () => (router.canGoBack() ? router.back() : router.replace('/explore')),
            onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)),
          }),
      },
    ]);
  };

  const status = s ? statusLine(s) : null;
  const list = words.data ?? [];

  return (
    <FrostPage scene="explore" title="Your story" titleIcon="book" fallback="/explore" onRefresh={() => Promise.all([q.refetch(), s && s.state !== 'draft' ? words.refetch() : null, published ? insights.refetch() : null])} contentStyle={{ gap: 34 }}>
      {q.isLoading ? (
        <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your story" style={{ gap: 28 }}>
          <Skeleton height={180} radius={32} />
          <View style={{ flexDirection: 'row', gap: 16 }}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} width="30%" height={56} radius={12} />
            ))}
          </View>
          <Skeleton height={60} radius={12} />
        </SkeletonOut>
      ) : q.isError && !s ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load your story" />
      ) : !s ? (
        <EmptyState icon="book" title="You haven't written your story yet" body="How FitCraft changed your life, in your words. Nothing is published until you say so." action={{ label: 'Start writing', onPress: () => router.push('/real-stories/write') }} />
      ) : (
        <>
          <Enter>
            <PressableScale accessibilityRole="button" accessibilityLabel={`${s.title || 'Untitled story'}. ${status?.text}.${s.featured && published ? ' Story of the week.' : ''} Opens your story`} onPress={() => router.push(`/real-stories/${s.id}`)} scaleTo={0.985} haptic="light">
              <GlassCard radius={32} tone="social" style={{ padding: 22, gap: 16 }}>
                <View style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={[styles.stateWell, { backgroundColor: published ? TONE.reward.soft : s.state === 'needs_changes' || s.state === 'removed' ? 'rgba(255,122,69,0.14)' : TONE.social.soft }]}>
                      <Icon name={status!.icon} size={14} color={published ? TONE.reward.ink : s.state === 'needs_changes' || s.state === 'removed' ? t.colors.warning : TONE.social.ink} />
                    </View>
                    <Text style={{ flex: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>{status!.text}</Text>
                  </View>
                  {s.featured && published ? <WeekMark /> : null}
                </View>
                <View style={{ flexDirection: 'row', gap: 14 }}>
                  <StoryThumb uri={s.coverUrl} />
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <Text numberOfLines={3} style={{ fontSize: 20, lineHeight: 26, letterSpacing: -0.2, fontFamily: t.font.family.semibold, color: INK.title }}>
                      {s.title || 'Untitled story'}
                    </Text>
                    <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>
                      {[LIFE_STORY_THEME_LABEL[s.theme], readTime(s.readMinutes), s.publishedAt ? `Published ${storyDate(s.publishedAt, timeZone)}` : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </View>
                <View style={styles.cardAction}>
                  <Text style={{ flex: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>Read it as others will</Text>
                  <Icon name="arrowRight" size={16} color={TONE.social.ink} />
                </View>
              </GlassCard>
            </PressableScale>
          </Enter>

          {s.state === 'needs_changes' ? (
            <Enter index={1} style={styles.note}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="alert" size={17} color={t.colors.warning} />
                <Text accessibilityRole="header" style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: t.colors.warning }}>
                  Our team's note
                </Text>
              </View>
              <Text style={{ fontSize: 15, lineHeight: 23, color: INK.body }}>{s.mine?.reviewNote || 'One change is needed before your story is published. Edit it and send it again.'}</Text>
              <NeuButton label="Edit your story" icon="edit" wellIcon height={52} onPress={edit} />
            </Enter>
          ) : null}

          {s.state === 'removed' ? (
            <Enter index={1}>
              <InlineMessage tone="warning" text={s.mine?.reviewNote || 'Our team removed your story because it broke the community guidelines. You can edit it and send it again, or delete it.'} />
            </Enter>
          ) : null}

          {published && s.mine ? (
            <Enter index={2}>
              <Section title="How it's doing">
                <StoryInsights story={s} insights={insights.data} loading={insights.isLoading} error={insights.error} onRetry={() => void insights.refetch()} />
              </Section>
            </Enter>
          ) : s.state === 'draft' || s.state === 'in_review' ? (
            <Enter index={2}>
              <Text style={{ marginHorizontal: 2, fontSize: 15, lineHeight: 22, color: INK.muted }}>How many people read it and found it helpful appears here once it is published.</Text>
            </Enter>
          ) : null}

          {published || (s.updates ?? []).length ? (
            <Enter index={3}>
              <Section title="Updates" style={{ gap: 6 }}>
                <StoryUpdates storyId={s.id} updates={s.updates ?? []} canAdd={published} timeZone={timeZone} onAdd={() => setAdding(true)} />
              </Section>
            </Enter>
          ) : null}

          {s.state !== 'draft' ? (
            <Enter index={4}>
              <Section title="Kind words" style={{ gap: 6 }}>
                <Text style={{ marginHorizontal: 2, fontSize: 14, lineHeight: 20, color: INK.muted }}>Private notes from readers. Only you see them.</Text>
                {words.isLoading ? (
                  <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading kind words" style={{ gap: 18, paddingVertical: 12 }}>
                    {[0, 1].map((i) => (
                      <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
                        <Skeleton width={38} height={38} radius={19} />
                        <View style={{ flex: 1, gap: 8 }}>
                          <Skeleton width="40%" height={14} />
                          <Skeleton width="85%" height={14} />
                        </View>
                      </View>
                    ))}
                  </SkeletonOut>
                ) : words.isError ? (
                  <View style={{ gap: 10, paddingTop: 6 }}>
                    <InlineMessage text={errorMessage(words.error)} />
                    <NeuButton label="Try again" icon="refresh" height={44} onPress={() => void words.refetch()} style={{ alignSelf: 'flex-start' }} />
                  </View>
                ) : list.length ? (
                  <Enter>
                    <HairlineList>{list.map((w) => <KindWordRow key={w.id} w={w} timeZone={timeZone} onMore={() => setWordMenu(w)} />)}</HairlineList>
                  </Enter>
                ) : (
                  <Text style={{ marginHorizontal: 2, paddingVertical: 8, fontSize: 15, lineHeight: 22, color: INK.body }}>No kind words yet.</Text>
                )}
              </Section>
            </Enter>
          ) : null}

          <Enter index={5}>
            <Section title="Options" style={{ gap: 6 }}>
              <HairlineList>
                {[
                  <PressableScale key="edit" accessibilityRole="button" accessibilityLabel="Edit your story" onPress={edit} scaleTo={0.985} haptic="light" style={styles.row}>
                    <CardWell icon="edit" tone="action" size={40} />
                    <Text style={styles.rowText}>Edit your story</Text>
                    <Icon name="chevronRight" size={16} color={INK.faint} />
                  </PressableScale>,
                  s.state === 'published' && s.visibility !== 'only_me' ? (
                    <PressableScale key="unpublish" accessibilityRole="button" accessibilityLabel="Unpublish. Only you will see it" accessibilityState={{ busy: unpublish.isPending }} disabled={unpublish.isPending} onPress={confirmUnpublish} scaleTo={0.985} haptic="light" style={styles.row}>
                      <CardWell icon="eyeOff" size={40} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[styles.rowText, { flex: 0 }]}>{unpublish.isPending ? 'Unpublishing…' : 'Unpublish'}</Text>
                        <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>Keeps it saved, visible only to you</Text>
                      </View>
                    </PressableScale>
                  ) : null,
                  <PressableScale key="delete" accessibilityRole="button" accessibilityLabel="Delete your story" accessibilityState={{ busy: del.isPending }} disabled={del.isPending} onPress={confirmDelete} scaleTo={0.985} haptic="light" style={styles.row}>
                    <View style={styles.dangerWell}>
                      <Icon name="trash" size={18} color={t.colors.danger} />
                    </View>
                    <Text style={[styles.rowText, { color: t.colors.danger }]}>{del.isPending ? 'Deleting…' : 'Delete your story'}</Text>
                  </PressableScale>,
                ]}
              </HairlineList>
            </Section>
          </Enter>
        </>
      )}

      <ActionMenu
        visible={!!wordMenu}
        onClose={() => setWordMenu(null)}
        title={wordMenu ? `From ${wordMenu.from.displayName}` : undefined}
        actions={wordMenu ? [{ label: 'Report this note', icon: 'flag', onPress: () => setReporting(wordMenu.id) }] : []}
      />
      <ReportSheet visible={!!reporting} onClose={() => setReporting(null)} targetType="kind_word" targetId={reporting ?? ''} />
      {s && published ? <UpdateSheet storyId={s.id} visibility={s.visibility} visible={adding} onClose={() => setAdding(false)} /> : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  cardAction: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
  note: { gap: 12, padding: 18, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,122,69,0.28)', backgroundColor: 'rgba(255,122,69,0.06)' },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -10, marginRight: -10 },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  rowText: { flex: 1, fontSize: 16, lineHeight: 21, color: INK.title },
  stateWell: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  dangerWell: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,92,82,0.12)', borderWidth: 1, borderColor: 'rgba(255,92,82,0.2)' },
});
