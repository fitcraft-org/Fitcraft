import { LinearGradient } from 'expo-linear-gradient';
import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Canvas, canvasBase, canvasFade, type Scene } from '@/components/frost/Canvas';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

const HEADER = 44;

interface FrostPageProps {
  children: ReactNode;
  /** A small liquid glass pill in the middle of the top bar. */
  title?: string;
  titleIcon?: IconName;
  /** Controls on the right of the top bar (liquid glass buttons). */
  right?: ReactNode;
  /** "close" for modals. */
  backIcon?: 'chevronLeft' | 'close';
  /** Where Back goes when there is no history (a deep link). */
  fallback?: Href;
  /** Pinned under the content, above the home indicator. */
  footer?: ReactNode;
  /** Extra room under the content for a tall footer. */
  footerSpace?: number;
  /** Lifts the content and footer above the keyboard (forms). */
  keyboard?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** The matte canvas scene (Graphite `base` unless the page has its own). */
  scene?: Scene;
  /** Pull down to refresh: refetch here and return the promise; the spinner shows until it settles. */
  onRefresh?: () => Promise<unknown> | void;
  /** For end-of-flow screens whose only way on is their own primary action. */
  hideBack?: boolean;
}

/**
 * A Frost screen: the matte canvas, content scrolling under a soft fade, and
 * the controls floating on liquid glass.
 */
export function FrostPage({ children, title, titleIcon, right, backIcon = 'chevronLeft', fallback = '/', footer, footerSpace = 0, keyboard, contentStyle, scene = 'base', onRefresh, hideBack = false }: FrostPageProps) {
  const t = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh?.();
    } finally {
      setRefreshing(false);
    }
  };
  const insets = useSafeAreaInsets();
  const back = () => (router.canGoBack() ? router.back() : router.replace(fallback));

  const body = (
    <>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.colors.primaryText} progressViewOffset={insets.top + 64} /> : undefined}
        contentContainerStyle={[{ paddingTop: insets.top + 72, paddingHorizontal: 20, paddingBottom: insets.bottom + 40 + footerSpace, gap: 20 }, contentStyle]}
      >
        {children}
      </ScrollView>
      {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: insets.bottom + 12 }}>{footer}</View> : null}
    </>
  );

  return (
    <View style={[styles.root, { backgroundColor: canvasBase(scene) }]}>
      <Canvas scene={scene} />
      {keyboard ? (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          {body}
        </KeyboardAvoidingView>
      ) : (
        body
      )}
      <LinearGradient pointerEvents="none" colors={[canvasFade(scene, 0.97), canvasFade(scene, 0.82), canvasFade(scene, 0)]} locations={[0, 0.55, 1]} style={[styles.fade, { height: insets.top + 96 }]} />
      <View style={[styles.header, { top: insets.top + 10 }]}>
        {hideBack ? <View style={{ width: HEADER }} /> : <LiquidButton size={HEADER} icon={backIcon} accessibilityLabel={backIcon === 'close' ? 'Close' : 'Back'} onPress={back} />}
        <View style={styles.middle} pointerEvents="none">
          {title ? (
            <LiquidGlass radius={HEADER / 2} style={styles.pill}>
              {titleIcon ? <Icon name={titleIcon} size={16} color="#EEF3F9" /> : null}
              <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
                {title}
              </Text>
            </LiquidGlass>
          ) : null}
        </View>
        <View style={styles.right}>{right}</View>
      </View>
    </View>
  );
}

/** The page title for screens without a title pill: Instrument Serif, as on Messages. */
export function FrostTitle({ title, body }: { title: string; body?: string }) {
  const t = useTheme();
  return (
    <View style={{ paddingHorizontal: 6, gap: 6, marginBottom: 4 }}>
      <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.6, fontFamily: t.font.family.serif, color: '#F4F8FC' }}>
        {title}
      </Text>
      {body ? <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: '#B8C4D2' }}>{body}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fade: { position: 'absolute', top: 0, left: 0, right: 0 },
  header: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  middle: { flex: 1, alignItems: 'center' },
  pill: { height: HEADER, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18 },
  right: { minWidth: HEADER, flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
