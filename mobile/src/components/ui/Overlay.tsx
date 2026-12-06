import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { useTheme } from '@/theme';

import { Text } from './Text';

/** Grab handle at the top of bottom sheets. */
function Handle() {
  const t = useTheme();
  return <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: t.colors.borderStrong, marginBottom: t.space[2] }} />;
}

export interface MenuAction {
  label: string;
  icon?: IconName;
  destructive?: boolean;
  onPress: () => void;
}

/** Bottom sheet menu (used for ⋯ actions). */
export function ActionMenu({ visible, onClose, title, actions }: { visible: boolean; onClose: () => void; title?: string; actions: MenuAction[] }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel="Close menu" style={[styles.backdrop, { backgroundColor: t.colors.scrim }]} onPress={onClose} />
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: t.colors.sheet,
            borderTopLeftRadius: t.radius.xl,
            borderTopRightRadius: t.radius.xl,
            paddingBottom: insets.bottom + t.space[3],
            paddingTop: t.space[3],
            borderTopWidth: 1,
            borderColor: t.colors.borderStrong,
          },
        ]}
      >
        <Handle />
        {title ? (
          <Text variant="label" tone="subtle" align="center" style={{ paddingBottom: t.space[2] }}>
            {title}
          </Text>
        ) : null}
        {actions.map((a) => (
          <Pressable
            key={a.label}
            accessibilityRole="button"
            accessibilityLabel={a.label}
            onPress={() => {
              onClose();
              a.onPress();
            }}
            style={({ pressed }) => [
              styles.item,
              { minHeight: 52, paddingHorizontal: t.space[5], backgroundColor: pressed ? t.colors.surfaceRaised : 'transparent' },
            ]}
          >
            {a.icon ? <Icon name={a.icon} size={20} color={a.destructive ? t.colors.danger : t.colors.text} /> : null}
            <Text variant="bodyStrong" tone={a.destructive ? 'danger' : 'default'}>
              {a.label}
            </Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          onPress={onClose}
          style={[styles.item, { minHeight: 52, justifyContent: 'center' }]}
        >
          <Text variant="bodyStrong" tone="subtle">
            Cancel
          </Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/** Centered modal with arbitrary content. */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" style={[styles.backdrop, { backgroundColor: t.colors.scrim }]} onPress={onClose} />
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: t.colors.sheet,
            borderTopLeftRadius: t.radius.xl,
            borderTopRightRadius: t.radius.xl,
            paddingBottom: insets.bottom + t.space[4],
            padding: t.space[4],
            paddingTop: t.space[3],
            gap: t.space[3],
            maxHeight: '85%',
            borderTopWidth: 1,
            borderColor: t.colors.borderStrong,
          },
        ]}
      >
        <Handle />
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text variant="heading" style={{ flex: 1 }} accessibilityRole="header">
            {title}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="close" size={20} />
          </Pressable>
        </View>
        {children}
      </View>
    </Modal>
  );
}

/** Member avatar: photo or initials on a neutral disc. `ring` draws the accent ring used for your own profile and active stories. */
export function Avatar({ name, url, size = 40, ring }: { name: string; url?: string | null; size?: number; ring?: boolean }) {
  const t = useTheme();
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase())
      .join('') || '?';
  const inner = ring ? size - 8 : size;
  const face = url ? (
    <Image
      source={{ uri: url }}
      style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: t.colors.border }}
      accessibilityIgnoresInvertColors
      accessible={false}
      contentFit="cover"
    />
  ) : (
    <View style={{ width: inner, height: inner, borderRadius: inner / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2A2D34' }}>
      <Text
        variant={inner > 56 ? 'title' : 'smallStrong'}
        maxFontSizeMultiplier={1.2}
        style={[{ color: '#EEF3F9', fontFamily: t.font.family.semibold }, inner > 56 ? { fontSize: Math.round(inner * 0.36), lineHeight: Math.round(inner * 0.44) } : null]}
      >
        {initials}
      </Text>
    </View>
  );
  if (!ring) return <View accessible={false}>{face}</View>;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.accent }}>
      <View style={{ padding: 2, borderRadius: size / 2, backgroundColor: t.colors.background }}>{face}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
