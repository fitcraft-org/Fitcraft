import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT } from '@/components/frost/Matte';
import { Button, Enter, InlineMessage, Text } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/theme';

/** Six boxes over one hidden input, so paste and SMS autofill still work. */
function CodeBoxes({ value, onChange, error, shake }: { value: string; onChange: (v: string) => void; error: boolean; shake: number }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const x = useSharedValue(0);
  const blink = useSharedValue(1);
  useEffect(() => {
    if (shake && !reduce) x.value = withSequence(withTiming(-10, { duration: 50 }), withTiming(10, { duration: 50 }), withTiming(-6, { duration: 50 }), withTiming(6, { duration: 50 }), withTiming(0, { duration: 50 }));
  }, [shake, reduce, x]);
  useEffect(() => {
    if (!reduce) blink.value = withRepeat(withSequence(withTiming(0.2, { duration: 500 }), withTiming(1, { duration: 500 })), -1);
  }, [reduce, blink]);
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const caret = useAnimatedStyle(() => ({ opacity: blink.value }));
  return (
    <Pressable accessibilityRole="none" onPress={() => input.current?.focus()}>
      <Animated.View style={[{ flexDirection: 'row', gap: 8 }, rowStyle]}>
        {Array.from({ length: 6 }, (_, i) => {
          const ch = value[i];
          const active = i === value.length;
          return (
            <View
              key={i}
              style={[
                styles.box,
                {
                  backgroundColor: ch ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.04)',
                  borderColor: error ? t.colors.danger : active ? ACCENT.ink : ch ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)',
                },
              ]}
            >
              {ch ? (
                <Text style={{ fontFamily: t.font.family.metric, fontSize: 28, lineHeight: 34, color: '#EEF3F9', fontVariant: ['tabular-nums'] }}>{ch}</Text>
              ) : active ? (
                <Animated.View style={[{ width: 2, height: 26, borderRadius: 1, backgroundColor: ACCENT.ink }, caret]} />
              ) : null}
            </View>
          );
        })}
      </Animated.View>
      <TextInput
        ref={input}
        value={value}
        onChangeText={onChange}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={6}
        autoFocus
        accessibilityLabel="6-digit code"
        caretHidden
        style={{ position: 'absolute', top: 0, left: 0, opacity: 0.011, width: '100%', height: '100%' }}
      />
    </Pressable>
  );
}

const RESEND_SECONDS = 60;

export default function CodeScreen() {
  const t = useTheme();
  const { email = '' } = useLocalSearchParams<{ email?: string }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_SECONDS);
  const [shake, setShake] = useState(0);
  const inFlight = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const verify = async (value = code) => {
    // Auto-submit and the button can fire together; only one verification at a time.
    if (inFlight.current) return;
    if (!/^\d{6}$/.test(value)) {
      setError('Enter the 6-digit code from the email.');
      return;
    }
    inFlight.current = true;
    setError(null);
    setLoading(true);
    const { error: err } = await supabase.auth.verifyOtp({ email, token: value, type: 'email' });
    setLoading(false);
    inFlight.current = false;
    // On success the auth listener updates the session and the router gate moves on.
    // Supabase reports wrong and expired codes with the same error, so don't guess which.
    if (err) {
      setShake((n) => n + 1);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(
        err.status === 429
          ? 'Too many attempts. Wait a minute and try again.'
          : 'That code didn’t work. Use the code from the newest email — requesting a new code cancels earlier ones.',
      );
    }
  };

  const resend = async () => {
    setError(null);
    const { error: err } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (err) setError(err.message);
    else {
      setInfo('A new code is on its way.');
      setCooldown(RESEND_SECONDS);
    }
  };

  return (
    <FrostPage
      title="Step 2 of 2"
      fallback="/welcome"
      keyboard
      contentStyle={{ gap: 24 }}
      footer={<Button label={loading ? 'Checking…' : 'Verify and continue'} size="lg" loading={loading} onPress={() => void verify()} />}
    >
      {/* The words rise in; the code boxes stay still, as they take the keyboard's focus at once. */}
      <Enter style={{ gap: 10, paddingHorizontal: 2 }}>
        <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.7, color: '#EEF3F9' }}>
          Enter your code
        </Text>
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 16, lineHeight: 24, color: '#C8D3E0' }}>
          We sent a 6-digit code to <Text style={{ fontFamily: t.font.family.semibold, fontSize: 16, lineHeight: 24, color: '#EEF3F9' }}>{email}</Text>. It may take a minute to arrive.
        </Text>
      </Enter>
      <CodeBoxes
        value={code}
        error={!!error}
        shake={shake}
        onChange={(v) => {
          const digits = v.replace(/\D/g, '').slice(0, 6);
          setCode(digits);
          if (error) setError(null);
          if (digits.length === 6) void verify(digits);
        }}
      />
      {error ? <InlineMessage text={error} /> : null}
      {info && !error ? <InlineMessage tone="info" text={info} /> : null}
      <Button
        label={cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
        variant="ghost"
        disabled={cooldown > 0}
        onPress={() => void resend()}
      />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, height: 64, borderRadius: 18, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
