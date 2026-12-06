import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { storyDate } from '@/components/real-stories/Parts';
import { Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { NavRow } from '@/components/vault/VaultUi';
import { ago, firstName } from '@/features/admin/format';
import { AlreadyReviewed, DecisionPanel, DecisionSheet, DoneState, FlagList, HAIRLINE, NotStaff, ReviewHeader, successHaptic, type Decision } from '@/features/admin/Parts';
import { decisionError, isStaff, useReviewUpdates, useUpdateDecision } from '@/features/admin/queries';
import { useMeData, useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

type Key = 'approve' | 'needs_changes';

const paragraphs = (body: string) =>
  body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

/**
 * A "6 months later" update waiting for review: what was flagged, the update
 * as readers will see it under the story, and approve or ask for a change.
 */
export default function UpdateReview() {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const staff = isStaff(me.role);
  const { timeZone } = useToday();
  const { id } = useLocalSearchParams<{ id: string }>();
  const updateId = String(id ?? '');
  const list = useReviewUpdates(staff);
  const item = list.data?.find((x) => x.update.id === updateId);
  const decide = useUpdateDecision(updateId);
  const [picked, setPicked] = useState<Decision<Key> | null>(null);
  const [done, setDone] = useState<{ key: Key; name: string } | null>(null);
  const toQueue = () => (router.canGoBack() ? router.back() : router.replace('/admin/review'));

  if (!staff) {
    return (
      <FrostPage fallback="/settings">
        <NotStaff onBack={toQueue} />
      </FrostPage>
    );
  }

  if (done) {
    const next = list.data?.find((x) => x.update.id !== updateId);
    return (
      <FrostPage fallback="/admin/review" hideBack>
        <DoneState
          title={done.key === 'approve' ? 'Published' : 'Sent back'}
          body={
            done.key === 'approve'
              ? `Readers now see the update under ${done.name}'s story, and people it helped are told.`
              : `${done.name} sees your note and can change the update. It comes back here when they send it again.`
          }
          actions={[
            ...(next ? [{ label: 'Next update', icon: 'arrowRight' as const, primary: true, onPress: () => router.replace(`/admin/update/${next.update.id}`) }] : []),
            { label: 'Back to the queue', icon: 'list' as const, primary: !next, onPress: toQueue },
          ]}
        />
      </FrostPage>
    );
  }

  if (!item) {
    return (
      <FrostPage fallback="/admin/review" onRefresh={() => list.refetch()}>
        {list.isLoading ? (
          <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading the update" style={{ gap: 16 }}>
            <Skeleton width="60%" height={30} />
            <Skeleton width="80%" height={15} />
            <Skeleton width="50%" height={22} />
            <Skeleton height={16} />
            <Skeleton width="85%" height={16} />
          </SkeletonOut>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} title="Couldn't load the queue" />
        ) : (
          <AlreadyReviewed onBack={toQueue} />
        )}
      </FrostPage>
    );
  }

  const u = item.update;
  const name = firstName(item.author.displayName);
  const decisions: Decision<Key>[] = [
    {
      key: 'approve',
      primary: true,
      label: 'Approve and publish',
      icon: 'check',
      note: 'optional',
      noteLabel: 'Note (optional). It is kept with the decision.',
      body: `Readers see it under ${name}'s story, and people it helped are told.`,
    },
    {
      key: 'needs_changes',
      label: 'Ask for a change',
      icon: 'edit',
      note: 'required',
      noteLabel: `What should ${name} change? They'll see this.`,
      notePlaceholder: 'Be specific and kind. For example: please say this worked for you, rather than that it will work for everyone.',
      body: `It goes back to ${name} with your note. Nothing is published until they change it.`,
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
          setDone({ key, name });
        },
      },
    );
  };

  return (
    <FrostPage fallback="/admin/review" contentStyle={{ gap: 30 }} onRefresh={() => list.refetch()}>
      <Enter>
        <ReviewHeader title="Update review" line={`${item.author.displayName} · on “${item.storyTitle}” · sent ${ago(u.createdAt)}`} />
      </Enter>

      <Enter index={1}>
        <FlagList flags={item.flags} emptyText="Updates to stories for everyone are read before readers see them." />
      </Enter>

      <View style={{ gap: 14 }}>
        <SectionLabel title="As readers will see it" style={{ marginHorizontal: 2 }} />
        <View style={{ gap: 10, paddingTop: 16, borderTopWidth: 1, borderTopColor: HAIRLINE }}>
          <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 20, lineHeight: 26, color: INK.title }}>
            {u.title || 'Update'}
          </Text>
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>{storyDate(u.createdAt, timeZone)}</Text>
          {paragraphs(u.body).map((p, k) => (
            <Text key={k} style={{ fontFamily: t.font.family.regular, fontSize: 16, lineHeight: 26, color: INK.body }}>
              {p}
            </Text>
          ))}
        </View>
        <NavRow icon="book" title="Read the whole story" body={item.storyTitle} onPress={() => router.push(`/real-stories/${item.storyId}`)} />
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
