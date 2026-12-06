import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { ExpertCard } from '@/components/CommunityCards';
import { CardFooter, CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useVaultType } from '@/components/vault/VaultUi';
import { useExperts } from '@/features/community/queries';
import { humanize } from '@/lib/format';
import { useTheme } from '@/theme';

/** One filter: the chosen chip rises, the rest stay cut in (the same chips as Clubs). */
function FilterChip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  const text = (
    <Text numberOfLines={1} style={{ fontFamily: on ? t.font.family.semibold : t.font.family.regular, fontSize: 14, lineHeight: 19, color: on ? INK.title : INK.muted }}>
      {label}
    </Text>
  );
  return (
    <Pressable accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress}>
      {on ? (
        <SoftRaised radius={22} style={styles.chip}>
          {text}
        </SoftRaised>
      ) : (
        <SoftWell radius={22} style={styles.chip}>
          {text}
        </SoftWell>
      )}
    </Pressable>
  );
}

export default function Experts() {
  const type = useVaultType();
  const router = useRouter();
  const [discipline, setDiscipline] = useState<string | undefined>();
  const all = useExperts({});
  const q = useExperts({ discipline });
  const disciplines = useMemo(() => Array.from(new Set((all.data ?? []).map((e) => e.discipline))).sort(), [all.data]);
  const experts = q.data ?? [];

  return (
    <FrostPage scene="clubs" title="Experts" fallback="/clubs" contentStyle={{ gap: 32 }} onRefresh={() => q.refetch()}>
      <Enter>
        <GlassCard radius={32} tone="social" level="hero" style={{ padding: 22, gap: 14 }}>
          <CardHeader size="lg" header icon="shield" tone="social" title="Verified by FitCraft" meta="Trainers, teachers and dieticians" />
          <Text style={type.body}>The FitCraft team reviews every expert’s credentials. Asking is a request, not a booking.</Text>
          <CardFooter label="My requests" value="Sent and replies" icon="send" onPress={() => router.push('/experts/requests')} />
        </GlassCard>
      </Enter>

      <Enter index={1} style={{ gap: 14 }}>
        <SectionLabel title="Experts" right={q.data ? String(experts.length) : undefined} style={{ marginHorizontal: 2 }} />
        {disciplines.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingVertical: 4 }} accessibilityRole="tablist" accessibilityLabel="Kind of expert">
            <FilterChip label="All" on={!discipline} onPress={() => setDiscipline(undefined)} />
            {disciplines.map((d) => (
              <FilterChip key={d} label={humanize(d)} on={discipline === d} onPress={() => setDiscipline(d)} />
            ))}
          </ScrollView>
        ) : null}
        {q.isLoading ? (
          <SkeletonOut style={{ gap: 14 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading experts">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={150} radius={26} />
            ))}
          </SkeletonOut>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : experts.length ? (
          experts.map((e, i) => (
            <Enter key={e.user.id} index={i + 1}>
              <ExpertCard expert={e} />
            </Enter>
          ))
        ) : (
          <EmptyState
            icon="shield"
            title={discipline ? `No ${humanize(discipline).toLowerCase()} experts yet` : 'No experts listed yet'}
            body="Verified trainers, yoga teachers and dieticians will appear here once their credentials are reviewed."
            action={discipline ? { label: 'Show all experts', onPress: () => setDiscipline(undefined) } : undefined}
          />
        )}
      </Enter>
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  chip: { height: 44, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
});
