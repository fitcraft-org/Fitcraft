import type { Split } from '@fitcraft/geo';
import type { Sport, Units } from '@fitcraft/shared';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { CardChip, CardWell } from '@/components/frost/CardParts';
import { TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { Skeleton, Text } from '@/components/ui';
import type { Review } from '@/features/record/review';
import { formatElevation, formatPace, formatRelative, formatSpeed, sportLabel, usesSpeed } from '@/lib/format';
import { SPORT_ICON } from '@/lib/sports';
import { useTheme } from '@/theme';

import { Hairline } from './Parts';

/** One line of the review: an icon well, what it is, and the facts in a sentence. */
export function ReviewRow({ icon, tone, title, detail, trophy, children }: { icon: IconName; tone?: Tone; title: string; detail?: string; /** Plays the trophy once (a record). */ trophy?: boolean; children?: ReactNode }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${title}${detail ? `. ${detail}` : ''}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingVertical: 12 }}>
      {trophy ? (
        <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft, borderWidth: 1, borderColor: TONE.reward.wash }}>
          <AnimatedIcon preset="trophy" size={19} color={TONE.reward.ink} />
        </View>
      ) : (
        <CardWell icon={icon} tone={tone} />
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 3, paddingTop: 1 }}>
        <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>{title}</Text>
        {detail ? <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.muted }}>{detail}</Text> : null}
        {children}
      </View>
    </View>
  );
}

/**
 * Pace (or speed) for each split as a bar: the longer the bar, the faster the
 * split. The fastest one is named in words above and marked on its row.
 */
export function SplitsChart({ splits, units, sport }: { splits: Split[]; units: Units; sport: Sport }) {
  const t = useTheme();
  const speedy = usesSpeed(sport);
  const unitM = units === 'imperial' ? 1609.344 : 1000;
  const full = splits.filter((s) => s.distanceM >= unitM * 0.9 && s.paceSecPerKm > 0);
  const ranked = full.length ? full : splits.filter((s) => s.paceSecPerKm > 0);
  if (!ranked.length) return null;
  const fastest = ranked.reduce((a, b) => (b.paceSecPerKm < a.paceSecPerKm ? b : a));
  const slowest = ranked.reduce((a, b) => (b.paceSecPerKm > a.paceSecPerKm ? b : a));
  const speeds = splits.map((s) => (s.paceSecPerKm > 0 ? 1000 / s.paceSecPerKm : 0));
  const top = Math.max(...speeds);
  const low = Math.min(...speeds.filter((v) => v > 0));
  const unit = units === 'imperial' ? 'mi' : 'km';
  const value = (s: Split) => (speedy ? formatSpeed(1000 / s.paceSecPerKm, units) : formatPace(s.paceSecPerKm, units)).split(' ')[0] ?? '—';
  const fastText = speedy ? formatSpeed(1000 / fastest.paceSecPerKm, units) : formatPace(fastest.paceSecPerKm, units);
  const name = (s: Split) => `${unit} ${s.index}`;
  const summary =
    ranked.length > 1
      ? `Your fastest split was ${name(fastest)} at ${fastText} (marked below); the slowest was ${name(slowest)} at ${speedy ? formatSpeed(1000 / slowest.paceSecPerKm, units) : formatPace(slowest.paceSecPerKm, units)}.`
      : `${name(fastest)} at ${fastText}.`;

  return (
    <View style={{ gap: 14 }}>
      <Text style={{ fontSize: 14.5, lineHeight: 21, fontFamily: t.font.family.regular, color: INK.body }}>{summary}</Text>
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 6 }} importantForAccessibility="no-hide-descendants">
          <Text style={{ width: 34, fontSize: 12.5, lineHeight: 16, fontFamily: t.font.family.medium, color: INK.faint }}>{unit === 'km' ? 'Km' : 'Mile'}</Text>
          <Text style={{ width: 52, fontSize: 12.5, lineHeight: 16, fontFamily: t.font.family.medium, color: INK.faint }}>{speedy ? unit === 'km' ? 'km/h' : 'mph' : `/${unit}`}</Text>
          <View style={{ flex: 1 }} />
          <Text style={{ width: 52, textAlign: 'right', fontSize: 12.5, lineHeight: 16, fontFamily: t.font.family.medium, color: INK.faint }}>Elev</Text>
        </View>
        {splits.map((s, i) => {
          const v = speeds[i] ?? 0;
          const share = top > low ? 0.38 + 0.62 * ((v - low) / (top - low)) : 1;
          const isFast = s === fastest && ranked.length > 1;
          const partial = s.distanceM < unitM * 0.9;
          const spoken = `${name(s)}${partial ? `, partial ${(s.distanceM / unitM).toFixed(2)} ${unit}` : ''}: ${speedy ? formatSpeed(1000 / s.paceSecPerKm, units) : formatPace(s.paceSecPerKm, units)}, ${s.elevationDeltaM >= 0 ? 'up' : 'down'} ${formatElevation(Math.abs(s.elevationDeltaM), units)}${isFast ? '. Fastest split' : ''}`;
          return (
            <View key={s.index} accessible accessibilityLabel={spoken} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 34 }}>
              <Text style={{ width: 34, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.metric, color: INK.muted, fontVariant: ['tabular-nums'] }}>{partial ? (s.distanceM / unitM).toFixed(1) : s.index}</Text>
              <Text style={{ width: 52, fontSize: 15, lineHeight: 20, fontFamily: isFast ? t.font.family.semibold : t.font.family.metric, color: isFast ? INK.title : INK.body, fontVariant: ['tabular-nums'] }}>{value(s)}</Text>
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {/* Bars use at most 84% of the row, so the fastest one has room for its mark. */}
                <View style={{ height: 10, borderRadius: 5, width: `${Math.round(share * 84)}%`, backgroundColor: TONE.move.ink, opacity: isFast ? 1 : partial ? 0.25 : 0.42 }} />
                {isFast ? <Icon name="zap" size={15} color={TONE.move.ink} /> : null}
              </View>
              <Text style={{ width: 52, textAlign: 'right', fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.meta, fontVariant: ['tabular-nums'] }}>
                {`${s.elevationDeltaM >= 0 ? '+' : '−'}${formatElevation(Math.abs(s.elevationDeltaM), units)}`}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/**
 * How this session compares: records and month bests, then against your last
 * session of the same sport; or that it's your first one. Loading shows the
 * shape of the rows; an error says so and offers another try.
 */
export function CompareList({ review, sport, units, loading, failed, retry }: { review: Review | null; sport: Sport; units: Units; loading: boolean; failed: boolean; retry: ReactNode }) {
  const t = useTheme();
  const noun = sportLabel(sport).toLowerCase();
  if (loading && !review) {
    return (
      <View style={{ gap: 18, paddingVertical: 6 }} accessibilityLabel="Loading your history">
        {[0, 1].map((k) => (
          <View key={k} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Skeleton width={40} height={40} radius={20} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton width="58%" height={15} />
              <Skeleton width="82%" height={13} />
            </View>
          </View>
        ))}
      </View>
    );
  }
  if (failed && !review) {
    return (
      <View style={{ gap: 6 }}>
        <Text style={{ fontSize: 14.5, lineHeight: 21, fontFamily: t.font.family.regular, color: INK.muted }}>
          Couldn&apos;t load your earlier sessions to compare. Your activity saves either way.
        </Text>
        {retry}
      </View>
    );
  }
  if (!review) return null;
  const rows: ReactNode[] = review.comparisons.map((c, i) => (
    <ReviewRow key={c.key} icon={c.kind === 'month' ? 'trend' : c.kind === 'climb' ? 'mountains' : 'trophy'} tone="reward" trophy={c.kind === 'record' && i === 0} title={c.title} detail={c.detail} />
  ));
  if (review.vsLast) {
    const l = review.vsLast;
    rows.push(
      <ReviewRow key="last" icon={SPORT_ICON[sport]} title={`Against your last ${noun}`} detail={`${l.activity.title} · ${formatRelative(l.activity.startedAt)}`}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
          <CardChip label={l.distance.text} icon={l.distance.trend === 'flat' ? 'minus' : 'arrowUpRight'} turn={l.distance.trend === 'down' ? 90 : undefined} />
          {l.pace ? <CardChip label={l.pace.text} icon={l.pace.trend === 'flat' ? 'minus' : 'arrowUpRight'} turn={l.pace.trend === 'down' ? 90 : undefined} tone={l.pace.trend === 'up' ? 'reward' : undefined} /> : null}
        </View>
      </ReviewRow>,
    );
  } else if (review.first) {
    rows.push(<ReviewRow key="first" icon="sparkle" tone="reward" title={`Your first ${noun} recorded with FitCraft`} detail={`Next time, this shows how you compare with today: distance, ${usesSpeed(sport) ? 'speed' : 'pace'} and records.`} />);
  }
  if (!rows.length) return null;
  return (
    <View>
      {rows.map((r, i) => (
        <View key={i}>
          {i ? <Hairline inset={54} /> : null}
          {r}
        </View>
      ))}
    </View>
  );
}
