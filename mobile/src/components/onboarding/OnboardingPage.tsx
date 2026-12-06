import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK, ProgressLine } from '@/components/activity/Parts';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

/** How many steps the whole of onboarding has: three about you, then privacy, then a first suggestion. */
export const ONBOARDING_STEPS = 5;

/**
 * One step of onboarding on the matte canvas: where you are ("Step 2 of 5")
 * with a progress line, one question as the title, and a single main action
 * pinned at the bottom. Back only shows where going back is allowed.
 */
export function OnboardingPage({ step, title, body, children, footer, onBack }: { step: number; title: string; body?: string; children: ReactNode; footer: ReactNode; onBack?: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <Canvas />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ paddingTop: insets.top + 78, paddingHorizontal: 20, paddingBottom: 32, gap: 24 }}
        >
          <View accessible accessibilityRole="progressbar" accessibilityLabel={`Onboarding step ${step} of ${ONBOARDING_STEPS}`} accessibilityValue={{ min: 0, max: ONBOARDING_STEPS, now: step }}>
            <ProgressLine share={step / ONBOARDING_STEPS} height={4} />
          </View>
          <View style={{ gap: 10, paddingHorizontal: 2, marginBottom: 4 }}>
            <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: INK.title }}>
              {title}
            </Text>
            {body ? <Text style={{ fontFamily: t.font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>{body}</Text> : null}
          </View>
          {children}
        </ScrollView>
        <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: insets.bottom + 12 }}>{footer}</View>
      </KeyboardAvoidingView>
      <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0.97), canvasFade('base', 0.82), canvasFade('base', 0)]} locations={[0, 0.55, 1]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 96 }} />
      <View style={{ position: 'absolute', left: 14, right: 14, top: insets.top + 10, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {onBack ? <LiquidButton icon="chevronLeft" accessibilityLabel="Back" onPress={onBack} /> : <View style={{ width: 44 }} />}
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          <LiquidGlass radius={22} style={{ height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 }}>
            <Text numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              Step {step} of {ONBOARDING_STEPS}
            </Text>
          </LiquidGlass>
        </View>
        <View style={{ width: 44 }} />
      </View>
    </View>
  );
}
