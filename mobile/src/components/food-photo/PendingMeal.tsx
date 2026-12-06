import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { Icon } from '@/components/Icon';
import { PressableScale, Text } from '@/components/ui';
import { Hairline, useVaultType, Well } from '@/components/vault/VaultUi';
import { MEAL_LABELS } from '@/features/track/draftStore';
import { mealTotals, roughKcal, usePreciseDraft } from '@/features/track/precise';

/**
 * A meal photo estimate the member hasn't saved or discarded yet (for example
 * while they eat, to snap the leftovers after). One row back to the review.
 */
export function PendingMeal({ hairlineInset = 56 }: { hairlineInset?: number }) {
  const type = useVaultType();
  const router = useRouter();
  const review = usePreciseDraft((s) => s.review);
  const photoUri = usePreciseDraft((s) => s.photoUri);
  if (!review) return null;
  const sum = mealTotals(review.items);
  const meal = MEAL_LABELS[review.meal].toLowerCase();
  const body = `≈ ${roughKcal(sum.kcal).toLocaleString()} kcal · check and save, or snap the leftovers`;
  return (
    <View>
      <Hairline inset={hairlineInset} />
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`Your ${meal} estimate is waiting. ${body}`}
        accessibilityHint="Opens the estimate to check and save"
        onPress={() => router.push('/track/review')}
        haptic="light"
        scaleTo={0.985}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 10 }}
      >
        {photoUri ? <Image source={{ uri: photoUri }} style={{ width: 42, height: 42, borderRadius: 21 }} contentFit="cover" /> : <Well icon="camera" tone="reward" size={42} />}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={type.rowTitle}>
            Your {meal} estimate is waiting
          </Text>
          <Text numberOfLines={2} style={type.meta}>
            {body}
          </Text>
        </View>
        <Icon name="chevronRight" size={16} color={INK.faint} />
      </PressableScale>
    </View>
  );
}
