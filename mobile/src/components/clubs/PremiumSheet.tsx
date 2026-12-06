import { PREMIUM_INCLUDES } from '@fitcraft/shared';
import { Alert, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/challenges/Parts';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { SoftWell } from '@/components/frost/Soft';
import { Icon } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { Text } from '@/components/ui';
import { useSetPremium } from '@/features/clubs/queries';
import { errorMessage } from '@/lib/api';

import { Bullet, clubStyles } from './Parts';

/**
 * The upgrade, as a demo: what Premium includes, a plain note that no payment
 * is taken, and one button. `reason` says what it unlocks right now.
 */
export function PremiumSheet({ visible, onClose, reason, onActive }: { visible: boolean; onClose: () => void; reason?: string; onActive?: () => void }) {
  const set = useSetPremium();
  return (
    <FrostSheet
      visible={visible}
      onClose={onClose}
      title="Premium (demo)"
      footer={
        <NeuButton
          label={set.isPending ? 'Starting…' : 'Start Premium (demo)'}
          icon="diamond"
          wellIcon
          height={54}
          disabled={set.isPending}
          onPress={() =>
            set.mutate(true, {
              onSuccess: () => {
                onClose();
                onActive?.();
              },
              onError: (e) => Alert.alert('Couldn’t start Premium', errorMessage(e)),
            })
          }
        />
      }
    >
      <View style={{ gap: 18, paddingBottom: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.social.soft }}>
            <Icon name="diamond" size={22} color={TONE.social.ink} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: font.family.semibold, fontSize: 20, lineHeight: 26, color: INK.hi }}>Learn with an expert</Text>
            <Text style={clubStyles.body}>{reason ?? 'Premium opens the expert side of Clubs.'}</Text>
          </View>
        </View>
        <View style={{ gap: 10 }}>
          {PREMIUM_INCLUDES.map((p) => (
            <Bullet key={p} text={p} />
          ))}
        </View>
        <SoftWell radius={18} style={{ flexDirection: 'row', gap: 10, padding: 14 }}>
          <Icon name="info" size={16} color={INK.muted} />
          <Text style={[clubStyles.small, { flex: 1, color: INK.muted }]}>This is a demo of Premium. No payment is taken, and you can turn it off any time in Settings.</Text>
        </SoftWell>
      </View>
    </FrostSheet>
  );
}
