import type { Experience, SessionSummary } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { INK, Pill } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuSegment } from '@/components/frost/Matte';
import { EmptyState, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useSessions, type SessionFilters } from '@/features/move/queries';
import { humanize } from '@/lib/format';
import { sessionPhoto } from '@/lib/photos';
import { useTheme } from '@/theme';

const LEVELS: Experience[] = ['beginner', 'intermediate', 'advanced'];
const DURATIONS = [15, 30, 45, 60];

/** One filter: a neutral chip, raised and white when it is on. Tapping it again clears it. */
function FilterChip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress();
      }}
      style={{ height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', borderWidth: 1, borderColor: on ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.12)', backgroundColor: on ? INK.title : 'rgba(255,255,255,0.03)' }}
    >
      <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? '#06121F' : INK.body }}>{label}</Text>
    </Pressable>
  );
}

function SessionCard({ s }: { s: SessionSummary }) {
  const t = useTheme();
  const router = useRouter();
  const yoga = s.kind === 'yoga';
  return (
    <PressableScale
      accessibilityRole="button"
      onPress={() => router.push(`/session/${s.id}`)}
      accessibilityLabel={`${s.title}. ${humanize(s.level)}, ${s.durationMinutes} minutes${s.equipment.length ? `, needs ${s.equipment.join(', ')}` : ', no equipment'}${s.isDemo ? '. Sample content' : ''}`}
      scaleTo={0.985}
      haptic="light"
      style={styles.card}
    >
      <Image source={s.coverUrl ? { uri: s.coverUrl } : sessionPhoto(s.kind, s.focus, s.id)} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} accessible={false} />
      <LinearGradient colors={['rgba(14,15,18,0.2)', 'rgba(14,15,18,0.3)', 'rgba(14,15,18,0.92)']} locations={[0, 0.38, 1]} style={StyleSheet.absoluteFill} />
      <View style={{ flexDirection: 'row', gap: 6, padding: 14, overflow: 'hidden' }}>
        <Pill onPhoto label={humanize(s.level)} />
        <Pill
          onPhoto
          label={s.equipment.length === 0 ? 'No equipment' : s.equipment.length === 1 ? humanize(s.equipment[0]!) : `${humanize(s.equipment[0]!)} +${s.equipment.length - 1}`}
          icon={s.equipment.length ? 'dumbbell' : undefined}
        />
        <View style={{ flex: 1 }} />
        {s.isDemo ? <Pill onPhoto label="Sample" /> : null}
      </View>
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14, padding: 18 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 13, lineHeight: 17, color: INK.body }}>
            {yoga ? 'YogaCraft' : 'GymCraft'}
            {s.focus.length ? ` · ${s.focus.slice(0, 2).map(humanize).join(', ')}` : ''}
          </Text>
          <Text numberOfLines={2} style={{ fontSize: 21, lineHeight: 26, letterSpacing: -0.2, fontFamily: t.font.family.semibold, color: INK.title }}>
            {s.title}
          </Text>
          <Text numberOfLines={2} style={{ fontSize: 14, lineHeight: 20, color: INK.body }}>
            {s.summary}
          </Text>
          {s.instructor ? (
            <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.muted }}>
              With {s.instructor.displayName}
              {s.instructor.isVerifiedExpert ? ' · Verified expert' : ''}
            </Text>
          ) : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontFamily: t.font.family.dot, fontSize: 32, lineHeight: 36, color: INK.title, fontVariant: ['tabular-nums'] }}>{s.durationMinutes}</Text>
          <Text style={{ fontSize: 13, lineHeight: 16, fontFamily: t.font.family.meta, color: INK.body }}>min</Text>
        </View>
      </View>
    </PressableScale>
  );
}

/** The session library: guided GymCraft and YogaCraft sessions, filtered by level, time and equipment. */
export default function MoveLibrary() {
  const t = useTheme();
  const [filters, setFilters] = useState<SessionFilters>({ kind: 'gym' });
  const q = useSessions(filters);
  const toggle = <K extends keyof SessionFilters>(k: K, v: SessionFilters[K]) => setFilters((f) => ({ ...f, [k]: f[k] === v ? undefined : v }));
  const hasFilters = !!(filters.level || filters.maxMinutes || filters.equipment);
  const sessions = q.data ?? [];

  return (
    <FrostPage scene="activity" title="Library" fallback="/" onRefresh={() => q.refetch()}>
      <Enter style={{ gap: 14 }}>
        <NeuSegment
          accessibilityLabel="Library"
          options={[
            { key: 'gym', label: 'GymCraft' },
            { key: 'yoga', label: 'YogaCraft' },
          ]}
          value={filters.kind === 'yoga' ? 'yoga' : 'gym'}
          onChange={(kind) => setFilters((f) => ({ ...f, kind }))}
        />
        <Text style={{ marginHorizontal: 2, fontSize: 15, lineHeight: 21, fontFamily: t.font.family.regular, color: INK.muted }}>{filters.kind === 'yoga' ? 'Breathe, stretch, restore.' : 'Strength, technique, sweat.'}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
          {LEVELS.map((l) => (
            <FilterChip key={l} label={humanize(l)} on={filters.level === l} onPress={() => toggle('level', l)} />
          ))}
          {DURATIONS.map((d) => (
            <FilterChip key={d} label={`≤ ${d} min`} on={filters.maxMinutes === d} onPress={() => toggle('maxMinutes', d)} />
          ))}
          <FilterChip label="No equipment" on={filters.equipment === 'none'} onPress={() => toggle('equipment', 'none')} />
        </ScrollView>
      </Enter>

      {q.isLoading ? (
        <SkeletonOut style={{ gap: 16 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading sessions">
          <Skeleton height={248} radius={28} />
          <Skeleton height={248} radius={28} />
        </SkeletonOut>
      ) : q.isError && !sessions.length ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load sessions" />
      ) : !sessions.length ? (
        <EmptyState
          icon="move"
          title="No sessions match"
          body={hasFilters ? 'Try removing a filter.' : 'New sessions are added regularly.'}
          action={hasFilters ? { label: 'Clear filters', onPress: () => setFilters({ kind: filters.kind }) } : undefined}
        />
      ) : (
        <View style={{ gap: 16 }}>
          {sessions.map((s, i) => (
            <Enter key={s.id} index={Math.min(i + 1, 6)}>
              <SessionCard s={s} />
            </Enter>
          ))}
        </View>
      )}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  card: { height: 248, borderRadius: 28, overflow: 'hidden', backgroundColor: '#1C1E23' },
});
