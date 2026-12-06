import { CRAFT_LABEL, LANGUAGE_NAME, LEVEL_LABEL, type ClassLanguage, type Craft, type CraftAccess, type LiveClass } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { ClassState } from '@/components/activity/Live';
import { Facts, INK } from '@/components/activity/Parts';
import { clockTime, minutesLine, zoneLabel } from '@/components/activity/format';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, NeuSegment } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { EmptyState, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useCraftSchedule } from '@/features/crafts/queries';
import { deviceTimeZone } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

/** A day in the strip: weekday over the date; the chosen one raised and white. */
function DayChip({ date, on, count, onPress }: { date: string; on: boolean; count: number; onPress: () => void }) {
  const t = useTheme();
  const d = new Date(`${date}T12:00:00`);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      accessibilityLabel={`${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${count} classes`}
      onPress={onPress}
      style={{ width: 52, height: 68, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: on ? INK.title : 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: on ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.1)' }}
    >
      <Text style={{ fontSize: 13, lineHeight: 16, fontFamily: t.font.family.medium, color: on ? '#3A4250' : INK.meta }}>{d.toLocaleDateString('en-GB', { weekday: 'short' })}</Text>
      <Text style={{ fontSize: 19, lineHeight: 23, fontFamily: t.font.family.metric, color: on ? '#06121F' : INK.title }}>{d.getDate()}</Text>
    </Pressable>
  );
}

function ClassRow({ c, now, onPress }: { c: LiveClass; now: number; onPress: () => void }) {
  const t = useTheme();
  // The time is already on the left: a state line is only shown when it adds something (live, starting soon, ended, cancelled).
  const showState = c.state !== 'upcoming' || new Date(c.startsAt).getTime() - now < 60 * 60_000;
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={`${clockTime(c.startsAt)}, ${c.title} with ${c.teacher.user.displayName}${c.reminded ? ', reminder on' : c.access === 'premium' && !c.eligible ? ', Premium' : ''}`} onPress={onPress} scaleTo={0.985} haptic="light" style={{ flexDirection: 'row', gap: 14, paddingVertical: 16 }}>
      <View style={{ width: 56 }}>
        <Text style={{ fontSize: 17, lineHeight: 21, fontFamily: t.font.family.metric, color: c.state === 'ended' ? INK.faint : INK.title, fontVariant: ['tabular-nums'] }}>{clockTime(c.startsAt)}</Text>
        <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>{minutesLine(c.durationMin)}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: c.state === 'ended' ? INK.muted : INK.title }}>
          {c.title}
        </Text>
        <Facts lines={2} items={[c.teacher.user.displayName, LANGUAGE_NAME[c.language], LEVEL_LABEL[c.level], c.access === 'free' ? 'Free' : 'Premium']} />
        {showState ? (
          <View style={{ marginTop: 2 }}>
            <ClassState c={c} now={now} />
          </View>
        ) : null}
      </View>
      <View style={{ justifyContent: 'center' }}>
        {c.reminded ? <Icon name="bell" size={16} color={ACCENT.ink} filled /> : c.access === 'premium' && !c.eligible ? <Icon name="lock" size={16} color={INK.faint} /> : <Icon name="chevronRight" size={16} color={INK.faint} />}
      </View>
    </PressableScale>
  );
}

/** "View schedule": a week of live classes in your own time zone, with a day strip and filters. */
export default function CraftScheduleScreen() {
  const t = useTheme();
  const router = useRouter();
  const { craft: raw } = useLocalSearchParams<{ craft: string }>();
  const craft: Craft = raw === 'gym' ? 'gym' : 'yoga';
  const [access, setAccess] = useState<'all' | CraftAccess>('all');
  const [language, setLanguage] = useState<ClassLanguage | null>(null);
  const q = useCraftSchedule(craft, { days: 7, access: access === 'all' ? undefined : access, language: language ?? undefined });
  const now = useNow(30_000);
  const days = useMemo(() => q.data?.days ?? [], [q.data]);
  const [picked, setPicked] = useState<string | null>(null);
  const day = days.find((d) => d.localDate === picked) ?? days[0];
  // Earliest first, whatever order the classes arrive in.
  const classes = useMemo(() => [...(day?.classes ?? [])].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()), [day]);
  const filtered = access !== 'all' || language !== null;

  return (
    <FrostPage scene="activity" title={`${CRAFT_LABEL[craft]} schedule`} fallback="/" onRefresh={() => q.refetch()}>
      <Enter>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 2 }} style={{ marginHorizontal: -2 }}>
          {q.isLoading
            ? Array.from({ length: 7 }, (_, i) => <Skeleton key={i} width={52} height={68} radius={20} />)
            : days.map((d) => (
                <DayChip
                  key={d.localDate}
                  date={d.localDate}
                  count={d.classes.length}
                  on={d.localDate === day?.localDate}
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => undefined);
                    setPicked(d.localDate);
                  }}
                />
              ))}
        </ScrollView>
      </Enter>

      <Enter index={1}>
        <NeuSegment
          options={[
            { key: 'all', label: 'All classes' },
            { key: 'free', label: 'Free' },
            { key: 'premium', label: 'Premium' },
          ]}
          value={access}
          onChange={setAccess}
          height={44}
          accessibilityLabel="Access"
        />
      </Enter>
      {(q.data?.languages.length ?? 0) > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {[null, ...(q.data?.languages ?? [])].map((l) => {
            const on = language === l;
            return (
              <Pressable
                key={l ?? 'any'}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={l ? LANGUAGE_NAME[l] : 'Any language'}
                hitSlop={{ top: 4, bottom: 4 }}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => undefined);
                  setLanguage(l);
                }}
                style={{ height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', borderWidth: 1, borderColor: on ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.12)', backgroundColor: on ? INK.title : 'transparent' }}
              >
                <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? '#06121F' : INK.body }}>{l ? LANGUAGE_NAME[l] : 'Any language'}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <SkeletonOut style={{ gap: 22, marginTop: 12 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading classes">
          <Skeleton width={180} height={24} />
          {Array.from({ length: 4 }, (_, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 14 }}>
              <Skeleton width={56} height={40} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="70%" height={18} />
                <Skeleton width="90%" height={14} />
              </View>
            </View>
          ))}
        </SkeletonOut>
      ) : !day || !classes.length ? (
        <EmptyState
          icon="calendar"
          title="No classes that day"
          body={filtered ? 'Try another day, or clear the filters.' : 'Try another day in the strip above.'}
          action={
            filtered
              ? {
                  label: 'Clear filters',
                  onPress: () => {
                    setAccess('all');
                    setLanguage(null);
                  },
                }
              : undefined
          }
        />
      ) : (
        // Keyed by day: picking another day fades its classes in.
        <Enter key={day.localDate} index={2} style={{ marginTop: 12 }}>
          <Text accessibilityRole="header" style={{ marginHorizontal: 2, marginBottom: 4, fontSize: 22, lineHeight: 28, letterSpacing: -0.3, fontFamily: t.font.family.semibold, color: INK.title }}>
            {new Date(`${day.localDate}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
          </Text>
          {classes.map((c, i) => (
            <View key={c.id}>
              {i ? <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', marginLeft: 70 }} /> : null}
              <ClassRow c={c} now={now} onPress={() => router.push(`/classes/${c.id}`)} />
            </View>
          ))}
        </Enter>
      )}
      <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 19, fontFamily: t.font.family.meta, color: INK.meta }}>
        Times are in your time zone ({zoneLabel(q.data?.timeZone ?? deviceTimeZone())}). Join opens 10 minutes before a class starts.
      </Text>
    </FrostPage>
  );
}
