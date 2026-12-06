import { SNEAKER_CLASS_INFO, type Sneaker } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { INK, PressCard } from '@/components/activity/Parts';
import { CardFooter, CardHeader, ProgressTrack } from '@/components/frost/CardParts';
import { TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedNumber, PressableScale, Skeleton, Text } from '@/components/ui';
import { SneakerArt } from '@/components/vault/SneakerArt';
import { formatToken } from '@/components/vault/VaultUi';
import { useVault } from '@/features/vault/queries';
import { useTheme } from '@/theme';

/** The sneaker you earn with, small: its photo, or its generated art. */
function SneakerThumb({ s }: { s: Sneaker | null }) {
  return (
    <View style={styles.thumb}>
      {s?.imageUrl ? (
        <Image source={{ uri: s.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : s ? (
        <SneakerArt seed={s.seed} cls={s.class} rarity={s.rarity} hatched={s.hatched} width={96} background={false} />
      ) : (
        <Icon name="sneaker" size={30} color={INK.muted} />
      )}
    </View>
  );
}

/**
 * Wallet (your own profile only): the $FTC balance, the sneaker you wear and
 * what moving earned today, on the FitCraft Demo Chain. The whole card opens
 * the Vault, which now lives here rather than in the Market.
 */
export function WalletCard() {
  const t = useTheme();
  const router = useRouter();
  const q = useVault();
  const v = q.data;
  const open = () => router.push('/vault');

  if (q.isLoading && !v) return <Skeleton height={206} radius={28} />;
  if (!v)
    return (
      <PressableScale accessibilityRole="button" accessibilityLabel="Couldn't load your wallet. Try again" onPress={() => void q.refetch()} haptic="light" style={styles.retry}>
        <Icon name="alert" size={16} color={INK.muted} />
        <Text style={{ flexShrink: 1, fontSize: 15, lineHeight: 21, fontFamily: t.font.family.regular, color: INK.body }}>
          Couldn’t load your wallet. <Text style={{ fontFamily: t.font.family.semibold, color: INK.title }}>Try again</Text>
        </Text>
      </PressableScale>
    );

  if (!v.starterClaimed)
    return (
      <PressCard onPress={open} label="Wallet. Claim a free starter sneaker that earns as you move. Opens your Vault" radius={28} tone="reward" style={{ padding: 20, gap: 14 }}>
        <CardHeader icon="wallet" tone="reward" title="Wallet" meta="FitCraft Demo Chain" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Text style={{ flex: 1, fontSize: 16, lineHeight: 23, fontFamily: t.font.family.medium, color: INK.title }}>A free starter sneaker is waiting. It earns $ProFit every time you move.</Text>
          <SneakerThumb s={null} />
        </View>
        <CardFooter label="Claim it in your Vault" tone="reward" />
      </PressCard>
    );

  const s = v.equipped;
  const earned = v.today.profit;
  const kind = s ? `${s.rarity ? `${s.rarity} ` : ''}${s.class ? SNEAKER_CLASS_INFO[s.class].label.toLowerCase() : 'sneaker'}` : null;
  const wearing = s && kind ? `${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind}, level ${s.level}` : null;
  return (
    <PressCard
      onPress={open}
      label={`Wallet: ${formatToken(v.balances.FTC)} $FTC. ${wearing ? `Wearing ${wearing}.` : 'No sneaker on.'} ${earned > 0 ? `Earned ${formatToken(earned)} of ${v.today.profitCap} $ProFit today.` : 'Nothing earned yet today.'} Opens your Vault`}
      radius={28}
      tone="reward"
      style={{ padding: 20, gap: 16 }}
    >
      <CardHeader icon="wallet" tone="reward" title="Wallet" meta="FitCraft Demo Chain" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <AnimatedNumber value={v.balances.FTC} format={(n) => formatToken(n)} numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, fontFamily: t.font.family.dot, fontSize: 38, lineHeight: 46, color: INK.title, fontVariant: ['tabular-nums'] }} />
            <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.muted }}>$FTC</Text>
          </View>
          <Text numberOfLines={2} style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.body }}>
            {wearing ? `Wearing ${wearing}` : 'No sneaker on. Put one on to earn at its full rate.'}
          </Text>
        </View>
        <SneakerThumb s={s} />
      </View>
      {earned > 0 ? (
        <ProgressTrack value={earned / Math.max(1, v.today.profitCap)} tone="reward" label="$ProFit earned today" valueText={`${formatToken(earned)} of ${v.today.profitCap}`} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="zap" size={15} color={TONE.reward.ink} />
          <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.body }}>Move today to earn up to {v.today.profitCap} $ProFit.</Text>
        </View>
      )}
      <CardFooter label="Open your Vault" value={v.sneakerCount > 1 ? `${v.sneakerCount} sneakers` : undefined} />
    </PressCard>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 96, height: 72, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.04)' },
  retry: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 },
});
