import type { UseQueryResult } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { FrostPage } from '@/components/frost/FrostPage';
import { TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { StoryThumb } from '@/components/real-stories/Parts';
import { EmptyState, Enter, PressableScale, Text } from '@/components/ui';
import { NavRow } from '@/components/vault/VaultUi';
import { ago, firstName, reasonLabel, targetIcon, targetNoun, VISIBILITY_LABEL, waiting } from '@/features/admin/format';
import { NotStaff, Poster, QueueRow, QueueSkeleton, QuietLine, ReviewHeader, Rows, RowWell } from '@/features/admin/Parts';
import { AUTO_HELD, isAutoHeld, isStaff, useOpenReports, useReviewCounts, useReviewReels, useReviewStories, useReviewUpdates } from '@/features/admin/queries';
import { reelLength } from '@/features/reels/format';
import { useMeData } from '@/features/me/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** Rows shown per section before "See all". */
const LIMIT = 5;

const flagText = (flags: { label: string }[]) => (flags.length ? flags.map((f) => f.label).join(', ') : null);

function loadError(e: unknown): string {
  if (e instanceof ApiError && e.status === 404) return "This list isn't on the server yet.";
  return errorMessage(e);
}

/** One kind of waiting thing: its title and count, then its rows (five at first). */
function QueueSection<T>({
  title,
  right,
  query,
  items,
  render,
  empty,
  thumb,
  children,
}: {
  title: string;
  right: string;
  query: UseQueryResult<unknown>;
  items: T[];
  render: (item: T) => ReactNode;
  empty: string;
  thumb?: { width: number; height: number };
  children?: ReactNode;
}) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, LIMIT);
  return (
    <View style={{ gap: 6 }}>
      <SectionLabel title={title} right={right} style={{ marginHorizontal: 2 }} />
      {query.isLoading ? (
        <QueueSkeleton thumb={thumb} />
      ) : query.isError && !items.length ? (
        <QuietLine text={loadError(query.error)} action="Try again" onAction={() => void query.refetch()} />
      ) : !items.length ? (
        <QuietLine text={empty} />
      ) : (
        <>
          <Rows>{shown.map(render)}</Rows>
          {items.length > LIMIT && !all ? (
            <PressableScale accessibilityRole="button" accessibilityLabel={`See all ${items.length} in ${title}`} onPress={() => setAll(true)} haptic="selection" style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 2 }}>
              <Text style={{ fontFamily: t.font.family.medium, fontSize: 15, lineHeight: 20, color: TONE.action.ink }}>See all {items.length}</Text>
            </PressableScale>
          ) : null}
        </>
      )}
      {children}
    </View>
  );
}

/**
 * The review queue for FitCraft's admins and moderators: real stories and
 * their updates, reels waiting for Explore, and open reports. Each row opens
 * the thing as members will see it, with what was flagged and the decisions.
 */
export default function ReviewQueue() {
  const router = useRouter();
  const me = useMeData();
  const staff = isStaff(me.role);
  const counts = useReviewCounts(staff);
  const stories = useReviewStories(staff);
  const updates = useReviewUpdates(staff);
  const reels = useReviewReels('pending', staff);
  const held = useReviewReels('held', staff);
  const reports = useOpenReports(staff);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

  if (!staff) {
    return (
      <FrostPage fallback="/settings">
        <NotStaff onBack={back} />
      </FrostPage>
    );
  }

  const storyItems = stories.data ?? [];
  const updateItems = updates.data ?? [];
  const reelItems = reels.data ?? [];
  const reportGroups = reports.data ?? [];
  // A loaded list is the truth (it changes the moment you decide); the server's counts fill in until then.
  const n = {
    stories: stories.data ? storyItems.length : (counts.data?.stories ?? 0),
    updates: updates.data ? updateItems.length : (counts.data?.updates ?? 0),
    reels: reels.data ? reelItems.length : (counts.data?.reels ?? 0),
    reports: reports.data ? reportGroups.reduce((sum, g) => sum + g.reports.length, 0) : (counts.data?.reports ?? 0),
  };
  // The server's total also counts reels the automatic check held and no one has looked at yet (they wait under Held reels).
  const c = counts.data;
  const total = c ? c.stories + c.updates + c.reels + c.reports : n.stories + n.updates + n.reels + n.reports;
  const loaded = [stories, updates, reels, reports].every((q) => q.isSuccess);
  const allClear = loaded && n.stories + n.updates + n.reels + n.reports === 0;

  return (
    <FrostPage fallback="/settings" contentStyle={{ gap: 34 }} onRefresh={() => Promise.all([counts.refetch(), stories.refetch(), updates.refetch(), reels.refetch(), held.refetch(), reports.refetch()])}>
      <Enter>
        <ReviewHeader
          title="Review queue"
          line={total > 0 ? `${waiting(total)}. Stories, updates and reels for everyone are read here before they reach Explore.` : 'Stories, updates and reels for everyone are read here before they reach Explore.'}
        />
      </Enter>

      {allClear ? (
        <Enter index={1}>
          <EmptyState icon="check" title="All clear" body="Nothing is waiting. New stories, updates, reels and reports show up here." />
        </Enter>
      ) : (
        <>
          <Enter index={1}>
            <QueueSection
              title="Stories"
              right={waiting(n.stories)}
              query={stories}
              items={storyItems}
              empty="No stories waiting."
              render={({ story: s, flags, submittedAt }) => (
                <QueueRow
                  key={s.id}
                  leading={<StoryThumb uri={s.coverUrl} width={56} height={70} />}
                  title={s.title || 'Untitled story'}
                  meta={`${s.author.displayName} · sent ${ago(submittedAt ?? s.updatedAt)} · ${VISIBILITY_LABEL[s.visibility]}${s.isDemo ? ' · Sample' : ''}`}
                  flags={flagText(flags)}
                  label={`Story: ${s.title || 'Untitled'}, by ${s.author.displayName}${flags.length ? `. Flagged: ${flagText(flags)}` : ''}`}
                  onPress={() => router.push(`/admin/story/${s.id}`)}
                />
              )}
            />
          </Enter>

          <Enter index={2}>
            <QueueSection
              title="Updates"
              right={waiting(n.updates)}
              query={updates}
              items={updateItems}
              empty="No updates waiting."
              thumb={{ width: 46, height: 46 }}
              render={(u) => (
                <QueueRow
                  key={u.update.id}
                  leading={<RowWell icon="edit" />}
                  title={u.update.title || `An update from ${firstName(u.author.displayName)}`}
                  meta={`${u.author.displayName} · on “${u.storyTitle}” · sent ${ago(u.update.createdAt)}`}
                  flags={flagText(u.flags)}
                  label={`Update on ${u.storyTitle}, by ${u.author.displayName}${u.flags.length ? `. Flagged: ${flagText(u.flags)}` : ''}`}
                  onPress={() => router.push(`/admin/update/${u.update.id}`)}
                />
              )}
            />
          </Enter>

          <Enter index={3}>
            <QueueSection
              title="Reels"
              right={waiting(n.reels)}
              query={reels}
              items={reelItems}
              empty="No reels waiting for Explore."
              thumb={{ width: 54, height: 96 }}
              render={(item) => {
                const { reel: r, flags } = item;
                const auto = isAutoHeld(item);
                const flagged = [auto ? AUTO_HELD : null, flagText(flags)].filter(Boolean).join(': ') || null;
                return (
                  <QueueRow
                    key={r.id}
                    leading={<Poster uri={r.video.posterUrl} width={54} height={96} play icon="reel" />}
                    title={r.caption || 'No caption'}
                    meta={`${r.author.displayName} · ${reelLength(r.video.durationSeconds)} · posted ${ago(r.createdAt)}${r.isDemo ? ' · Sample' : ''}`}
                    flags={flagged}
                    label={`Reel by ${r.author.displayName}: ${r.caption || 'no caption'}${flagged ? `. ${flagged}` : ''}`}
                    onPress={() => router.push({ pathname: '/admin/reel/[id]', params: { id: r.id, state: 'pending' } })}
                  />
                );
              }}
            />
          </Enter>

          <Enter index={4}>
            <QueueSection
              title="Reports"
              right={n.reports > 0 ? `${n.reports.toLocaleString()} open` : 'None open'}
              query={reports}
              items={reportGroups}
              empty="No open reports."
              thumb={{ width: 56, height: 56 }}
              render={(g) => {
                const reel = !!g.target.videoUrl;
                const noun = targetNoun(g.target.type, reel);
                const reasons = [...new Set(g.reports.map((r) => reasonLabel(r.reason)))].join(', ');
                const count = g.reports.length;
                return (
                  <QueueRow
                    key={g.key}
                    leading={g.target.imageUrl ? <Poster uri={g.target.imageUrl} width={56} height={56} play={reel} /> : <RowWell icon={targetIcon(g.target.type, reel)} />}
                    title={g.target.preview.replace(/^Reel: /, '') || noun}
                    meta={`${noun} · ${count} ${count === 1 ? 'report' : 'reports'}: ${reasons} · ${ago(g.latestAt)}`}
                    flags={g.urgent ? 'Someone may be at risk: look at this first' : null}
                    label={`${noun} reported ${count} ${count === 1 ? 'time' : 'times'}: ${reasons}${g.urgent ? '. Someone may be at risk' : ''}`}
                    onPress={() => router.push(`/admin/report/${g.id}`)}
                  />
                );
              }}
            />
          </Enter>
        </>
      )}

      <Enter index={5}>
        <NavRow
          icon="eyeOff"
          title="Held reels"
          body="Out of Explore. Followers still see them."
          value={held.data?.length ? held.data.length.toLocaleString() : undefined}
          onPress={() => router.push('/admin/held')}
        />
      </Enter>
    </FrostPage>
  );
}
