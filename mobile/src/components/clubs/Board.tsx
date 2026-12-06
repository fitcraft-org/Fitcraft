import type { Board, BoardEntry } from '@fitcraft/shared';
import { StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/challenges/Parts';
import { Avatar, Text } from '@/components/ui';

import { clubStyles } from './Parts';

function Row({ e, first }: { e: BoardEntry; first: boolean }) {
  return (
    <View style={[styles.row, first ? null : clubStyles.rule]} accessible accessibilityLabel={`Rank ${e.rank}. ${e.isMe ? 'You' : e.user.displayName}. ${e.days} days`}>
      <Text style={[styles.rank, e.rank <= 3 ? { color: INK.hi } : null]}>{e.rank}</Text>
      <Avatar name={e.user.displayName} url={e.user.avatarUrl} size={38} />
      <Text numberOfLines={1} style={[clubStyles.title, { flex: 1 }]}>
        {e.isMe ? 'You' : e.user.displayName}
      </Text>
      <Text style={styles.days}>
        {e.days} <Text style={clubStyles.small}>days</Text>
      </Text>
    </View>
  );
}

/** A consistency board, ranked by days checked in: one open list, your row named "You". */
export function BoardView({ board }: { board: Board }) {
  const meOutside = board.me && !board.entries.some((e) => e.isMe) ? board.me : null;
  return (
    <View style={{ gap: 10 }}>
      <View>
        {board.entries.map((e, i) => (
          <Row key={e.user.id} e={e} first={i === 0} />
        ))}
        {meOutside ? <Row e={meOutside} first={false} /> : null}
      </View>
      <Text style={clubStyles.note}>{board.note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
  rank: { width: 24, textAlign: 'center', fontFamily: font.family.metric, fontSize: 15, color: INK.subtle, fontVariant: ['tabular-nums'] },
  days: { fontFamily: font.family.metric, fontSize: 16, color: INK.hi, fontVariant: ['tabular-nums'] },
});
