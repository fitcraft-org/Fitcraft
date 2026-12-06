import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { IconButton, Text } from './ui';

/**
 * Header for tab root screens: a short grey eyebrow (a few words) above a
 * large condensed title. Transparent so a screen backdrop shows through.
 */
export function TabHeader({
  title,
  overline,
  right,
  below,
  onBack,
}: {
  title: string;
  overline?: string;
  right?: ReactNode;
  below?: ReactNode;
  /** Shows a back button (for full-screen pages that reuse this header). */
  onBack?: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + t.space[2], paddingHorizontal: t.space[5], paddingBottom: t.space[2], gap: t.space[3] }}>
      {onBack ? <IconButton icon="chevronLeft" glass accessibilityLabel="Back" onPress={onBack} style={{ marginLeft: -4 }} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', minHeight: 52 }}>
        <View style={{ flex: 1, gap: 2 }}>
          {overline ? (
            <Text variant="overline" style={{ color: '#A3AEBD' }}>
              {overline}
            </Text>
          ) : null}
          <Text variant="title" accessibilityRole="header" style={{ fontSize: 32, lineHeight: 36 }}>
            {title}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1] }}>{right}</View>
      </View>
      {below}
    </View>
  );
}
