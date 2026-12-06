import { REEL_TOPIC_LABEL } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { StatsText } from '@/components/reels/Parts';
import { ReelHero } from '@/components/reels/ReelHero';
import { Enter, ErrorState, InlineMessage, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { ago, firstName, VISIBILITY_LABEL } from '@/features/admin/format';
import { AlreadyReviewed, DecisionPanel, DecisionSheet, DoneState, FlagList, NotStaff, ReviewHeader, Rows, successHaptic, type Decision } from '@/features/admin/Parts';
import { AUTO_HELD, decisionError, isAutoHeld, isStaff, useReelDecision, useReviewReels, type ReelQueue } from '@/features/admin/queries';
import { useMeData, useUnits } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

type Key = 'approve' | 'hold' | 'remove';

/** A label and its value, one row of the details list. */
function Detail({ label, children }: { label: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: 4, paddingVertical: 12 }}>
      <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>{label}</Text>
      {typeof children === 'string' ? <Text style={{ fontFamily: t.font.family.regular, fontSize: 16, lineHeight: 23, color: INK.body }}>{children}</Text> : children}
    </View>
  );
}

const DONE: Record<Key, (name: string) => { title: string; body: string }> = {
  approve: (name) => ({ title: 'In Explore', body: `${name}'s reel can now appear in Explore. ${name} has been told.` }),
  hold: (name) => ({ title: 'Held from Explore', body: `Followers still see it, and ${name} sees your note.` }),
  remove: () => ({ title: 'Removed', body: 'The reel is taken down for everyone, followers too.' }),
};

/**
 * A reel waiting for Explore (or held from it): what was flagged, the reel as
 * members see it in Explore (tap to watch full screen with sound), its
 * details, and approve, hold or remove.
 */
export default function ReelReview() {
  const t = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const me = useMeData();
  const units = useUnits();
  const staff = isStaff(me.role);
  const params = useLocalSearchParams<{ id: string; state?: string }>();
  const reelId = String(params.id ?? '');
  const queue: ReelQueue = params.state === 'held' ? 'held' : 'pending';
  const list = useReviewReels(queue, staff);
  const item = list.data?.find((x) => x.reel.id === reelId);
  const decide = useReelDecision(reelId);
  const [picked, setPicked] = useState<Decision<Key> | null>(null);
  const [done, setDone] = useState<{ key: Key; name: string } | null>(null);
  const toQueue = () => (router.canGoBack() ? router.back() : router.replace(queue === 'held' ? '/admin/held' : '/admin/review'));

  if (!staff) {
    return (
      <FrostPage fallback="/settings">
        <NotStaff onBack={toQueue} />
      </FrostPage>
    );
  }

  if (done) {
    const next = list.data?.find((x) => x.reel.id !== reelId);
    const copy = DONE[done.key](done.name);
    return (
      <FrostPage fallback="/admin/review" hideBack>
        <DoneState
          title={copy.title}
          body={copy.body}
          actions={[
            ...(next ? [{ label: 'Next reel', icon: 'arrowRight' as const, primary: true, onPress: () => router.replace({ pathname: '/admin/reel/[id]', params: { id: next.reel.id, state: queue } }) }] : []),
            { label: queue === 'held' ? 'Back to held reels' : 'Back to the queue', icon: 'list' as const, primary: !next, onPress: toQueue },
          ]}
        />
      </FrostPage>
    );
  }

  if (!item) {
    return (
      <FrostPage fallback="/admin/review" onRefresh={() => list.refetch()}>
        {list.isLoading ? (
          <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading the reel" style={{ gap: 16 }}>
            <Skeleton width="60%" height={30} />
            <Skeleton width="80%" height={15} />
            <Skeleton height={360} radius={32} />
          </SkeletonOut>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} title="Couldn't load the queue" />
        ) : (
          <AlreadyReviewed onBack={toQueue} />
        )}
      </FrostPage>
    );
  }

  const r = item.reel;
  const name = firstName(r.author.displayName);
  const held = item.exploreState === 'held';
  const auto = isAutoHeld(item);
  const heroWidth = Math.min(width - 40, 440);
  const decisions: Decision<Key>[] = [
    {
      key: 'approve',
      primary: true,
      label: 'Approve for Explore',
      icon: 'check',
      note: 'optional',
      noteLabel: 'Note (optional). It is kept with the decision.',
      body: `It can appear in Explore. ${name} is told.`,
    },
    // A reel a moderator already held isn't held again; one the automatic check held can be kept held with a note.
    ...(held && !auto
      ? []
      : [
          {
            key: 'hold' as const,
            label: auto ? 'Keep it held' : 'Hold from Explore',
            icon: 'eyeOff' as const,
            note: 'required' as const,
            noteLabel: `Why is it held? ${name} sees this.`,
            notePlaceholder: 'Be specific and kind. For example: the caption says this cures back pain. Change the caption and we will look again.',
            body: `It stays out of Explore. Followers still see it, and ${name} sees your note.`,
          },
        ]),
    {
      key: 'remove',
      danger: true,
      label: 'Remove the reel',
      icon: 'trash',
      note: 'optional',
      noteLabel: 'Note (optional). It is kept with the decision.',
      body: 'It is taken down for everyone, followers too.',
      confirm: { title: 'Remove this reel?', body: `It will be taken down for everyone, ${name}'s followers too. This can't be undone in the app.`, button: 'Remove' },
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
    <FrostPage fallback={queue === 'held' ? '/admin/held' : '/admin/review'} contentStyle={{ gap: 30 }} onRefresh={() => list.refetch()}>
      <Enter>
        <ReviewHeader title="Reel review" line={`${r.author.displayName} · posted ${ago(r.createdAt)} · ${VISIBILITY_LABEL[r.visibility]}${r.isDemo ? ' · Sample' : ''}`} />
      </Enter>

      <Enter index={1}>
        <View style={{ gap: 14 }}>
          <InlineMessage
            tone={held ? 'warning' : 'info'}
            icon={held ? 'eyeOff' : 'clock'}
            text={
              auto
                ? `${AUTO_HELD}${r.exploreNote ? `: ${r.exploreNote}` : '.'} No one has looked at it yet.${/followers/i.test(r.exploreNote ?? '') ? '' : ' Followers still see it.'}`
                : held
                  ? `Held from Explore${r.exploreNote ? `: ${r.exploreNote}` : '.'}${/followers/i.test(r.exploreNote ?? '') ? '' : ' Followers still see it.'}`
                  : 'Waiting for Explore. Followers can already see it.'
            }
          />
          <FlagList flags={item.flags} emptyText="A member's reels are checked before they join Explore until three have been approved." />
        </View>
      </Enter>

      <View style={{ gap: 14 }}>
        <SectionLabel title="As members will see it" style={{ marginHorizontal: 2 }} />
        <View style={{ alignItems: 'center' }}>
          <ReelHero reel={r} width={heroWidth} units={units} onPress={() => router.push({ pathname: '/reels/[id]', params: { id: r.id, review: '1' } })} />
        </View>
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta, marginHorizontal: 2 }}>Tap the reel to watch it full screen, with sound.</Text>
        <Rows>
          {[
            <Detail key="caption" label="Caption">
              {r.caption || 'No caption'}
            </Detail>,
            r.topics.length ? (
              <Detail key="topics" label="Topics">
                {r.topics.map((x) => REEL_TOPIC_LABEL[x]).join(', ')}
              </Detail>
            ) : null,
            r.stats ? (
              <Detail key="stats" label="Stats from the linked activity">
                <StatsText stats={r.stats} units={units} size={15} />
              </Detail>
            ) : null,
            r.nextStep ? (
              <Detail key="next" label="Next step button">
                {`${r.nextStep.label} · ${r.nextStep.title}`}
              </Detail>
            ) : null,
            r.replyTo ? (
              <Detail key="reply" label="Form check">
                {`A verified expert's form check for ${r.replyTo.authorName}'s reel`}
              </Detail>
            ) : null,
            <Detail key="comments" label="Comments">
              {r.allowComments ? 'On' : 'Off'}
            </Detail>,
          ]}
        </Rows>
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
