import type { DayCount, LifeStory, LifeStoryInsights } from '@fitcraft/shared';
import { View } from 'react-native';

import { BigNumber, INK } from '@/components/activity/Parts';
import { TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { PressableScale, Skeleton, Text } from '@/components/ui';
import { ScrubBars } from '@/components/viz/ScrubBars';
import { ApiError } from '@/lib/api';
import { useTheme } from '@/theme';

const n = (v: number) => v.toLocaleString();

const utc = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
};
/** "M" for a YYYY-MM-DD day (already in the author's time zone). */
const weekdayLetter = (date: string) => {
  try {
    return utc(date).toLocaleDateString(undefined, { weekday: 'narrow', timeZone: 'UTC' });
  } catch {
    return '';
  }
};
/** "9 Nov" for a YYYY-MM-DD day. */
const shortDay = (date: string) => {
  try {
    return utc(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  } catch {
    return date;
  }
};

/** "1,240 people read your story. 86 said it helped. 12 started Strength Basics after reading it." From the story alone, when insights can't load. */
export function insightWords(s: LifeStory): string {
  const m = s.mine;
  if (!m) return '';
  const parts = [
    m.reads ? `${n(m.reads)} ${m.reads === 1 ? 'person' : 'people'} read your story.` : 'Nobody has read it yet.',
    m.reads ? (m.helpedCount ? `${n(m.helpedCount)} said it helped.` : 'Nobody has said it helped yet.') : null,
    m.inspiredCount ? `${n(m.inspiredCount)} ${m.inspiredCount === 1 ? 'person' : 'people'} started ${s.helped.length === 1 ? s.helped[0]!.title : 'one of the things that helped you'} after reading it.` : null,
  ];
  return parts.filter(Boolean).join(' ');
}

/** Reads over the last 14 days as sky bars; tap or drag to read a day. The words carry the same facts. */
function ReadsChart({ days }: { days: DayCount[] }) {
  const t = useTheme();
  const total = days.reduce((sum, d) => sum + d.n, 0);
  const best = days.reduce<DayCount | null>((top, d) => (!top || d.n > top.n ? d : top), null);
  const first = days[0];
  const last = days[days.length - 1];
  const words = total
    ? `${n(total)} ${total === 1 ? 'read' : 'reads'} in the last 14 days${best && best.n ? `, most on ${shortDay(best.date)} (${n(best.n)})` : ''}.`
    : 'No reads in the last 14 days yet.';
  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 2 }}>
        <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.title }}>Reads, last 14 days</Text>
        <Text style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>{words}</Text>
      </View>
      {total ? (
        <View accessible accessibilityRole="image" accessibilityLabel={`Reads by day. ${words}`}>
          <ScrubBars
            values={days.map((d) => d.n)}
            labels={days.map((d) => weekdayLetter(d.date))}
            format={(v) => n(v)}
            a11yUnit="reads"
            height={130}
            barColor={TONE.social.ink}
            dimColor="rgba(255,255,255,0.12)"
            labelColor={INK.meta}
            tipColor={TONE.social.ink}
            tipTextColor="#0B1620"
          />
        </View>
      ) : null}
      {total && first && last ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>{shortDay(first.date)}</Text>
          <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>Today</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * "How it's doing" on Your story: one plain sentence first, then reads,
 * helped, started something and kind words, then reads by day. Numbers from
 * the story itself show at once; the daily reads arrive with the insights.
 */
export function StoryInsights({
  story: s,
  insights,
  loading,
  error,
  onRetry,
}: {
  story: LifeStory;
  insights: LifeStoryInsights | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const t = useTheme();
  const m = s.mine;
  const numbers = [
    { value: insights?.reads ?? m?.reads ?? 0, one: 'Read', many: 'Reads', icon: 'eye', tone: 'social' },
    { value: insights?.helped ?? m?.helpedCount ?? 0, one: 'Found it helpful', many: 'Found it helpful', icon: 'handHeart', tone: 'reward' },
    { value: insights?.inspired ?? m?.inspiredCount ?? 0, one: 'Started something', many: 'Started something', icon: 'play', tone: 'reward' },
    { value: insights?.kindWords ?? m?.kindWords ?? 0, one: 'Kind word', many: 'Kind words', icon: 'chat', tone: 'social' },
  ] satisfies { value: number; one: string; many: string; icon: IconName; tone: Tone }[];
  const summary = insights?.summary?.trim() || insightWords(s);
  // A missing route (older server) just leaves the chart out.
  const missing = error instanceof ApiError && (error.status === 404 || error.status === 403);

  return (
    <View style={{ gap: 22 }}>
      {summary ? <Text style={{ marginHorizontal: 2, fontSize: 16, lineHeight: 24, color: INK.body }}>{summary}</Text> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 18 }}>
        {numbers.map((x) => {
          const label = x.value === 1 ? x.one : x.many;
          return (
            <View key={x.many} accessible accessibilityLabel={`${n(x.value)} ${label}`} style={{ width: '50%', gap: 2, paddingRight: 12 }}>
              <BigNumber value={n(x.value)} size={30} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name={x.icon} size={14} color={TONE[x.tone].ink} />
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13.5, lineHeight: 18, color: INK.muted }}>
                  {label}
                </Text>
              </View>
            </View>
          );
        })}
      </View>

      {insights?.readsByDay?.length ? (
        <ReadsChart days={insights.readsByDay} />
      ) : loading ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading reads by day" style={{ gap: 10 }}>
          <Skeleton width="40%" height={15} radius={6} />
          <Skeleton height={130} radius={16} />
        </View>
      ) : error && !missing ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Icon name="info" size={15} color={INK.muted} />
          <Text style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, color: INK.muted }}>{error instanceof ApiError && error.isNetwork ? 'Reads by day need a connection.' : "Couldn't load reads by day."}</Text>
          <PressableScale accessibilityRole="button" accessibilityLabel="Try loading reads by day again" onPress={onRetry} haptic="selection" style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: TONE.action.ink }}>Try again</Text>
          </PressableScale>
        </View>
      ) : null}

      <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 19, color: INK.meta }}>Only you see these numbers. Readers never see counts.</Text>
    </View>
  );
}
