import { useRouter } from 'expo-router';
import { View, useWindowDimensions } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton } from '@/components/frost/Matte';
import { Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { NavRow, OpenList, SneakerTile, Well, useVaultType } from '@/components/vault/VaultUi';
import { useSneakers, refreshVault } from '@/features/vault/queries';
import { useTheme } from '@/theme';

const GAP = 12;

/** Every sneaker you own, equipped first, as a grid of large tiles. */
export default function SneakersScreen() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const q = useSneakers();
  const cell = Math.floor((width - 40 - GAP) / 2);
  const list = q.data ?? [];

  return (
    <FrostPage scene="market" title="My sneakers" onRefresh={refreshVault} titleIcon="sneaker" fallback="/vault" contentStyle={{ gap: 34 }}>
      {q.isLoading ? (
        <SkeletonOut style={{ gap: 24 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading your sneakers">
          <Skeleton height={64} radius={16} width="70%" />
          <View style={{ flexDirection: 'row', gap: GAP }}>
            <Skeleton height={250} radius={24} style={{ flex: 1 }} />
            <Skeleton height={250} radius={24} style={{ flex: 1 }} />
          </View>
        </SkeletonOut>
      ) : q.isError ? (
        <ErrorState
          error={q.error}
          onRetry={() => void q.refetch()}
          title="Couldn't load your sneakers"
        />
      ) : !list.length ? (
        <Enter>
          <View style={{ alignItems: 'center', gap: 14, paddingVertical: 48 }}>
            <Well icon="sneaker" size={64} />
            <Text
              accessibilityRole="header"
              style={[type.pageTitle, { fontSize: 22, lineHeight: 28 }]}
            >
              No sneakers yet
            </Text>
            <Text style={[type.body, { textAlign: 'center', maxWidth: 300 }]}>
              Claim your free starter pack in the Vault.
            </Text>
            <NeuButton
              label="Open the Vault"
              icon="wallet"
              wellIcon
              height={54}
              onPress={() => router.navigate('/vault')}
              style={{ alignSelf: 'stretch', marginTop: 6 }}
            />
          </View>
        </Enter>
      ) : (
        <>
          <Enter>
            <View style={{ gap: 6, paddingHorizontal: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                <Text
                  style={{
                    fontFamily: t.font.family.dot,
                    fontSize: 44,
                    lineHeight: 50,
                    color: INK.title,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {list.length}
                </Text>
                <Text style={[type.body, { color: INK.muted }]}>
                  sneaker{list.length === 1 ? '' : 's'}
                </Text>
              </View>
              <Text style={type.body}>The equipped one earns on every verified workout.</Text>
            </View>
          </Enter>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
            {list.map((s, i) => (
              <Enter key={s.id} index={i + 1} style={{ width: cell }}>
                <SneakerTile s={s} width={cell} />
              </Enter>
            ))}
          </View>
          <Section title="Get more sneakers">
            <OpenList>
              <NavRow
                icon="sparkle"
                tone="action"
                title="Projenation"
                body="Breed a new sneaker from two of yours"
                onPress={() => router.push('/vault/projenation')}
              />
              <NavRow
                icon="swap"
                tone="action"
                title="Marketplace"
                body="Buy and sell sneakers"
                onPress={() => router.push('/vault/market')}
              />
            </OpenList>
          </Section>
        </>
      )}
    </FrostPage>
  );
}
