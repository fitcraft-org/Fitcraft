import type { MarathonResult, PersonalRecordKey, ProfileInsights, Win } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { memo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { INK, Section } from '@/components/activity/Parts';
import { CardFooter, CardWell } from '@/components/frost/CardParts';
import { GlassCard, TONE } from '@/components/frost/Matte';
import { type IconName } from '@/components/Icon';
import { PressableScale, Skeleton, Text } from '@/components/ui';
import { useMarathonHistory, useMyWins, useUserWins } from '@/features/challenges/queries';
import { clock, shortDate } from '@/features/profile/insights';
import { useTheme } from '@/theme';

import { ACHIEVEMENT_PATH, achievementText, dayMonth } from './ProfileSections';

/** One thing in the case: a win, a marathon medal, a personal record or a badge. */
interface Trophy {
  key: string;
  kind: 'Challenge win' | 'Marathon medal' | 'Personal record' | 'Badge';
  icon: IconName | { path: string };
  /** A record's time, set large. */
  value?: string;
  title: string;
  meta: string;
  spoken: string;
  onPress?: () => void;
}

const SHORT_KIND: Record<Trophy['kind'], string> = { 'Challenge win': 'Win', 'Marathon medal': 'Medal', 'Personal record': 'Record', Badge: 'Badge' };

const TIMED: { key: PersonalRecordKey; name: string }[] = [
  { key: 'run_1k', name: 'Fastest 1 km' },
  { key: 'run_5k', name: 'Fastest 5 km' },
  { key: 'run_10k', name: 'Fastest 10 km' },
  { key: 'run_half', name: 'Fastest half marathon' },
];

/** "TGIF Mission Marathon" from "TGIF Mission Marathon Challenge Winner": the tile already says it is a win. */
const winName = (w: Win) => w.title.replace(/\s+Challenge Winner$/i, '').trim();

/** Everything real, newest kinds first; nothing that is still "not yet". */
function collect(opts: { wins: Win[]; history: MarathonResult[]; ins: ProfileInsights | undefined; openActivity: (id: string) => void; openWins?: () => void }): Trophy[] {
  const out: Trophy[] = [];
  const wins = [...opts.wins].sort((a, b) => b.completedOn.localeCompare(a.completedOn));
  for (const w of wins) {
    const rank = w.marathon?.rank ? `Rank ${w.marathon.rank} of ${w.marathon.entrants}` : null;
    out.push({
      key: `w-${w.id}`,
      kind: 'Challenge win',
      icon: 'trophy',
      title: winName(w),
      meta: [dayMonth(w.completedOn), rank].filter(Boolean).join(' · '),
      spoken: `Challenge win: ${w.title}, ${shortDate(w.completedOn)}${rank ? `, ${rank}` : ''}. ${w.result}`,
      onPress: opts.openWins,
    });
  }
  // A finished marathon that already shows as a win isn't counted twice.
  const won = new Set(opts.wins.map((w) => w.refId));
  for (const h of opts.history.filter((x) => x.completed && !won.has(x.marathonId))) {
    out.push({
      key: `m-${h.marathonId}`,
      kind: 'Marathon medal',
      icon: 'award',
      title: h.title,
      meta: `${h.edition} · ${h.result}`,
      spoken: `Marathon medal: ${h.title}, ${h.edition}. ${h.result}${h.rank ? `, rank ${h.rank} of ${h.entrants}` : ''}`,
      onPress: opts.openWins,
    });
  }
  const records = opts.ins?.records ?? [];
  for (const { key, name } of TIMED) {
    const r = records.find((x) => x.key === key);
    if (!r) continue;
    out.push({
      key: `r-${key}`,
      kind: 'Personal record',
      icon: 'timer',
      value: clock(r.value),
      title: name,
      meta: dayMonth(r.localDate),
      spoken: `Personal record: ${name} in ${clock(r.value)}, ${shortDate(r.localDate)}. Opens the activity`,
      onPress: () => opts.openActivity(r.activityId),
    });
  }
  for (const a of (opts.ins?.achievements ?? []).filter((x) => x.earned)) {
    const { name, sub } = achievementText(a);
    out.push({ key: `a-${a.key}`, kind: 'Badge', icon: { path: ACHIEVEMENT_PATH[a.key] }, title: name, meta: sub, spoken: `Badge: ${name}, ${sub}` });
  }
  return out.slice(0, 12);
}

const Tile = memo(function Tile({ x }: { x: Trophy }) {
  const t = useTheme();
  const body = (
    <GlassCard radius={22} level="row" style={styles.tile}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {typeof x.icon === 'string' ? (
          <CardWell icon={x.icon} tone="reward" size={34} />
        ) : (
          <View style={styles.badge}>
            <Svg width={17} height={17} viewBox="0 0 24 24">
              <Path d={x.icon.path} fill="none" stroke={TONE.reward.ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </View>
        )}
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>
          {SHORT_KIND[x.kind]}
        </Text>
      </View>
      <View style={{ gap: 3 }}>
        {x.value ? <Text style={{ fontSize: 24, lineHeight: 29, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>{x.value}</Text> : null}
        <Text numberOfLines={3} style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>
          {x.title}
        </Text>
        <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>
          {x.meta}
        </Text>
      </View>
    </GlassCard>
  );
  if (!x.onPress)
    return (
      <View accessible accessibilityLabel={x.spoken}>
        {body}
      </View>
    );
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={x.spoken} onPress={x.onPress} haptic="light" scaleTo={0.97}>
      {body}
    </PressableScale>
  );
});

function Case({ items, loading, self, onRecords }: { items: Trophy[]; loading: boolean; self: boolean; onRecords: () => void }) {
  const t = useTheme();
  const router = useRouter();
  if (loading && !items.length) return <Skeleton height={190} radius={22} />;
  if (!items.length) {
    if (!self) return null;
    return (
      <Section title="Trophy case">
        <GlassCard radius={28} style={{ padding: 20, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <CardWell icon="trophy" tone="reward" size={40} />
            <Text style={{ flex: 1, fontSize: 17, lineHeight: 23, fontFamily: t.font.family.semibold, color: INK.title }}>Your first trophy is close</Text>
          </View>
          <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.body }}>Finish a challenge or a marathon, or run your first timed 1 km. Wins, medals and records line up here.</Text>
          <CardFooter label="Find a challenge" onPress={() => router.navigate('/challenges')} />
        </GlassCard>
      </Section>
    );
  }
  return (
    <Section title="Trophy case" action="See records" onAction={onRecords}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityLabel={`Trophy case, ${items.length} ${items.length === 1 ? 'item' : 'items'}. Swipe for more`}
        style={{ marginHorizontal: -20, flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
      >
        {items.map((x) => (
          <Tile key={x.key} x={x} />
        ))}
      </ScrollView>
    </Section>
  );
}

/** Your trophy case: wins (with body-goal wins only you see), finished marathons, records and badges. */
export function MyTrophyCase({ insights, onRecords }: { insights: ProfileInsights | undefined; onRecords: () => void }) {
  const router = useRouter();
  const wins = useMyWins();
  const history = useMarathonHistory();
  const items = collect({ wins: wins.data ?? [], history: history.data ?? [], ins: insights, openActivity: (id) => router.push(`/activity/${id}`), openWins: () => router.push('/challenges/wins') });
  return <Case items={items} loading={wins.isLoading || history.isLoading} self onRecords={onRecords} />;
}

/** Someone's trophy case: the wins they show, and the records and badges their privacy settings share with you. */
export function TheirTrophyCase({ handle, insights, onRecords }: { handle: string; insights: ProfileInsights | undefined; onRecords: () => void }) {
  const router = useRouter();
  const wins = useUserWins(handle);
  const items = collect({ wins: wins.data ?? [], history: [], ins: insights, openActivity: (id) => router.push(`/activity/${id}`) });
  return <Case items={items} loading={wins.isLoading} self={false} onRecords={onRecords} />;
}

const styles = StyleSheet.create({
  tile: { flex: 1, width: 160, minHeight: 150, padding: 14, gap: 14 },
  badge: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft, borderWidth: 1, borderColor: TONE.reward.wash },
});
