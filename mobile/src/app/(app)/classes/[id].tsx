import { LANGUAGE_NAME, LEVEL_LABEL, SESSION_JOIN_EARLY_MINUTES } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { ClassActions, ClassState } from '@/components/activity/Live';
import { INK, Pill, Section } from '@/components/activity/Parts';
import { PracticeShare } from '@/components/activity/PracticeShare';
import { clockTime, minutesLine, zoneLabel } from '@/components/activity/format';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard } from '@/components/frost/Matte';
import { Avatar, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useLiveClass } from '@/features/crafts/queries';
import { deviceTimeZone } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

function Fact({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12, paddingVertical: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: 'rgba(255,255,255,0.06)' }}>
      <Text style={{ width: 104, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.meta }}>{label}</Text>
      <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>{value}</Text>
    </View>
  );
}

/** A live class: when it is in your time, who teaches it, who can join, and the one action that fits now. */
export default function LiveClassScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useLiveClass(id);
  const now = useNow(30_000);
  const [share, setShare] = useState(false);
  const c = q.data;

  return (
    <FrostPage scene="activity" title="Live class" right={c ? <LiquidButton size={44} icon="share" accessibilityLabel="Share this class" onPress={() => setShare(true)} /> : null} fallback="/" onRefresh={() => q.refetch()} contentStyle={{ gap: 34 }}>
      {q.isError && !c ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !c ? (
        <SkeletonOut style={{ gap: 34 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this class">
          <Skeleton height={260} radius={32} />
          <View style={{ gap: 22 }}>
            <Skeleton width={120} height={22} />
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} height={20} />
            ))}
          </View>
        </SkeletonOut>
      ) : (
        <>
          <Enter>
            <GlassCard radius={32} tone={c.craft === 'yoga' ? 'calm' : 'move'} style={{ padding: 22, gap: 18 }}>
              <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
                <Avatar name={c.teacher.user.displayName} url={c.teacher.user.avatarUrl} size={72} />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Text accessibilityRole="header" numberOfLines={3} style={{ fontSize: 26, lineHeight: 31, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: INK.title }}>
                    {c.title}
                  </Text>
                  <Text numberOfLines={2} style={{ fontSize: 15, lineHeight: 20, color: INK.body }}>
                    {c.teacher.user.displayName} · {c.teacher.title}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <ClassState c={c} now={now} />
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pill label={c.access === 'free' ? 'Free' : 'Premium'} icon={c.eligible ? undefined : 'lock'} />
                  {c.sample ? <Pill label="Sample" /> : null}
                </View>
              </View>
              <ClassActions c={c} full onSchedule={() => router.push({ pathname: '/crafts/[craft]/schedule', params: { craft: c.craft } })} />
            </GlassCard>
          </Enter>

          <Enter index={1}>
            <Section title="About this class">
              <View>
                <Fact label="When" value={`${new Date(c.startsAt).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}, ${clockTime(c.startsAt)}`} />
                <Fact label="Length" value={minutesLine(c.durationMin)} />
                <Fact label="Language" value={LANGUAGE_NAME[c.language]} />
                <Fact label="Level" value={LEVEL_LABEL[c.level]} />
                <Fact label="Who can join" value={c.accessLine} last={!c.series} />
                {c.series ? <Fact label="Repeats" value={c.series.line} last /> : null}
              </View>
              <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 19, fontFamily: t.font.family.meta, color: INK.meta }}>
                Times are in your time zone ({zoneLabel(deviceTimeZone())}). Join opens {SESSION_JOIN_EARLY_MINUTES} minutes before the start and runs on the teacher&apos;s own video link.
                {c.ineligibleReason ? ` ${c.ineligibleReason}.` : ''}
              </Text>
            </Section>
          </Enter>

          <PracticeShare visible={share} onClose={() => setShare(false)} type="live_class" id={c.id} title={c.title} />
        </>
      )}
    </FrostPage>
  );
}
