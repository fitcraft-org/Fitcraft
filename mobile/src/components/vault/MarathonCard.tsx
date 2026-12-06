import type { Marathon } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { GlassCard } from '@/components/frost/Matte';
import { PressableScale, Text } from '@/components/ui';

import { Tag, TokenAmount, Well, useVaultType } from './VaultUi';

export function timeLeft(m: Pick<Marathon, 'status' | 'startsAt' | 'endsAt'>): string {
  const target = new Date(m.status === 'upcoming' ? m.startsAt : m.endsAt).getTime();
  const mins = Math.max(0, Math.round((target - Date.now()) / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const span = d ? `${d}d ${h}h` : h ? `${h}h ${mins % 60}m` : `${mins}m`;
  return m.status === 'upcoming'
    ? `Starts in ${span}`
    : m.status === 'live'
      ? `${span} left`
      : 'Ended';
}

/** A marathon on the same neutral card as everything else; the tier reads from its label. */
export function MarathonCard({ m }: { m: Marathon }) {
  const type = useVaultType();
  const router = useRouter();
  const ambition = m.tier === 'ambition';
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${m.title}, ${timeLeft(m)}`}
      onPress={() => router.push(`/challenges/marathon/${m.id}`)}
      scaleTo={0.985}
      haptic="light"
    >
      <GlassCard radius={24} blur={false} style={{ padding: 18, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Well icon={m.format === 'tgif' ? 'zap' : 'refresh'} tone="move" size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.meta}>{ambition ? 'Ambition · premium' : 'Mission · free'}</Text>
            <Text numberOfLines={2} style={[type.rowTitle, { fontSize: 17, lineHeight: 22 }]}>
              {m.title}
            </Text>
          </View>
          {m.joined ? <Tag icon="check" tone="reward" label="Joined" /> : null}
        </View>
        <Text style={[type.body, { color: INK.muted }]}>{m.target}</Text>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          {ambition ? (
            <TokenAmount asset="FTC" amount={m.pool} size="sm" />
          ) : m.reward.profit ? (
            <TokenAmount asset="PROFIT" amount={m.reward.profit} size="sm" />
          ) : (
            <View />
          )}
          <Text style={type.meta}>
            {m.entrants} in · {timeLeft(m)}
          </Text>
        </View>
        {m.me ? (
          <Text style={[type.meta, { color: INK.muted }]}>
            {m.me.completed && !ambition
              ? 'Target met'
              : `You: ${m.me.score} ${m.format === 'mandala' && !ambition ? 'active days' : 'min'}${m.me.rank ? ` · #${m.me.rank}` : ''}`}
          </Text>
        ) : null}
      </GlassCard>
    </PressableScale>
  );
}
