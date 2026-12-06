import type { ConsentPurpose } from '@fitcraft/shared';

import { View } from 'react-native';

import { Section } from '@/components/activity/Parts';
import { CONSENT_TEXT, PrivateVsShared } from '@/components/ConsentCopy';
import { FrostPage } from '@/components/frost/FrostPage';
import { Button, Enter, InlineMessage, Text, ToggleRow } from '@/components/ui';
import { Hairline, useVaultType } from '@/components/vault/VaultUi';
import { CONSENT_VERSION, useMeData, useSetConsent } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';

const PURPOSES: ('ai_context' | 'social_share')[] = ['ai_context', 'social_share'];

export default function Consents() {
  const type = useVaultType();
  const me = useMeData();
  const setConsent = useSetConsent();

  const row = (purpose: ConsentPurpose & keyof typeof CONSENT_TEXT, i: number) => {
    const current = me.consents[purpose];
    const granted = !!current?.granted;
    const outdated = granted && current?.version !== CONSENT_VERSION;
    const on = granted && !outdated;
    return (
      <View key={purpose}>
        {i ? <Hairline /> : null}
        <View style={{ gap: 8, paddingVertical: 18 }}>
          <ToggleRow label={CONSENT_TEXT[purpose].title} value={on} disabled={setConsent.isPending} onChange={(v) => setConsent.mutate({ purpose, granted: v })} />
          <Text style={type.body}>{CONSENT_TEXT[purpose].body}</Text>
          <Text style={type.meta}>
            {current
              ? `${current.granted ? 'Allowed' : 'Not allowed'} on ${new Date(current.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · wording version ${current.version}`
              : 'Not set, so treated as not allowed.'}
          </Text>
          {outdated ? (
            <View style={{ gap: 10, marginTop: 6 }}>
              <InlineMessage tone="warning" text="The wording has been updated since you allowed this, so it's off until you review it." />
              <Button label={setConsent.isPending ? 'Saving…' : "I've read the new wording, allow"} loading={setConsent.isPending} onPress={() => setConsent.mutate({ purpose, granted: true })} />
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <FrostPage title="Privacy and consents" fallback="/settings" contentStyle={{ gap: 34 }}>
      <Enter>
        <PrivateVsShared />
      </Enter>
      <Enter index={1}>
        <Section title="Your choices" style={{ gap: 4 }}>
          <View>{PURPOSES.map(row)}</View>
          {setConsent.isError ? <InlineMessage text={errorMessage(setConsent.error)} /> : null}
          <Text style={type.meta}>Changing a consent takes effect immediately. Turning off AI access stops the companion reading your records from now on.</Text>
        </Section>
      </Enter>
    </FrostPage>
  );
}
