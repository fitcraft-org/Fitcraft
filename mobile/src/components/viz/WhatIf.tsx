import { useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { ACCENT } from '@/components/frost/Matte';
import { Slider, Text } from '@/components/ui';
import { useTheme } from '@/theme';

/**
 * "What if": projects the next 30 days from the last four weeks, then lets the
 * member add minutes per active day and extra active days a week to see the
 * difference. A plan, not a promise: it simply repeats the chosen routine.
 */
export function WhatIf({ days, minutesGoal }: { days: { minutes: number; active: boolean }[]; minutesGoal: number }) {
  const t = useTheme();
  const [extraMin, setExtraMin] = useState(10);
  const [extraDays, setExtraDays] = useState(1);
  const [w, setW] = useState(0);

  const recent = days.slice(-28);
  const activeDays = recent.filter((d) => d.minutes > 0).length;
  const perWeek = (activeDays / Math.max(1, recent.length)) * 7;
  const avgOnActive = activeDays ? recent.reduce((s, d) => s + d.minutes, 0) / activeDays : 0;

  const plan = useMemo(() => {
    const now = { perWeek, minutes: avgOnActive };
    const next = { perWeek: Math.min(7, perWeek + extraDays), minutes: (avgOnActive || minutesGoal) + extraMin };
    const month = (p: typeof now) => ({ activeDays: Math.round((p.perWeek * 30) / 7), minutes: Math.round(((p.perWeek * 30) / 7) * p.minutes) });
    const cum = (p: typeof now) => Array.from({ length: 31 }, (_, d) => ((p.perWeek * d) / 7) * p.minutes);
    return { now: month(now), next: month(next), lineNow: cum(now), lineNext: cum(next) };
  }, [perWeek, avgOnActive, extraDays, extraMin, minutesGoal]);

  const H = 120;
  const max = Math.max(1, plan.lineNext[30]!, plan.lineNow[30]!);
  const path = (line: number[]) => line.map((v, i) => `${i === 0 ? 'M' : 'L'}${((i / 30) * w).toFixed(1)},${(H - 6 - (v / max) * (H - 16)).toFixed(1)}`).join(' ');
  const gain = plan.next.minutes - plan.now.minutes;
  const hours = (m: number) => (m >= 120 ? `${Math.round(m / 60)} h` : `${m} min`);

  return (
    <View style={{ gap: 16 }}>
      <View>
        <Text variant="heading">What if…</Text>
        <Text variant="caption" tone="subtle">
          Your last four weeks: about {perWeek.toFixed(1)} active days a week, {Math.round(avgOnActive)} min each
        </Text>
      </View>
      <Slider label="Extra minutes on each active day" value={extraMin} min={0} max={60} step={5} onChange={setExtraMin} format={(v) => `+${v} min`} />
      <Slider label="Extra active days a week" value={extraDays} min={0} max={Math.max(0, Math.ceil(7 - perWeek))} step={1} onChange={setExtraDays} format={(v) => `+${v}`} />

      <View accessible accessibilityLabel={`In 30 days: ${plan.next.minutes} minutes over ${plan.next.activeDays} active days, compared with ${plan.now.minutes} minutes at your current pace`} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)} style={{ height: H }}>
        {w > 0 ? (
          <Svg width={w} height={H}>
            <Line x1={0} y1={H - 6} x2={w} y2={H - 6} stroke={t.colors.track} strokeWidth={1} />
            <Path d={path(plan.lineNow)} stroke={t.colors.textSubtle} strokeWidth={2} strokeDasharray="5 5" fill="none" />
            <Path d={path(plan.lineNext)} stroke={ACCENT.ink} strokeWidth={3} fill="none" strokeLinecap="round" />
            <Circle cx={w - 4} cy={H - 6 - (plan.lineNext[30]! / max) * (H - 16)} r={5} fill="#FFFFFF" stroke={ACCENT.ink} strokeWidth={3} />
          </Svg>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="caption" tone="subtle">
            Next 30 days, as now
          </Text>
          <Text variant="metric" style={{ fontSize: 22, lineHeight: 26, color: t.colors.textMuted }}>
            {hours(plan.now.minutes)}
          </Text>
          <Text variant="caption" tone="subtle">
            {plan.now.activeDays} active days
          </Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="caption" tone="muted">
            With your change
          </Text>
          <Text variant="metric" style={{ fontSize: 22, lineHeight: 26 }}>
            {hours(plan.next.minutes)}
          </Text>
          <Text variant="caption" tone="subtle">
            {plan.next.activeDays} active days · {gain > 0 ? `+${hours(gain)}` : 'same'}
          </Text>
        </View>
      </View>
      <Text variant="caption" tone="subtle">
        A projection that simply repeats the routine you choose. It isn&apos;t a prediction of results.
      </Text>
    </View>
  );
}
