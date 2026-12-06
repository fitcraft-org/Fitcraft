import { Stack } from 'expo-router';

import { useTheme } from '@/theme';

export default function OnboardingLayout() {
  const t = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        headerTintColor: t.colors.text,
        headerTitleStyle: { fontFamily: t.font.family.semibold },
        headerStyle: { backgroundColor: t.colors.background },
        contentStyle: { backgroundColor: t.colors.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'About you', headerShown: false }} />
      <Stack.Screen name="consent" options={{ title: 'Your privacy', headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="starter" options={{ title: 'Get started', headerShown: false }} />
    </Stack>
  );
}
