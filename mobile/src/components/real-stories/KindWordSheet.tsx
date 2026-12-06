import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Platform, TextInput, View, type TextStyle } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { NeuButton } from '@/components/frost/Matte';
import { FrostSheet } from '@/components/share/Sheets';
import { InlineMessage, Text } from '@/components/ui';
import { useSendKindWord } from '@/features/life-stories/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

const MAX = 500;
const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

/** "Send a kind word": a private note to the author. Never shown publicly, never counted in public. */
export function KindWordSheet({ storyId, name, visible, onClose }: { storyId: string; name: string; visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const send = useSendKindWord(storyId);
  const [body, setBody] = useState('');
  const close = () => {
    onClose();
    setBody('');
    send.reset();
  };
  const go = () => {
    const text = body.trim();
    if (!text || send.isPending) return;
    send.mutate(
      { body: text },
      { onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined) },
    );
  };

  return (
    <FrostSheet
      visible={visible}
      onClose={close}
      title="Send a kind word"
      footer={
        send.isSuccess ? (
          <NeuButton label="Done" icon="check" wellIcon height={52} onPress={close} />
        ) : (
          <NeuButton label={send.isPending ? 'Sending…' : 'Send'} icon="send" wellIcon height={52} disabled={!body.trim() || send.isPending} onPress={go} />
        )
      }
    >
      {send.isSuccess ? (
        <View style={{ paddingHorizontal: 6, paddingVertical: 8 }}>
          <InlineMessage tone="success" text={`Sent. Only ${name} will see it.`} />
        </View>
      ) : (
        <View style={{ gap: 10, paddingHorizontal: 6 }}>
          <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>Say something kind to {name}. Only they will see it.</Text>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder={`Thank you for sharing this, ${name}…`}
            placeholderTextColor={INK.faint}
            multiline
            maxLength={MAX}
            autoFocus
            accessibilityLabel={`A kind word to ${name}. Only they will see it.`}
            style={[
              {
                minHeight: 120,
                maxHeight: 220,
                padding: 14,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.12)',
                backgroundColor: 'rgba(255,255,255,0.04)',
                textAlignVertical: 'top',
                fontFamily: t.font.family.regular,
                fontSize: 16,
                lineHeight: 23,
                color: INK.title,
              },
              noWebOutline,
            ]}
          />
          {body.length > MAX - 100 ? <Text style={{ alignSelf: 'flex-end', fontSize: 13, lineHeight: 17, color: INK.meta }}>{MAX - body.length} left</Text> : null}
          {send.isError ? <InlineMessage text={errorMessage(send.error)} /> : null}
        </View>
      )}
    </FrostSheet>
  );
}
