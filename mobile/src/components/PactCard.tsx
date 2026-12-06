import type { PactSummary } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Anim } from '@/components/Anim';
import { INK, PressCard } from '@/components/activity/Parts';
import { CardChip, CardHeader, StatBlock } from '@/components/frost/CardParts';
import { TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';

/**
 * One pact as a glass card: who it is and the rule, then the two numbers that
 * matter (the shared streak, your days this week), your days as marks, and how
 * the group is doing in words.
 */
export function PactCard({ p, hero }: { p: PactSummary; /** The first pact on the screen: the apricot hero card. */ hero?: boolean }) {
  const router = useRouter();
  const mine = Math.min(p.myActiveDays, p.daysPerWeek);
  const everyone = p.metThisWeek === p.memberCount && p.memberCount > 1;
  return (
    <PressCard onPress={() => router.push(`/pacts/${p.id}`)} label={`${p.name}: ${p.streakWeeks} week streak, ${p.metThisWeek} of ${p.memberCount} met this week`} hint="Opens the pact" tone={hero ? 'move' : undefined} level={hero ? 'hero' : 'card'} radius={hero ? 32 : 26} style={{ padding: hero ? 22 : 20, gap: 16 }}>
      <CardHeader
        leading={<View style={styles.flame}>{p.streakWeeks > 0 ? <Anim name="flame" width={26} height={32} /> : <Icon name="handshake" size={20} color={TONE.move.ink} />}</View>}
        title={p.name}
        meta={`${p.daysPerWeek} ${p.daysPerWeek === 1 ? 'day' : 'days'} a week · ${p.memberCount} ${p.memberCount === 1 ? 'member' : 'members'}`}
        trailing={<Icon name="chevronRight" size={16} color={INK.faint} />}
      />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <StatBlock style={{ flex: 1 }} size={30} value={String(p.streakWeeks)} unit={p.streakWeeks === 1 ? 'week' : 'weeks'} label="Together in a row" icon="flame" tone="move" />
        <StatBlock style={{ flex: 1 }} size={30} value={String(mine)} unit={`of ${p.daysPerWeek} days`} label="You this week" icon="check" tone={mine >= p.daysPerWeek ? 'reward' : undefined} />
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: p.daysPerWeek }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i < p.myActiveDays ? TONE.move.ink : 'rgba(255,255,255,0.08)' }} />
        ))}
      </View>
      <CardChip label={everyone ? 'Everyone has made it this week' : `${p.metThisWeek} of ${p.memberCount} have made it this week`} icon={everyone ? 'check' : 'users'} tone={everyone ? 'reward' : undefined} />
    </PressCard>
  );
}

const styles = StyleSheet.create({
  flame: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.move.soft, borderWidth: 1, borderColor: TONE.move.wash },
});
