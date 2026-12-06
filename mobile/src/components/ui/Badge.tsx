import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { useTheme } from '@/theme';

import { Text } from './Text';

export type BadgeTone = 'neutral' | 'primary' | 'accent' | 'calm' | 'estimate' | 'success' | 'warning' | 'danger' | 'info';

/**
 * A small text label on a neutral pill, e.g. "Estimate", "Sample",
 * "Self-reported". Meaning is carried by the text and the optional icon,
 * never by colour: every tone draws the same neutral pill (`tone` stays so
 * callers compile). Only `danger` keeps red text, for errors, and `warning` signal orange, for warnings that need action.
 */
export function Badge({
  label,
  tone = 'neutral',
  icon,
  style,
}: {
  label: string;
  tone?: BadgeTone;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const fg = tone === 'danger' ? t.colors.danger : tone === 'warning' ? t.colors.warning : '#C8D3E0';
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          alignSelf: 'flex-start',
          backgroundColor: t.colors.surfaceRaised,
          borderRadius: t.radius.pill,
          paddingHorizontal: t.space[2] + 2,
          paddingVertical: 3,
        },
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={12} color={fg} strokeWidth={2.4} /> : null}
      <Text variant="caption" style={{ color: fg, fontFamily: t.font.family.medium, letterSpacing: 0 }} maxFontSizeMultiplier={1.4}>
        {label}
      </Text>
    </View>
  );
}

/** Shown on any record the API marks `isDemo`. */
export function SampleTag() {
  return <Badge label="Sample" tone="info" />;
}

/** Marks a number as an estimate, with the method when known. */
export function EstimateBadge({ method }: { method?: string | null }) {
  return <Badge label={method ? `Estimate · ${method}` : 'Estimate'} tone="estimate" icon="info" />;
}
