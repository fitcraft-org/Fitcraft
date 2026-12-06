import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { CONSENT_TEXT, PrivateVsShared } from '@/components/ConsentCopy';
import { OnboardingPage } from '@/components/onboarding/OnboardingPage';
import { Button, Enter, InlineMessage, Text, ToggleRow } from '@/components/ui';
import { useSetConsent } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

export default function ConsentStep() {
  const t = useTheme();
  const router = useRouter();
  const setConsent = useSetConsent();
  const [ai, setAi] = useState(false);
  const [social, setSocial] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const body = { fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body } as const;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      // Record both decisions, including "no", with the version of the text shown.
      await setConsent.mutateAsync({ purpose: 'ai_context', granted: ai });
      await setConsent.mutateAsync({ purpose: 'social_share', granted: social });
      router.push('/onboarding/starter');
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <OnboardingPage
      step={4}
      title="You're in control"
      body="Both options start switched off. You can change them later in Settings → Privacy and consents."
      footer={<Button label={saving ? 'Saving…' : 'Continue'} size="lg" loading={saving} onPress={() => void save()} />}
    >
      <Enter>
        <PrivateVsShared />
      </Enter>
      <Enter index={1}>
        <Section title="Your choices" style={{ gap: 4, marginTop: 10 }}>
          <View style={{ gap: 8, paddingVertical: 14 }}>
            <ToggleRow label={CONSENT_TEXT.ai_context.title} value={ai} onChange={setAi} disabled={saving} />
            <Text style={body}>{CONSENT_TEXT.ai_context.body}</Text>
          </View>
          <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)' }} />
          <View style={{ gap: 8, paddingVertical: 14 }}>
            <ToggleRow label={CONSENT_TEXT.social_share.title} value={social} onChange={setSocial} disabled={saving} />
            <Text style={body}>{CONSENT_TEXT.social_share.body}</Text>
          </View>
        </Section>
      </Enter>
      {error ? <InlineMessage text={`Couldn't save your choices: ${errorMessage(error)}`} /> : null}
    </OnboardingPage>
  );
}
