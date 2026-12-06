import type { Reel } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { InlineMessage, SampleTag, Skeleton, Text } from '@/components/ui';
import { firstName, reelLength } from '@/features/reels/format';
import { useReelList } from '@/features/reels/queries';
import { flattenPages } from '@/features/social/queries';
import { ApiError, errorMessage } from '@/lib/api';

/** One expert's form check: poster, who, how long, and the first words. */
function ReplyRow({ reply, onPress }: { reply: Reel; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Form check by ${reply.author.displayName}${reply.author.isVerifiedExpert ? ', verified expert' : ''}${reply.isDemo ? ', sample' : ''}, ${reelLength(reply.video.durationSeconds)}. ${reply.caption}`}
      accessibilityHint="Plays it"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? { backgroundColor: 'rgba(255,255,255,0.05)' } : null]}
    >
      <View style={styles.thumb}>
        {reply.video.posterUrl ? <Image source={{ uri: reply.video.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} accessible={false} /> : null}
        <View style={styles.play}>
          <Icon name="play" size={12} color="#F4F8FC" filled />
        </View>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.title }}>
            {reply.author.displayName}
          </Text>
          {reply.author.isVerifiedExpert ? <Icon name="userCheck" size={15} color={TONE.action.ink} /> : null}
          {reply.isDemo ? <SampleTag /> : null}
        </View>
        <Text numberOfLines={1} style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 18, color: INK.meta, fontVariant: ['tabular-nums'] }}>
          {reply.author.isVerifiedExpert ? 'Verified expert · ' : ''}
          {reelLength(reply.video.durationSeconds)}
        </Text>
        {reply.caption ? (
          <Text numberOfLines={2} style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.body }}>
            {reply.caption}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/**
 * "Form checks": the short videos verified experts posted on a reel that
 * asked for one. Tap one to play it (the player then carries on through the
 * other checks). Experts can add theirs from here.
 */
export function FormChecksSheet({ reel, canReply, onPlay, onReply, onClose }: { reel: Reel; canReply: boolean; onPlay: (reply: Reel) => void; onReply: () => void; onClose: () => void }) {
  const q = useReelList({ repliesOf: reel.id });
  const items = flattenPages(q.data);
  const name = firstName(reel.author.displayName);
  const offline = q.error instanceof ApiError && q.error.isNetwork;
  return (
    <FrostSheet
      visible
      onClose={onClose}
      title={reel.formCheckCount ? `Form checks · ${reel.formCheckCount}` : 'Form checks'}
      footer={canReply ? <NeuButton label="Reply with a form check" icon="video" wellIcon height={54} onPress={onReply} /> : undefined}
    >
      <Text style={{ marginHorizontal: 8, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>
        {reel.isMine ? 'Verified FitCraft experts answer with a short video about your form.' : `Verified FitCraft experts on ${name}'s form.`}
      </Text>
      {q.isLoading ? (
        <View style={{ gap: 12, padding: 8 }}>
          {[0, 1].map((i) => (
            <Skeleton key={i} height={72} radius={14} />
          ))}
        </View>
      ) : q.isError ? (
        <View style={{ gap: 10, paddingHorizontal: 6 }}>
          <InlineMessage tone="warning" text={offline ? 'Form checks need a connection.' : errorMessage(q.error)} />
          <NeuButton label="Try again" icon="refresh" onPress={() => void q.refetch()} style={{ alignSelf: 'flex-start' }} />
        </View>
      ) : items.length ? (
        <>
          {items.map((r) => (
            <ReplyRow key={r.id} reply={r} onPress={() => onPlay(r)} />
          ))}
          {q.hasNextPage ? <NeuButton label={q.isFetchingNextPage ? 'Loading…' : 'Show more'} disabled={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} style={{ alignSelf: 'center' }} /> : null}
        </>
      ) : (
        <View style={{ alignItems: 'center', gap: 6, paddingVertical: 20, paddingHorizontal: 12 }}>
          <Text style={{ textAlign: 'center', fontFamily: font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.title }}>No form checks yet</Text>
          <Text style={{ textAlign: 'center', fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>
            {reel.isMine ? 'You’ll get a notification when an expert replies.' : canReply ? `Be the first expert to help ${name}.` : 'When a verified expert replies, it shows here.'}
          </Text>
        </View>
      )}
    </FrostSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 84, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 16 },
  thumb: { width: 54, height: 72, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#16171B' },
  play: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(14,15,18,0.55)' },
});
