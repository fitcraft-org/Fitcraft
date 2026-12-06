import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FrostPage } from '@/components/frost/FrostPage';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { StoryArticle } from '@/components/real-stories/StoryArticle';
import { Enter, ErrorState, InlineMessage, Skeleton, SkeletonOut } from '@/components/ui';
import { ago, firstName, VISIBILITY_LABEL } from '@/features/admin/format';
import { AlreadyReviewed, DecisionPanel, DecisionSheet, DoneState, FlagList, NotStaff, ReviewHeader, successHaptic, type Decision } from '@/features/admin/Parts';
import { decisionError, isStaff, useReviewStories, useStoryDecision } from '@/features/admin/queries';
import { useMeData, useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';

type Key = 'approve' | 'needs_changes' | 'remove';
type Done = { key: Key | 'feature'; name: string; everyone: boolean };

const DONE: Record<Done['key'], (d: Done) => { title: string; body: string }> = {
  approve: (d) => ({
    title: 'Published',
    body: d.everyone ? `${d.name}'s story is live and can appear in Explore. ${d.name} has been told.` : `${d.name}'s story is published for the people they chose. ${d.name} has been told.`,
  }),
  feature: (d) => ({ title: 'Story of the week', body: `${d.name}'s story now leads Real stories in Explore. ${d.name} has been told.` }),
  needs_changes: (d) => ({ title: 'Sent back', body: `${d.name} sees your note and can change the story. It comes back here when they send it again.` }),
  remove: (d) => ({ title: 'Removed', body: `${d.name} sees the story as removed. It won't appear in Explore.` }),
};

/**
 * One real story waiting for review: what was flagged, the story exactly as
 * readers will see it, and the decision (approve, ask for a change, remove).
 */
export default function StoryReview() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const me = useMeData();
  const staff = isStaff(me.role);
  const { timeZone } = useToday();
  const { id } = useLocalSearchParams<{ id: string }>();
  const storyId = String(id ?? '');
  const list = useReviewStories(staff);
  const item = list.data?.find((x) => x.story.id === storyId);
  const decide = useStoryDecision(storyId);
  const feature = useStoryDecision(storyId);
  const [picked, setPicked] = useState<Decision<Key> | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const toQueue = () => (router.canGoBack() ? router.back() : router.replace('/admin/review'));

  if (!staff) {
    return (
      <FrostPage fallback="/settings">
        <NotStaff onBack={toQueue} />
      </FrostPage>
    );
  }

  if (done) {
    const next = list.data?.find((x) => x.story.id !== storyId);
    const copy = DONE[done.key](done);
    return (
      <FrostPage fallback="/admin/review" hideBack>
        <DoneState
          title={copy.title}
          body={copy.body}
          actions={[
            ...(next ? [{ label: 'Next story', icon: 'arrowRight' as const, primary: true, onPress: () => router.replace(`/admin/story/${next.story.id}`) }] : []),
            ...(done.key === 'approve' && done.everyone
              ? [
                  {
                    label: 'Make it Story of the week',
                    icon: 'sparkle' as const,
                    busy: feature.isPending,
                    onPress: () =>
                      feature.mutate(
                        { decision: 'feature' },
                        {
                          onSuccess: () => {
                            successHaptic();
                            setDone({ ...done, key: 'feature' });
                          },
                        },
                      ),
                  },
                ]
              : []),
            { label: 'Back to the queue', icon: 'list' as const, primary: !next, onPress: toQueue },
          ]}
        />
        {feature.isError ? <InlineMessage text={`Couldn't make it Story of the week. ${decisionError(feature.error, done.name) ?? errorMessage(feature.error)}`} /> : null}
      </FrostPage>
    );
  }

  if (!item) {
    return (
      <FrostPage fallback="/admin/review" onRefresh={() => list.refetch()}>
        {list.isLoading ? (
          <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading the story" style={{ gap: 16 }}>
            <Skeleton width="60%" height={30} />
            <Skeleton width="80%" height={15} />
            <Skeleton height={260} radius={28} />
            <Skeleton width="90%" height={26} />
            <Skeleton height={16} />
            <Skeleton width="70%" height={16} />
          </SkeletonOut>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} title="Couldn't load the queue" />
        ) : (
          <AlreadyReviewed onBack={toQueue} />
        )}
      </FrostPage>
    );
  }

  const s = item.story;
  const name = firstName(s.author.displayName);
  const everyone = s.visibility === 'everyone';
  const decisions: Decision<Key>[] = [
    {
      key: 'approve',
      primary: true,
      label: 'Approve and publish',
      icon: 'check',
      note: 'optional',
      noteLabel: 'Note (optional). It is kept with the decision.',
      body: everyone ? `It's published and can appear in Explore. ${name} is told.` : `It's published for ${s.visibility === 'followers' ? `${name}'s followers` : `${name} only`}. ${name} is told.`,
    },
    {
      key: 'needs_changes',
      label: 'Ask for a change',
      icon: 'edit',
      note: 'required',
      noteLabel: `What should ${name} change? They'll see this.`,
      notePlaceholder: 'Be specific and kind. For example: please take out the part about stopping your medication, or say you did it with your doctor.',
      body: `It goes back to ${name} with your note. Nothing is published until they change it.`,
    },
    {
      key: 'remove',
      danger: true,
      label: 'Remove the story',
      icon: 'trash',
      note: 'optional',
      noteLabel: 'Note (optional). It is kept with the decision.',
      body: `${name} sees it as removed. It never appears in Explore.`,
      confirm: { title: 'Remove this story?', body: `${name} will see it as removed. This can't be undone in the app.`, button: 'Remove' },
    },
  ];

  const submit = (note: string | undefined) => {
    if (!picked) return;
    const key = picked.key;
    decide.mutate(
      { decision: key, note },
      {
        onSuccess: () => {
          successHaptic();
          setPicked(null);
          setDone({ key, name, everyone });
        },
      },
    );
  };

  return (
    <FrostPage fallback="/admin/review" contentStyle={{ gap: 30 }} onRefresh={() => list.refetch()}>
      <Enter>
        <ReviewHeader title="Story review" line={`${s.author.displayName} · sent ${ago(item.submittedAt ?? s.updatedAt)} · ${VISIBILITY_LABEL[s.visibility]}${s.isDemo ? ' · Sample' : ''}`} />
      </Enter>

      <Enter index={1}>
        <FlagList flags={item.flags} />
      </Enter>

      <View style={{ gap: 14 }}>
        <SectionLabel title="As readers will see it" style={{ marginHorizontal: 2 }} />
        {/* The article is full-bleed like the reader; without a cover it skips the reader's room for the top buttons. */}
        <View style={{ marginHorizontal: -20, marginTop: s.coverUrl ? 0 : -(insets.top + 72) }}>
          <StoryArticle story={s} timeZone={timeZone} preview onAuthor={() => router.push(`/users/${s.author.handle}`)} />
        </View>
      </View>

      <DecisionPanel decisions={decisions} onPick={setPicked} busy={decide.isPending ? (decide.variables?.decision as Key) : null} />

      <DecisionSheet
        decision={picked}
        onClose={() => {
          setPicked(null);
          decide.reset();
        }}
        onSubmit={submit}
        pending={decide.isPending}
        error={decide.isError ? (decisionError(decide.error, name) ?? errorMessage(decide.error)) : null}
      />
    </FrostPage>
  );
}
