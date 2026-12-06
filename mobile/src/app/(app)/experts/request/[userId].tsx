import { expertRequestSchema, type ExpertRequestInput } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton, NeuSegment, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, InlineMessage, Text, TextField } from '@/components/ui';
import { useVaultType } from '@/components/vault/VaultUi';
import { useExpert, useSendExpertRequest } from '@/features/community/queries';
import { errorMessage } from '@/lib/api';
import { humanize } from '@/lib/format';
import { serverFieldErrors, zodFieldErrors } from '@/lib/forms';
import { useTheme } from '@/theme';

const CONTACT: { key: ExpertRequestInput['contactPref']; label: string }[] = [
  { key: 'in_app', label: 'In the app' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
];

export default function ExpertRequestScreen() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const expert = useExpert(userId);
  const send = useSendExpertRequest(userId);
  const [question, setQuestion] = useState('');
  const [contactPref, setContactPref] = useState<ExpertRequestInput['contactPref']>('in_app');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const name = expert.data?.user.displayName;

  const submit = () => {
    const parsed = expertRequestSchema.safeParse({ question, contactPref });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    send.mutate(parsed.data, { onError: (e) => setErrors(serverFieldErrors(e)) });
  };

  if (send.isSuccess) {
    return (
      <FrostPage scene="clubs" title="Request sent" fallback="/experts" footer={<NeuButton label="See my requests" icon="send" wellIcon height={56} onPress={() => router.replace('/experts/requests')} />} contentStyle={{ gap: 20, paddingTop: 120, alignItems: 'center' }}>
        <Animated.View entering={ZoomIn.springify().damping(14)} style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft }}>
          <Icon name="check" size={32} color={TONE.reward.ink} strokeWidth={3} />
        </Animated.View>
        <Enter index={1}>
          <View style={{ gap: 8, alignItems: 'center' }}>
            <Text accessibilityRole="header" style={[type.pageTitle, { textAlign: 'center' }]}>
              Request sent
            </Text>
            <Text style={[type.body, { textAlign: 'center', maxWidth: 320 }]}>
              This is a request, not a booking. {name ?? 'The expert'} or the FitCraft team will reply with next steps. You can follow its status in My requests.
            </Text>
          </View>
        </Enter>
      </FrostPage>
    );
  }

  return (
    <FrostPage
      scene="clubs"
      title="Ask an expert"
      fallback="/experts"
      keyboard
      footer={<NeuButton label={send.isPending ? 'Sending…' : 'Send request'} icon="send" wellIcon height={56} disabled={send.isPending} onPress={submit} />}
      contentStyle={{ gap: 24 }}
    >
      <Enter>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {expert.data ? <Avatar name={expert.data.user.displayName} url={expert.data.user.avatarUrl} size={56} ring={expert.data.isVerified} /> : null}
          <View style={{ flex: 1, gap: 2 }}>
            <Text accessibilityRole="header" style={type.pageTitle}>
              {name ? `Ask ${name}` : 'Ask an expert'}
            </Text>
            {expert.data ? <Text style={type.meta}>{humanize(expert.data.discipline)}</Text> : null}
          </View>
        </View>
      </Enter>
      <Enter index={1}>
        <InlineMessage tone="info" text="This is a request, not a booking. Nothing is scheduled or paid until the expert confirms with you." />
      </Enter>
      <Enter index={2}>
        <TextField
          label="Your question"
          value={question}
          onChangeText={setQuestion}
          multiline
          maxLength={2000}
          error={errors.question}
          placeholder="What would you like help with? Share your goal and anything they should know."
          helper={`At least 10 characters. Don't include urgent medical issues: contact a doctor for those. ${question.length}/2000`}
        />
      </Enter>
      <Enter index={3}>
        <View style={{ gap: 10 }}>
          <Text style={type.label}>How should they contact you?</Text>
          <NeuSegment accessibilityLabel="How should they contact you?" options={CONTACT} value={contactPref} onChange={setContactPref} />
          {errors.contactPref ? (
            <Text accessibilityLiveRegion="polite" style={[type.meta, { color: t.colors.danger }]}>
              {errors.contactPref}
            </Text>
          ) : null}
        </View>
      </Enter>
      {send.isError && !Object.keys(errors).length ? <InlineMessage text={errorMessage(send.error)} /> : null}
    </FrostPage>
  );
}
