import { BURN_GRADE_INFO } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { GlassCard, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { PressableScale, Text } from '@/components/ui';
import { useActivityEarning } from '@/features/vault/queries';

import { TokenAmount, Well, shortHash, useVaultType } from './VaultUi';

/** What a saved activity earned in the Vault, with its Proof-of-Movement attestation. */
export function EarningCard({ activityId }: { activityId: string }) {
  const type = useVaultType();
  const router = useRouter();
  const q = useActivityEarning(activityId);
  const e = q.data;
  if (!e) return null;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel="Vault earnings for this activity. Open the Vault"
      onPress={() => router.navigate('/vault')}
      scaleTo={0.985}
      haptic="light"
    >
      <GlassCard radius={24} blur={false} style={{ padding: 18, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {e.eligible ? (
            // $ProFit just earned: its bolt swells and a shine sweeps across it once, as the card appears.
            <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft }}>
              <AnimatedIcon preset="token" size={18} filled color={TONE.reward.ink} />
            </View>
          ) : (
            <Well icon="info" size={40} />
          )}
          <Text style={[type.rowTitle, { flex: 1 }]}>
            {e.eligible ? 'Earned in your Vault' : 'No Vault rewards'}
          </Text>
          <Icon name="chevronRight" size={16} color={INK.faint} />
        </View>
        {e.eligible ? (
          <>
            <View style={{ flexDirection: 'row', gap: 18, flexWrap: 'wrap' }}>
              <TokenAmount asset="PROFIT" amount={e.profit} signed />
              <TokenAmount asset="BURN" amount={e.burn} signed />
            </View>
            {e.burnGrade && e.activeKcal != null ? (
              <Text style={type.meta}>
                {`${BURN_GRADE_INFO[e.burnGrade].label}: ${Math.round(e.activeKcal)} active kcal, ${Math.round(e.creditedKcal)} credited (${BURN_GRADE_INFO[e.burnGrade].evidence.toLowerCase()})${e.kcalBank ? ` · ${Math.round(e.kcalBank)} kcal banked toward the next credit` : ''}`}
              </Text>
            ) : null}
            {e.burnNote ? (
              <Text style={[type.meta, { color: INK.muted }]}>{e.burnNote}</Text>
            ) : null}
            <Text style={type.meta}>
              {e.sneakerTokenId
                ? `Sneaker #${e.sneakerTokenId} wore ${e.durabilityLoss.toFixed(1)}%`
                : 'Earned at the base rate (no sneaker equipped)'}
              {e.drop
                ? ` · Mystery drop: ${e.drop === 'booster' ? 'earning booster' : 'repair kit'}`
                : ''}
            </Text>
            {e.reason ? <Text style={[type.meta, { color: INK.muted }]}>{e.reason}</Text> : null}
            {e.attestationHash ? (
              <Text style={type.meta}>
                Proof of Movement {shortHash(e.attestationHash)} · Demo Chain
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={[type.body, { color: INK.muted }]}>{e.reason}</Text>
        )}
      </GlassCard>
    </PressableScale>
  );
}
