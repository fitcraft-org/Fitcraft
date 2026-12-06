import { SNEAKER_RARITIES, type MarketListing } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View, useWindowDimensions } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { CARD_HAIRLINE, CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, NeuSegment } from '@/components/frost/Matte';
import { AnimatedNumber, Chip, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import {
  DemoChainNote,
  DemoNote,
  SneakerTile,
  Well,
  cap,
  formatToken,
  sneakerName,
  useVaultType,
} from '@/components/vault/VaultUi';
import { useBuy, useCancelListing, useMarket, useVault, refreshVault } from '@/features/vault/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

type Sort = 'newest' | 'price_asc' | 'price_desc';

const GAP = 12;

/** One sneaker for sale: the tile, its price and seller in words, and one action. */
function ListingCard({ l, ftc, width }: { l: MarketListing; ftc: number; width: number }) {
  const type = useVaultType();
  const router = useRouter();
  const buy = useBuy();
  const cancel = useCancelListing();
  const afford = ftc >= l.priceFtc;
  return (
    <View style={{ gap: 10 }}>
      <SneakerTile
        s={l.sneaker}
        width={width}
        onPress={() => router.push(`/vault/sneakers/${l.sneaker.id}`)}
      />
      <View style={{ paddingHorizontal: 4, gap: 1 }}>
        <Text style={type.number} accessibilityLabel={`Price ${formatToken(l.priceFtc)} $FTC`}>
          {formatToken(l.priceFtc)} <Text style={type.meta}>$FTC</Text>
        </Text>
        <Text numberOfLines={1} style={type.meta}>
          {l.isMine ? 'Your listing' : `Sold by @${l.seller.handle}`}
        </Text>
      </View>
      {l.isMine ? (
        <NeuButton
          label={cancel.isPending ? 'Cancelling…' : 'Cancel listing'}
          height={46}
          disabled={cancel.isPending}
          onPress={() =>
            cancel.mutate(l.id, { onError: (e) => Alert.alert("Couldn't cancel", errorMessage(e)) })
          }
        />
      ) : (
        <NeuButton
          label={buy.isPending ? 'Buying…' : afford ? 'Buy' : 'Not enough $FTC'}
          height={46}
          disabled={!afford || buy.isPending}
          accessibilityLabel={
            afford
              ? `Buy ${sneakerName(l.sneaker)} for ${formatToken(l.priceFtc)} $FTC`
              : `Not enough $FTC for ${sneakerName(l.sneaker)}`
          }
          onPress={() =>
            Alert.alert(`Buy ${sneakerName(l.sneaker)}?`, `${l.priceFtc} $FTC`, [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Buy',
                onPress: () =>
                  buy.mutate(l.id, {
                    onSuccess: (s) => {
                      void Haptics.notificationAsync(
                        Haptics.NotificationFeedbackType.Success,
                      ).catch(() => undefined);
                      router.push(`/vault/sneakers/${s.id}`);
                    },
                    onError: (e) => Alert.alert("Couldn't buy", errorMessage(e)),
                  }),
              },
            ])
          }
        />
      )}
    </View>
  );
}

/** The sneaker marketplace: Genesis drops from FitCraft and listings from members. */
export default function MarketScreen() {
  const t = useTheme();
  const type = useVaultType();
  const { width } = useWindowDimensions();
  const [sort, setSort] = useState<Sort>('newest');
  const [rarity, setRarity] = useState<string | undefined>();
  const [mine, setMine] = useState(false);
  const q = useMarket({ sort, rarity, mine });
  const vault = useVault();
  const ftc = vault.data?.balances.FTC ?? 0;
  const cell = Math.floor((width - 40 - GAP) / 2);
  const filtered = !!rarity || mine;

  return (
    <FrostPage scene="market" title="Trade sneakers" onRefresh={refreshVault} titleIcon="swap" fallback="/vault" contentStyle={{ gap: 34 }}>
      <Enter>
        <GlassCard tone="reward" radius={32} style={{ padding: 22, gap: 14 }}>
          <CardHeader icon="wallet" tone="reward" title="Your $FTC to spend" />
          {vault.isLoading ? (
            <Skeleton height={56} radius={14} width="50%" />
          ) : (
            <AnimatedNumber
              value={ftc}
              format={(n) => formatToken(n)}
              accessibilityLabel={`${formatToken(ftc)} $FTC`}
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontFamily: t.font.family.dot,
                fontSize: 48,
                lineHeight: 56,
                color: INK.title,
                fontVariant: ['tabular-nums'],
              }}
            />
          )}
          <Text style={type.body}>
            Buy sneakers from FitCraft Genesis drops and from other members, or list your own from
            its page.
          </Text>
          <View style={{ paddingTop: 14, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
            <DemoChainNote text="All trades settle in demo $FTC. No real money." />
          </View>
        </GlassCard>
      </Enter>

      <Enter index={1}>
        <Section title="Sneakers for sale">
          <NeuSegment
            accessibilityLabel="Sort listings"
            options={[
              { key: 'newest', label: 'Newest' },
              { key: 'price_asc', label: 'Lowest price' },
              { key: 'price_desc', label: 'Highest price' },
            ]}
            value={sort}
            onChange={setSort}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -20 }}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
          >
            <Chip
              label="All"
              selected={!rarity && !mine}
              onPress={() => (setRarity(undefined), setMine(false))}
            />
            <Chip label="My listings" selected={mine} onPress={() => setMine((m) => !m)} />
            {SNEAKER_RARITIES.map((r) => (
              <Chip
                key={r}
                label={cap(r)}
                selected={rarity === r}
                onPress={() => setRarity(rarity === r ? undefined : r)}
              />
            ))}
          </ScrollView>

          {q.isLoading ? (
            <SkeletonOut style={{ flexDirection: 'row', gap: GAP }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading listings">
              <Skeleton height={300} radius={24} style={{ flex: 1 }} />
              <Skeleton height={300} radius={24} style={{ flex: 1 }} />
            </SkeletonOut>
          ) : q.isError ? (
            <ErrorState
              error={q.error}
              onRetry={() => void q.refetch()}
              title="Couldn't load the marketplace"
            />
          ) : !q.data?.length ? (
            <View style={{ alignItems: 'center', gap: 12, paddingVertical: 40 }}>
              <Well icon="swap" size={60} />
              <Text style={[type.pageTitle, { fontSize: 20, lineHeight: 26, textAlign: 'center' }]}>
                {mine
                  ? 'You have nothing listed'
                  : filtered
                    ? 'No sneakers match'
                    : 'Nothing for sale right now'}
              </Text>
              <Text style={[type.body, { textAlign: 'center' }]}>
                {mine
                  ? 'List a sneaker from its page.'
                  : filtered
                    ? 'Try another rarity.'
                    : 'New drops and member listings show up here.'}
              </Text>
              {filtered ? (
                <NeuButton
                  label="Show all sneakers"
                  height={48}
                  onPress={() => (setRarity(undefined), setMine(false))}
                  style={{ marginTop: 4 }}
                />
              ) : null}
            </View>
          ) : (
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                columnGap: GAP,
                rowGap: 24,
                marginTop: 6,
              }}
            >
              {q.data.map((l, i) => (
                <Enter key={l.id} index={i} style={{ width: cell }}>
                  <ListingCard l={l} ftc={ftc} width={cell} />
                </Enter>
              ))}
            </View>
          )}
        </Section>
      </Enter>

      <DemoNote text="Sellers receive the price minus a 5% marketplace fee. All trades settle on the FitCraft Demo Chain." />
    </FrostPage>
  );
}
