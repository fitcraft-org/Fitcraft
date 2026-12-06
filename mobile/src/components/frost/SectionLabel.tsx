import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

/** A section heading: a clear sentence-case title with room around it, and an optional count or action. */
export function SectionLabel({ title, right, style }: { title: string; right?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 26 }, style]}>
      <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, fontFamily: t.font.family.semibold, fontSize: 19, lineHeight: 25, letterSpacing: -0.2, color: '#EEF3F9' }}>
        {title}
      </Text>
      {typeof right === 'string' ? (
        <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: '#8B97A8', fontVariant: ['tabular-nums'] }}>{right}</Text>
      ) : (
        right
      )}
    </View>
  );
}
