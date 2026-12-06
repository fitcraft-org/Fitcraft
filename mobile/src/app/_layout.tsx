// Background tasks must be defined before any navigation renders.
import '@/features/record/locationTask';

import { Geist_300Light } from '@expo-google-fonts/geist/300Light';
import { Geist_400Regular } from '@expo-google-fonts/geist/400Regular';
import { Geist_500Medium } from '@expo-google-fonts/geist/500Medium';
import { Geist_600SemiBold } from '@expo-google-fonts/geist/600SemiBold';
import { Geist_700Bold } from '@expo-google-fonts/geist/700Bold';
import { InstrumentSerif_400Regular } from '@expo-google-fonts/instrument-serif/400Regular';
import { Sora_300Light } from '@expo-google-fonts/sora/300Light';
import { Sora_400Regular } from '@expo-google-fonts/sora/400Regular';
import { Sora_500Medium } from '@expo-google-fonts/sora/500Medium';
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type Theme as NavTheme } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef } from 'react';
import { LogBox, Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Button, ErrorState, Text } from '@/components/ui';
import { invalidateActivitySummaries } from '@/features/activities/queries';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { useMe } from '@/features/me/queries';
import { useOnboardingFlow } from '@/features/onboarding/flowStore';
import { env } from '@/lib/env';
import { outbox } from '@/lib/outbox';
import { qk, queryClient } from '@/lib/queryClient';
import { AppThemeProvider, useTheme } from '@/theme';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

// The browser preview is only for reviewing screens; phones keep the dev warnings overlay.
if (Platform.OS === 'web') LogBox.ignoreAllLogs();

function useNavigationTheme(): NavTheme {
  const t = useTheme();
  return useMemo(() => {
    const base = t.scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark: t.scheme === 'dark',
      colors: {
        ...base.colors,
        primary: t.colors.primaryText,
        background: t.colors.background,
        card: t.colors.surface,
        text: t.colors.text,
        border: t.colors.border,
        notification: t.colors.accent,
      },
    };
  }, [t]);
}

function ConfigError() {
  const t = useTheme();
  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => undefined);
  }, []);
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: t.space[6], gap: t.space[3], backgroundColor: t.colors.background }}>
      <Text variant="title">App not configured</Text>
      <Text tone="muted">
        This build is missing required settings: {env.missing.join(', ')}. See mobile/.env.example.
      </Text>
    </View>
  );
}

/** Starts the upload outbox once a member is signed in. */
function OutboxRunner() {
  const qc = useQueryClient();
  const started = useRef(false);
  useEffect(() => {
    outbox.setUploadedHandler((activity) => {
      qc.setQueryData(qk.activity(activity.id), activity);
      invalidateActivitySummaries(qc);
    });
    if (!started.current) {
      started.current = true;
      outbox.init();
    }
    return () => outbox.setUploadedHandler(null);
  }, [qc]);
  return null;
}

function RootNavigator() {
  const t = useTheme();
  const { session, signOut } = useAuth();
  const me = useMe();

  const signedIn = !!session;
  const decided = session === null || (signedIn && (me.isSuccess || me.isError));
  const onboardingInProgress = useOnboardingFlow((s) => s.inProgress);
  const onboarded = !!me.data?.onboarded && !onboardingInProgress;

  useEffect(() => {
    if (decided) void SplashScreen.hideAsync().catch(() => undefined);
  }, [decided]);

  if (!decided) return null;

  if (signedIn && me.isError && !me.data) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: t.space[4], backgroundColor: t.colors.background }}>
        <ErrorState error={me.error} onRetry={() => void me.refetch()} title="Couldn't load your account" />
        <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
      </View>
    );
  }

  return (
    <>
      {signedIn ? <OutboxRunner /> : null}
      <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: t.colors.background } }}>
        <Stack.Protected guard={!signedIn} redirectTo="/">
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !onboarded} redirectTo={signedIn ? '/' : '/welcome'}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && onboarded} redirectTo={signedIn ? '/onboarding' : '/welcome'}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <AppThemeProvider>
      <Shell />
    </AppThemeProvider>
  );
}

function Shell() {
  // Frost type: Geist for reading, titles, labels and data (no monospace face), Sora for numbers, Instrument Serif for News.
  // Indian scripts fall back to the system's Noto/Kohinoor fonts until localisation bundles matching Noto Sans faces.
  const [fontsLoaded, fontError] = useFonts({
    Geist_300Light,
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
    Sora_300Light,
    Sora_400Regular,
    Sora_500Medium,
    InstrumentSerif_400Regular,
  });
  const navTheme = useNavigationTheme();
  const t = useTheme();

  if (!fontsLoaded && !fontError) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.colors.background }}>
      <SafeAreaProvider>
        <ThemeProvider value={navTheme}>
          <StatusBar style={t.scheme === 'dark' ? 'light' : 'dark'} />
          {env.missing.length ? (
            <ConfigError />
          ) : (
            <QueryClientProvider client={queryClient}>
              <AuthProvider>
                <RootNavigator />
              </AuthProvider>
            </QueryClientProvider>
          )}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
