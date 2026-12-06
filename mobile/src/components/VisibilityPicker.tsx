import type { Visibility } from '@fitcraft/shared';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { Icon, type IconName } from './Icon';
import { PressableScale, Text } from './ui';

export const VISIBILITY_OPTIONS: { value: Visibility; label: string; body: string; icon: IconName }[] = [
  { value: 'everyone', label: 'Everyone', body: 'Anyone on FitCraft can see this.', icon: 'globe' },
  { value: 'followers', label: 'Followers', body: 'Only people you have accepted as followers.', icon: 'users' },
  { value: 'only_me', label: 'Only me', body: 'Private. Nobody else can see it.', icon: 'lock' },
];

export function visibilityLabel(v: Visibility): string {
  return VISIBILITY_OPTIONS.find((o) => o.value === v)?.label ?? v;
}

/** Who can see a post or activity: three radio rows on one graphite surface. The choice is a white check, not colour alone. */
export function VisibilityPicker({ value, onChange, label = 'Who can see this?' }: { value: Visibility; onChange: (v: Visibility) => void; label?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space[2] }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
      <View style={[styles.group, { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }]}>
        {VISIBILITY_OPTIONS.map((o, i) => {
          const selected = o.value === value;
          return (
            <PressableScale
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${o.label}. ${o.body}`}
              onPress={() => onChange(o.value)}
              haptic="selection"
              scaleTo={0.985}
              style={[styles.row, { borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth, borderTopColor: t.colors.border }]}
            >
              <View style={[styles.icon, { backgroundColor: selected ? t.colors.inverse : t.colors.surfaceRaised, borderColor: t.colors.hairline }]}>
                <Icon name={o.icon} size={17} color={selected ? t.colors.onInverse : t.colors.textMuted} strokeWidth={2} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text variant="bodyStrong" style={{ color: selected ? t.colors.text : t.colors.textMuted }}>
                  {o.label}
                </Text>
                <Text variant="caption" tone="subtle">
                  {o.body}
                </Text>
              </View>
              <View style={[styles.radio, selected ? { backgroundColor: t.colors.inverse, borderColor: t.colors.inverse } : { borderColor: t.colors.borderStrong }]}>
                {selected ? <Icon name="check" size={13} color={t.colors.onInverse} strokeWidth={3} /> : null}
              </View>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
