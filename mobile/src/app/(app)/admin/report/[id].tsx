import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View, useWindowDimensions } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { PlayMark, TILE } from '@/components/reels/Parts';
import { Enter, ErrorState, InlineMessage, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { NavRow } from '@/components/vault/VaultUi';
import { ago, reasonLabel, targetNoun } from '@/features/admin/format';
import { AlreadyReviewed, DecisionPanel, DoneState, HAIRLINE, NotStaff, ReviewHeader, Rows, successHaptic, type Decision } from '@/features/admin/Parts';
import { decisionError, isStaff, useOpenReports, useReportAction, type ReportAction, type ReportGroup } from '@/features/admin/queries';
import { useMeData } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** Where a moderator can see the reported thing in the app, when it has a page of its own. */
function openHref(g: ReportGroup): Href | null {
  const { type, id, preview, videoUrl } = g.target;
  // A reel opens in the player's review mode: no view recorded, no cheer, save or next step.
  if (type === 'post') return videoUrl ? { pathname: '/reels/[id]', params: { id, review: '1' } } : `/post/${id}`;
  if (type === 'life_story') return `/real-stories/${id}`;
  if (type === 'activity') return `/activity/${id}`;
  if (type === 'user') {
    const handle = /^@(\S+)/.exec(preview)?.[1];
    return handle ? `/users/${handle}` : null;
  }
  return null;
}

/** What hiding or removing does to each kind of thing (backend `admin.service.ts` › actOnReport). */
function takeDown(type: string): { hide: string; remove: string } | null {
  if (type === 'life_story') return { hide: 'The story is taken down for everyone and leaves Explore.', remove: 'The story is taken down for everyone and leaves Explore.' };
  if (type === 'message') return { hide: 'The message is deleted for everyone in the chat.', remove: 'The message is deleted for everyone in the chat.' };
  if (type === 'post' || type === 'comment' || type === 'story' || type === 'kind_word') {
    return {
      hide: 'Members stop seeing it. Use this when it might break the rules.',
      remove: 'It is taken down for everyone and recorded as removed. Use this when it clearly breaks the rules.',
    };
  }
  // Accounts and activities can't be hidden from here: dismiss, or suspend the account.
  return null;
}

const DONE: Record<ReportAction, { title: string; body: string }> = {
  hide: { title: 'Hidden', body: 'Members no longer see it. Every open report on it is closed.' },
  remove: { title: 'Removed', body: 'It is taken down for everyone. Every open report on it is closed.' },
  dismiss: { title: 'Dismissed', body: 'Nothing changed. Every open report on it is closed.' },
  suspend_user: { title: 'Account suspended', body: 'The account is suspended and every open report on this is closed.' },
};

/**
 * Open reports on one thing: a preview of it, what each person said, and the
 * decision (dismiss, hide, remove, or suspend the account). The server closes
 * every open report on the same thing together.
 */
export default function ReportReview() {
  const t = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const me = useMeData();
  const staff = isStaff(me.role);
  const { id } = useLocalSearchParams<{ id: string }>();
  const reportId = String(id ?? '');
  const list = useOpenReports(staff);
  const group = list.data?.find((g) => g.id === reportId || g.reports.some((r) => r.id === reportId));
  const act = useReportAction(group);
  const [done, setDone] = useState<ReportAction | null>(null);
  const toQueue = () => (router.canGoBack() ? router.back() : router.replace('/admin/review'));

  if (!staff) {
    return (
      <FrostPage fallback="/settings">
        <NotStaff onBack={toQueue} />
      </FrostPage>
    );
  }

  if (done) {
    const next = list.data?.find((g) => g.key !== group?.key && g.id !== reportId);
    return (
      <FrostPage fallback="/admin/review" hideBack>
        <DoneState
          title={DONE[done].title}
          body={DONE[done].body}
          actions={[
            ...(next ? [{ label: 'Next report', icon: 'arrowRight' as const, primary: true, onPress: () => router.replace(`/admin/report/${next.id}`) }] : []),
            { label: 'Back to the queue', icon: 'list' as const, primary: !next, onPress: toQueue },
          ]}
        />
      </FrostPage>
    );
  }

  if (!group) {
    return (
      <FrostPage fallback="/admin/review" onRefresh={() => list.refetch()}>
        {list.isLoading ? (
          <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading the report" style={{ gap: 16 }}>
            <Skeleton width="60%" height={30} />
            <Skeleton width="40%" height={15} />
            <Skeleton height={220} radius={22} />
            <Skeleton height={16} />
          </SkeletonOut>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} title="Couldn't load the reports" />
        ) : (
          <AlreadyReviewed onBack={toQueue} />
        )}
      </FrostPage>
    );
  }

  const { target } = group;
  const isReel = !!target.videoUrl;
  const noun = targetNoun(target.type, isReel);
  const text = target.preview.replace(/^Reel: /, '').trim();
  const href = openHref(group);
  const count = group.reports.length;
  const down = takeDown(target.type);
  const lower = noun.toLowerCase();
  const posterWidth = isReel ? Math.min(220, width - 40) : width - 40;
  const posterHeight = isReel ? Math.round((posterWidth * 16) / 9) : Math.round(posterWidth * 0.75);

  const decisions: Decision<ReportAction>[] = [
    { key: 'dismiss', label: 'Dismiss the reports', icon: 'close', note: 'none', body: 'Nothing changes. Use this when it follows the rules.' },
    ...(down
      ? [
          {
            key: 'hide' as const,
            label: `Hide the ${lower}`,
            icon: 'eyeOff' as const,
            note: 'none' as const,
            body: down.hide,
            confirm: { title: `Hide this ${lower}?`, body: down.hide, button: 'Hide' },
          },
          {
            key: 'remove' as const,
            danger: true,
            label: `Remove the ${lower}`,
            icon: 'trash' as const,
            note: 'none' as const,
            body: down.remove,
            confirm: { title: `Remove this ${lower}?`, body: `${down.remove} This can't be undone in the app.`, button: 'Remove' },
          },
        ]
      : []),
    ...(target.authorId
      ? [
          {
            key: 'suspend_user' as const,
            danger: true,
            label: target.type === 'user' ? 'Suspend the account' : 'Suspend the account that posted it',
            icon: 'lock' as const,
            note: 'none' as const,
            body: 'Their account is suspended and the reports close. What they posted stays as it is.',
            confirm: { title: 'Suspend this account?', body: 'Their account is suspended until an admin lifts it. What they posted stays as it is.', button: 'Suspend' },
          },
        ]
      : []),
  ];

  const run = (d: Decision<ReportAction>) => {
    const go = () =>
      act.mutate(d.key, {
        onSuccess: () => {
          successHaptic();
          setDone(d.key);
        },
      });
    if (d.confirm) {
      Alert.alert(d.confirm.title, d.confirm.body, [
        { text: 'Cancel', style: 'cancel' },
        { text: d.confirm.button, style: 'destructive', onPress: go },
      ]);
    } else go();
  };

  const preview = target.imageUrl ? (
    <PressableScale
      accessibilityRole={href ? 'button' : 'image'}
      accessibilityLabel={isReel ? 'The reported reel. Plays it full screen' : `The reported ${lower}'s photo`}
      disabled={!href}
      onPress={() => href && router.push(href)}
      scaleTo={0.985}
      style={{ alignSelf: 'center' }}
    >
      <View style={[styles.poster, { width: posterWidth, height: posterHeight }]}>
        <Image source={{ uri: target.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        {isReel ? <PlayMark size={56} /> : null}
      </View>
    </PressableScale>
  ) : null;

  return (
    <FrostPage fallback="/admin/review" contentStyle={{ gap: 30 }} onRefresh={() => list.refetch()}>
      <Enter>
        <ReviewHeader title={`${noun} reported`} line={`${count} ${count === 1 ? 'report' : 'reports'} · latest ${ago(group.latestAt)}`} />
      </Enter>

      {group.urgent ? (
        <Enter index={1}>
          <InlineMessage tone="warning" text="Reported for a reason that can mean someone is at risk. Please look at this first." />
        </Enter>
      ) : null}

      <View style={{ gap: 14 }}>
        <SectionLabel title="What was reported" style={{ marginHorizontal: 2 }} />
        {preview}
        {text ? (
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body, marginHorizontal: 2 }}>{text}</Text>
        ) : (
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 21, color: INK.muted, marginHorizontal: 2 }}>There's no text to show.</Text>
        )}
        {target.type === 'message' ? (
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta, marginHorizontal: 2 }}>Shown as it was when it was reported.</Text>
        ) : null}
        {href ? <NavRow icon={isReel ? 'reel' : 'arrowUpRight'} title={isReel ? 'Watch it full screen' : `Open the ${lower}`} body="See it where members see it" onPress={() => router.push(href)} /> : null}
      </View>

      <View style={{ gap: 6 }}>
        <SectionLabel title="What people said" right={`${count}`} style={{ marginHorizontal: 2 }} />
        <Rows>
          {group.reports.map((r) => (
            <View key={r.id} accessible accessibilityLabel={`${reasonLabel(r.reason)}. ${r.details ?? ''} Reported by @${r.reporter}, ${ago(r.createdAt)}`} style={{ gap: 4, paddingVertical: 14 }}>
              <Text style={{ fontFamily: t.font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.title }}>{reasonLabel(r.reason)}</Text>
              {r.details ? <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>{r.details}</Text> : null}
              <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>
                @{r.reporter} · {ago(r.createdAt)}
              </Text>
            </View>
          ))}
        </Rows>
        <View style={{ height: 1, backgroundColor: HAIRLINE }} />
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta, marginHorizontal: 2, marginTop: 6 }}>The person reported is never told who reported them.</Text>
      </View>

      <DecisionPanel
        decisions={decisions}
        onPick={run}
        busy={act.isPending ? (act.variables ?? null) : null}
        error={act.isError ? (decisionError(act.error) ?? errorMessage(act.error)) : null}
      />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  poster: { borderRadius: 22, overflow: 'hidden', backgroundColor: TILE, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: HAIRLINE },
});
