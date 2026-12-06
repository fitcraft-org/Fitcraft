import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { ACCENT } from '@/components/frost/Matte';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

const ROWS = ['M', '', 'W', '', 'F', '', 'S'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function weekdayMon0(localDate: string) {
  return (new Date(`${localDate}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/**
 * Days as a grid of weeks (columns, Monday at the top), shaded by moving
 * minutes. Tap or drag across it to read any day.
 */
export function Heatmap({ days }: { days: { localDate: string; minutes: number; active: boolean }[] }) {
  const t = useTheme();
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  if (!days.length) return null;

  // Pad the front so the first column starts on a Monday.
  const lead = weekdayMon0(days[0]!.localDate);
  const cells: ({ localDate: string; minutes: number; active: boolean } | null)[] = [...Array.from({ length: lead }, () => null), ...days];
  const cols = Math.ceil(cells.length / 7);
  const labelW = 16;
  const gap = 4;
  const size = w > 0 ? Math.floor((w - labelW - gap * (cols - 1)) / cols) : 0;

  const shade = (m: number, active: boolean) =>
    m >= 60 ? ACCENT.ink : m >= 30 ? 'rgba(141,187,255,0.75)' : m >= 15 ? 'rgba(141,187,255,0.5)' : m > 0 || active ? 'rgba(141,187,255,0.28)' : t.colors.track;

  const pick = (x: number, y: number) => {
    if (size <= 0) return;
    const c = Math.floor((x - labelW) / (size + gap));
    const r = Math.floor(y / (size + gap));
    if (c < 0 || c >= cols || r < 0 || r > 6) return;
    const idx = c * 7 + r;
    if (!cells[idx]) return;
    if (idx !== sel) void Haptics.selectionAsync();
    setSel(idx);
  };
  const pan = Gesture.Pan()
    .activeOffsetX([-4, 4])
    .failOffsetY([-12, 12])
    .runOnJS(true)
    .onStart((e) => pick(e.x, e.y))
    .onUpdate((e) => pick(e.x, e.y));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => pick(e.x, e.y));

  const chosen = sel != null ? cells[sel] : null;
  const activeCount = days.filter((d) => d.active).length;
  const monthLabels: { col: number; label: string }[] = [];
  for (let c = 0; c < cols; c++) {
    const first = cells[c * 7] ?? cells[c * 7 + 6];
    if (!first) continue;
    const m = Number(first.localDate.slice(5, 7)) - 1;
    if (!monthLabels.length || monthLabels[monthLabels.length - 1]!.label !== MONTHS[m]) monthLabels.push({ col: c, label: MONTHS[m]! });
  }

  return (
    <View style={{ gap: 10 }}>
      <View>
        <Text variant="metric" style={{ fontSize: 24, lineHeight: 28 }}>
          {chosen ? `${chosen.minutes} min` : `${activeCount} active days`}
        </Text>
        <Text variant="caption" tone="subtle">
          {chosen
            ? new Date(`${chosen.localDate}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) + (chosen.active && !chosen.minutes ? ' · club check-in' : '')
            : 'Last 12 weeks · tap or drag across a day'}
        </Text>
      </View>
      <View onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
        {size > 0 ? (
          <>
            <View style={{ height: 16, marginLeft: labelW }}>
              {monthLabels.map((m) => (
                <Text key={`${m.col}${m.label}`} variant="caption" tone="subtle" style={{ position: 'absolute', left: m.col * (size + gap), fontSize: 11, lineHeight: 15 }}>
                  {m.label}
                </Text>
              ))}
            </View>
            <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
              <View accessible accessibilityRole="image" accessibilityLabel={`${activeCount} active days in the last 12 weeks`} style={{ flexDirection: 'row', gap }}>
                <View style={{ width: labelW - gap, gap }}>
                  {ROWS.map((r, i) => (
                    <Text key={i} variant="caption" tone="subtle" style={{ height: size, fontSize: 11, lineHeight: size }}>
                      {r}
                    </Text>
                  ))}
                </View>
                {Array.from({ length: cols }, (_, c) => (
                  <View key={c} style={{ gap }}>
                    {Array.from({ length: 7 }, (_, r) => {
                      const cell = cells[c * 7 + r];
                      const on = sel === c * 7 + r;
                      return (
                        <View
                          key={r}
                          style={{
                            width: size,
                            height: size,
                            borderRadius: Math.max(3, size * 0.28),
                            backgroundColor: cell ? shade(cell.minutes, cell.active) : 'transparent',
                            borderWidth: on ? 2 : 0,
                            borderColor: '#FFFFFF',
                          }}
                        />
                      );
                    })}
                  </View>
                ))}
              </View>
            </GestureDetector>
          </>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-end' }}>
        <Text variant="caption" tone="subtle" style={{ fontSize: 13, lineHeight: 17 }}>
          Less
        </Text>
        {[0, 10, 20, 40, 60].map((m) => (
          <View key={m} style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: shade(m, m > 0) }} />
        ))}
        <Text variant="caption" tone="subtle" style={{ fontSize: 13, lineHeight: 17 }}>
          More
        </Text>
      </View>
    </View>
  );
}
