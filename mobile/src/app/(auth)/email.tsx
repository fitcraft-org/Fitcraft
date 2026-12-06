import { useRouter } from 'expo-router';
import { useState } from 'react';
import { z } from 'zod';

import { font } from '@fitcraft/ui-tokens';

import { FrostPage } from '@/components/frost/FrostPage';
import { Button, Enter, InlineMessage, Text, TextField } from '@/components/ui';
import { supabase } from '@/lib/supabase';

const emailSchema = z.email('Enter a valid email address');

export default function EmailScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const parsed = emailSchema.safeParse(email.trim().toLowerCase());
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Enter a valid email address');
      return;
    }
    setFieldError(null);
    setError(null);
    setLoading(true);
    const { error: err } = await supabase.auth.signInWithOtp({ email: parsed.data, options: { shouldCreateUser: true } });
    setLoading(false);
    if (err) {
      setError(err.status === 429 ? 'Too many attempts. Please wait a minute and try again.' : err.message);
      return;
    }
    router.push({ pathname: '/code', params: { email: parsed.data } });
  };

  return (
    <FrostPage title="Step 1 of 2" fallback="/welcome" keyboard contentStyle={{ gap: 24 }} footer={<Button label={loading ? 'Sending…' : 'Send code'} size="lg" loading={loading} onPress={() => void submit()} />}>
      {/* The words rise in; the field below stays still, as it takes the keyboard's focus at once. */}
      <Enter style={{ gap: 10, paddingHorizontal: 2 }}>
        <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.7, color: '#EEF3F9' }}>
          What&apos;s your email?
        </Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 16, lineHeight: 24, color: '#C8D3E0' }}>We&apos;ll send you a 6-digit code to sign in. No password needed.</Text>
      </Enter>
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        error={fieldError}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={() => void submit()}
        autoFocus
      />
      {error ? <InlineMessage text={error} /> : null}
    </FrostPage>
  );
}
