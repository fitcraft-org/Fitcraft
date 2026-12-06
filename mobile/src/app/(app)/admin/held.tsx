import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { FrostPage } from '@/components/frost/FrostPage';
import { EmptyState, Enter, ErrorState } from '@/components/ui';
import { ago } from '@/features/admin/format';
import { NotStaff, Poster, QueueRow, QueueSkeleton, ReviewHeader, Rows } from '@/features/admin/Parts';
import { AUTO_HELD, isAutoHeld, isStaff, useReviewReels } from '@/features/admin/queries';
import { useMeData } from '@/features/me/queries';
import { reelLength } from '@/features/reels/format';

/** Reels kept out of Explore (by a moderator, the automatic check or reports). Followers still see them; approve or remove from here. */
export default function HeldReels() {
  const router = useRouter();
  const me = useMeData();
  const staff = isStaff(me.role);
  const q = useReviewReels('held', staff);
  const items = q.data ?? [];
  const back = () => (router.canGoBack() ? router.back() : router.replace('/admin/review'));

  if (!staff) {
    return (
      <FrostPage fallback="/settings">
        <NotStaff onBack={back} />
      </FrostPage>
    );
  }

  return (
    <FrostPage fallback="/admin/review" contentStyle={{ gap: 28 }} onRefresh={() => q.refetch()}>
      <Enter>
        <ReviewHeader title="Held reels" line="Kept out of Explore by the team or the automatic check. Followers still see them. Approve or remove each one." />
      </Enter>
      <Enter index={1}>
        {q.isLoading ? (
          <QueueSkeleton rows={3} thumb={{ width: 54, height: 96 }} />
        ) : q.isError && !items.length ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load held reels" />
        ) : !items.length ? (
          <EmptyState icon="check" title="No held reels" body="Reels held from Explore show up here, with why they were held." />
        ) : (
          <View>
            <Rows>
              {items.map((item) => {
                const { reel: r, flags } = item;
                const why = r.exploreNote || (flags.length ? flags.map((f) => f.label).join(', ') : null);
                const line = [isAutoHeld(item) ? AUTO_HELD : null, why].filter(Boolean).join(': ') || null;
                return (
                  <QueueRow
                    key={r.id}
                    leading={<Poster uri={r.video.posterUrl} width={54} height={96} play icon="reel" />}
                    title={r.caption || 'No caption'}
                    meta={`${r.author.displayName} · ${reelLength(r.video.durationSeconds)} · posted ${ago(r.createdAt)}${r.isDemo ? ' · Sample' : ''}`}
                    flags={line}
                    label={`Held reel by ${r.author.displayName}: ${r.caption || 'no caption'}${line ? `. ${line}` : ''}`}
                    onPress={() => router.push({ pathname: '/admin/reel/[id]', params: { id: r.id, state: 'held' } })}
                  />
                );
              })}
            </Rows>
          </View>
        )}
      </Enter>
    </FrostPage>
  );
}
