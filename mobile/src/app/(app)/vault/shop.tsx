import { ASSET_LABELS, type ItemKind } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Alert, View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { CARD_HAIRLINE, CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, type Tone } from '@/components/frost/Matte';
import type { IconName } from '@/components/Icon';
import { AnimatedNumber, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import {
  DemoChainNote,
  OpenList,
  Tag,
  Well,
  formatToken,
  useVaultType,
} from '@/components/vault/VaultUi';
import { useBuyItem, useShop, useUseItem, useVault, refreshVault } from '@/features/vault/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

const ICONS: Record<ItemKind, IconName> = {
  booster: 'zap',
  repair_kit: 'repair',
  pass_yogacraft: 'lotus',
  pass_gymcraft: 'dumbbell',
  pass_dietician: 'food',
  pass_craftian: 'shield',
};

const TONES: Record<ItemKind, Tone> = {
  booster: 'reward',
  repair_kit: 'move',
  pass_yogacraft: 'calm',
  pass_gymcraft: 'move',
  pass_dietician: 'reward',
  pass_craftian: 'social',
};

type ShopItem = NonNullable<ReturnType<typeof useShop>['data']>[number];

/** Boosters and repair kits for FitPoints; access passes for $FTC. */
export default function ShopScreen() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const shop = useShop();
  const vault = useVault();
  const buy = useBuyItem();
  const use = useUseItem();
  const v = vault.data;
  const owned = (k: ItemKind) => v?.items.find((i) => i.kind === k)?.qty ?? 0;
  const boost = v?.boosts[0];
  const items = shop.data ?? [];
  const supplies = items.filter((i) => !i.kind.startsWith('pass_'));
  const passes = items.filter((i) => i.kind.startsWith('pass_'));

  const buyItem = (kind: ItemKind) =>
    buy.mutate(
      { kind },
      {
        onSuccess: () =>
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
            () => undefined,
          ),
        onError: (e) => Alert.alert("Couldn't buy", errorMessage(e)),
      },
    );

  const row = (item: ShopItem) => {
    const qty = owned(item.kind);
    const pass = item.kind.startsWith('pass_');
    const balance = v?.balances[item.asset] ?? 0;
    const afford = balance >= item.price;
    const buying = buy.isPending && buy.variables?.kind === item.kind;
    const price = `${formatToken(item.price)} ${ASSET_LABELS[item.asset]}`;
    const ownedWords = pass ? (qty ? 'You own this pass' : null) : qty ? `You own ${qty}` : null;
    // One action per row: use what you own first; otherwise buy.
    const useIt =
      item.kind === 'booster' && qty > 0 && !boost
        ? 'activate'
        : item.kind === 'repair_kit' && qty > 0
          ? 'repair'
          : null;
    const canBuy = !(pass && qty > 0);
    return (
      <View key={item.kind} style={{ paddingVertical: 16, gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
          <Well icon={ICONS[item.kind]} tone={TONES[item.kind]} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={type.rowTitle}>{item.name}</Text>
            <Text style={type.meta}>{item.description}</Text>
            <Text style={[type.label, { marginTop: 4, color: INK.title }]}>
              {price}
              {ownedWords ? <Text style={type.meta}> · {ownedWords}</Text> : null}
            </Text>
            {item.kind === 'booster' && qty > 0 && boost ? (
              <Text style={type.meta}>
                A booster is already active. Activate the next one when it ends.
              </Text>
            ) : null}
            {canBuy && !afford && !useIt ? (
              <Text style={type.meta}>
                You need {formatToken(Math.max(0, item.price - balance))} more{' '}
                {ASSET_LABELS[item.asset]}.
              </Text>
            ) : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginLeft: 60 }}>
          {useIt === 'activate' ? (
            <NeuButton
              label={use.isPending ? 'Activating…' : 'Activate'}
              icon="zap"
              height={46}
              disabled={use.isPending}
              onPress={() =>
                use.mutate(
                  { kind: 'booster' },
                  { onError: (e) => Alert.alert("Couldn't activate", errorMessage(e)) },
                )
              }
            />
          ) : useIt === 'repair' ? (
            <NeuButton
              label="Use on a sneaker"
              icon="repair"
              height={46}
              onPress={() => router.push('/vault/sneakers')}
            />
          ) : canBuy ? (
            <NeuButton
              label={buying ? 'Buying…' : afford ? 'Buy' : 'Not enough'}
              icon={afford ? 'plus' : 'lock'}
              height={46}
              disabled={!afford || buying}
              accessibilityLabel={
                afford
                  ? `Buy ${item.name} for ${price}`
                  : `Not enough ${ASSET_LABELS[item.asset]} for ${item.name}`
              }
              onPress={() => buyItem(item.kind)}
            />
          ) : (
            <Tag icon="check" tone="reward" label="Owned" />
          )}
          {useIt && afford ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Buy another ${item.name} for ${price}`}
              disabled={buying}
              onPress={() => buyItem(item.kind)}
              haptic="light"
              hitSlop={8}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={type.link}>{buying ? 'Buying…' : 'Buy another'}</Text>
            </PressableScale>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <FrostPage scene="market" title="Vault shop" onRefresh={refreshVault} titleIcon="zap" fallback="/vault" contentStyle={{ gap: 34 }}>
      <Enter>
        <GlassCard tone="reward" radius={32} style={{ padding: 22, gap: 16 }}>
          <CardHeader icon="award" tone="reward" title="FitPoints to spend" />
          {v ? (
            <View style={{ gap: 4 }}>
              <AnimatedNumber
                value={v.balances.FP}
                format={(n) => formatToken(n)}
                accessibilityLabel={`${formatToken(v.balances.FP)} FitPoints`}
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  fontFamily: t.font.family.dot,
                  fontSize: 52,
                  lineHeight: 60,
                  color: INK.title,
                  fontVariant: ['tabular-nums'],
                }}
              />
              <Text style={type.body}>and {formatToken(v.balances.FTC)} $FTC for passes</Text>
            </View>
          ) : vault.isError ? (
            <Text style={type.body}>
              Your balances could not be loaded. Go back and open the shop again.
            </Text>
          ) : (
            <Skeleton height={84} radius={16} width="60%" />
          )}
          <Text style={type.meta}>
            FitPoints grow from the $ProFit you hold: 5% of your balance a day.
          </Text>
          {boost ? (
            <Tag
              icon="zap"
              label={`Booster active: ×1.5 $ProFit until ${new Date(boost.expiresAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`}
            />
          ) : null}
          <View style={{ paddingTop: 14, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
            <DemoChainNote text="Demo tokens. Nothing here costs real money." />
          </View>
        </GlassCard>
      </Enter>

      {shop.isLoading ? (
        <SkeletonOut style={{ gap: 20 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading the shop">
          <Skeleton height={76} radius={16} />
          <Skeleton height={76} radius={16} />
          <Skeleton height={76} radius={16} />
          <Skeleton height={76} radius={16} />
        </SkeletonOut>
      ) : shop.isError ? (
        <ErrorState
          error={shop.error}
          onRetry={() => void shop.refetch()}
          title="Couldn't load the shop"
        />
      ) : !items.length ? (
        <View style={{ alignItems: 'center', gap: 12, paddingVertical: 40 }}>
          <Well icon="zap" size={60} />
          <Text style={[type.pageTitle, { fontSize: 20, lineHeight: 26 }]}>
            Nothing in the shop right now
          </Text>
          <Text style={[type.body, { textAlign: 'center' }]}>
            Boosters, repair kits and passes show up here.
          </Text>
        </View>
      ) : (
        <>
          {supplies.length ? (
            <Enter index={1}>
              <Section title="Boosters and repair kits" style={{ gap: 4 }}>
                <OpenList>{supplies.map(row)}</OpenList>
              </Section>
            </Enter>
          ) : null}
          {passes.length ? (
            <Enter index={2}>
              <Section title="Passes" style={{ gap: 4 }}>
                <OpenList>{passes.map(row)}</OpenList>
              </Section>
            </Enter>
          ) : null}
        </>
      )}
    </FrostPage>
  );
}
