import { useState } from 'react';
import { View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { Icon, type IconName } from '@/components/Icon';
import { Button, Enter, InlineMessage, Text, TextField } from '@/components/ui';
import { Hairline, Well, useVaultType } from '@/components/vault/VaultUi';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMeData, useRequestDeletion } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

const PHRASE = 'DELETE';

const WHAT_HAPPENS: { icon: IconName; text: string }[] = [
  { icon: 'eyeOff', text: 'Your profile, posts and comments are hidden immediately.' },
  { icon: 'trash', text: 'Activities, food logs, club progress and AI conversations are permanently erased after a short grace period.' },
  { icon: 'alert', text: 'This cannot be undone after the grace period.' },
];

export default function DeleteAccount() {
  const t = useTheme();
  const type = useVaultType();
  const me = useMeData();
  const deletion = useRequestDeletion();
  const { signOut } = useAuth();
  const [typed, setTyped] = useState('');
  const title = { fontFamily: t.font.family.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: INK.title } as const;

  if (deletion.isSuccess) {
    return (
      <FrostPage title="Account deleted" fallback="/settings" footer={<Button label="Sign out" size="lg" onPress={() => void signOut()} />} contentStyle={{ gap: 20, paddingTop: 120 }}>
        <Enter>
          <View style={{ gap: 14 }}>
            <Well icon="check" size={60} />
            <Text accessibilityRole="header" style={title}>
              Your account is being deleted
            </Text>
            <Text style={[type.body, { fontSize: 16, lineHeight: 24 }]}>
              Your profile is hidden now. Remaining data will be permanently erased on {new Date(deletion.data.scheduledFor).toLocaleDateString()}.
            </Text>
          </View>
        </Enter>
      </FrostPage>
    );
  }

  return (
    <FrostPage
      title="Delete account"
      fallback="/settings"
      keyboard
      contentStyle={{ gap: 32 }}
      footer={
        <Button
          label={deletion.isPending ? 'Deleting…' : 'Permanently delete my account'}
          variant="danger"
          size="lg"
          disabled={typed.trim() !== PHRASE}
          loading={deletion.isPending}
          onPress={() => deletion.mutate()}
        />
      }
    >
      <Enter>
        <Text accessibilityRole="header" style={[title, { paddingHorizontal: 2 }]}>
          Delete @{me.handle}?
        </Text>
      </Enter>
      <Enter index={1}>
        <Section title="What happens" style={{ gap: 6 }}>
          <View>
            {WHAT_HAPPENS.map((p, i) => (
              <View key={p.text}>
                {i ? <Hairline inset={54} /> : null}
                <View style={{ flexDirection: 'row', gap: 14, paddingVertical: 16, alignItems: 'center' }}>
                  <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' }}>
                    <Icon name={p.icon} size={18} color={t.colors.danger} strokeWidth={2} />
                  </View>
                  <Text style={[type.body, { flex: 1 }]}>{p.text}</Text>
                </View>
              </View>
            ))}
          </View>
        </Section>
      </Enter>
      <Enter index={2}>
        <TextField label={`Type ${PHRASE} to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} placeholder={PHRASE} helper="The delete button unlocks once this matches." />
      </Enter>
      {deletion.isError ? <InlineMessage text={errorMessage(deletion.error)} /> : null}
    </FrostPage>
  );
}
