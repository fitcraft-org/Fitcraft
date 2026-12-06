import { PRACTICE_SHARE_CTA, type PracticeShareType } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { NeuButton } from '@/components/frost/Matte';
import { FrostSheet, SendSheet } from '@/components/share/Sheets';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

import { INK } from './Parts';

/**
 * Share a practice (YogaCraft) or a routine (GymCraft): to the Feed with your
 * own caption, or privately in a chat. It attaches the exact course, lesson,
 * live series or routine with its Free/Premium label; weights and logs never
 * travel with it.
 */
export function PracticeShare({ visible, onClose, type, id, title }: { visible: boolean; onClose: () => void; type: PracticeShareType; id: string; title: string }) {
  const t = useTheme();
  const router = useRouter();
  const [send, setSend] = useState(false);
  const what = type === 'routine' ? 'routine' : type === 'live_class' ? 'live class' : 'practice';
  return (
    <>
      <FrostSheet visible={visible && !send} onClose={onClose} title={type === 'routine' ? 'Share a routine' : 'Share a practice'}>
        <View style={{ gap: 14 }}>
          <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.muted }}>
            Friends see “{PRACTICE_SHARE_CTA[type]}” and whether it is Free or Premium. {type === 'routine' ? 'Your weights and logs stay private.' : 'Your own logs stay private.'}
          </Text>
          <NeuButton
            label="Share to Feed"
            icon="feed"
            wellIcon
            height={52}
            onPress={() => {
              onClose();
              router.push({ pathname: '/post/compose', params: { linkedType: type, linkedId: id, linkedTitle: title, type: 'text' } });
            }}
          />
          <NeuButton label="Send privately" icon="send" height={52} onPress={() => setSend(true)} />
        </View>
      </FrostSheet>
      <SendSheet
        visible={visible && send}
        onClose={() => {
          setSend(false);
          onClose();
        }}
        share={{ type, id }}
        what={`this ${what}`}
      />
    </>
  );
}
