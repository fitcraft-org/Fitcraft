import { SNEAKER_CLASS_INFO, SNEAKER_CLASSES, type ModelsQuery, type SneakerClass } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuSegment } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Chip, ChipRow, DemoNote, Grid, GridSkeleton, ModelCard } from '@/components/market/Parts';
import { EmptyState, Enter, ErrorState, SkeletonOut, Text } from '@/components/ui';
import { useModels } from '@/features/market/queries';
import { useTheme } from '@/theme';

/** FitCraft Sneakers: every model, by class, sorted as you like. */
export default function CollectionScreen() {
  const t = useTheme();
  const router = useRouter();
  const [cls, setCls] = useState<SneakerClass | null>(null);
  const [sort, setSort] = useState<ModelsQuery['sort']>('featured');
  const q = useModels({ class: cls ?? undefined, sort });
  const count = q.data?.length ?? 0;

  return (
    <FrostPage scene="market" title="FitCraft Sneakers" fallback="/" contentStyle={{ gap: 26 }}>
      <Enter style={{ gap: 10, marginHorizontal: 2 }}>
        <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
          The collection
        </Text>
        <Text style={{ fontSize: 16, lineHeight: 23, color: INK.body }}>Sneaker NFTs for FitCraft marathons. Each class earns most in its own sports; every pair earns as you move.</Text>
      </Enter>

      <Enter index={1} style={{ gap: 14 }}>
        <ChipRow label="Class">
          {([null, ...SNEAKER_CLASSES] as (SneakerClass | null)[]).map((c) => (
            <Chip key={c ?? 'all'} label={c ? SNEAKER_CLASS_INFO[c].label : 'All classes'} hint={c ? SNEAKER_CLASS_INFO[c].blurb : undefined} on={c === cls} onPress={() => setCls(c)} />
          ))}
        </ChipRow>
        {cls ? (
          <Text style={{ marginHorizontal: 2, fontSize: 14, lineHeight: 20, color: INK.muted }}>
            {SNEAKER_CLASS_INFO[cls].label}: {SNEAKER_CLASS_INFO[cls].blurb.toLowerCase()}.
          </Text>
        ) : null}
        <NeuSegment
          options={[
            { key: 'featured', label: 'Featured' },
            { key: 'price_asc', label: 'Price: low' },
            { key: 'price_desc', label: 'Price: high' },
          ]}
          value={sort}
          onChange={setSort}
          height={46}
          accessibilityLabel="Sort"
        />
      </Enter>

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !q.data ? (
        <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading sneakers">
          <GridSkeleton />
        </SkeletonOut>
      ) : count ? (
        <Enter>
          <View style={{ gap: 16 }}>
            <SectionLabel title={cls ? `${SNEAKER_CLASS_INFO[cls].label} sneakers` : 'All sneakers'} right={`${count} ${count === 1 ? 'pair' : 'pairs'}`} style={{ marginHorizontal: 2 }} />
            <Grid items={q.data} render={(m) => <ModelCard m={m} onPress={() => router.push(`/market/sneakers/${m.slug}`)} />} />
          </View>
        </Enter>
      ) : (
        <EmptyState icon="sneaker" title="No sneakers in this class yet" body="Try another class." action={cls ? { label: 'Show all classes', onPress: () => setCls(null) } : undefined} />
      )}

      <DemoNote text="On the FitCraft Demo Chain: prices are in demo $FTC, no real money." />
    </FrostPage>
  );
}
