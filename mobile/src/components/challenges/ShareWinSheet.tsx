import type { Visibility, Win } from '@fitcraft/shared';
import { useState } from 'react';
import { Alert, Platform, Switch, TextInput, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { ACCENT, NeuButton, NeuSegment } from '@/components/frost/Matte';
import { SoftWell } from '@/components/frost/Soft';
import { FrostSheet } from '@/components/share/Sheets';
import { Text } from '@/components/ui';
import { useShareWin } from '@/features/challenges/queries';
import { errorMessage } from '@/lib/api';

import { INK, WinBadge } from './Parts';

/**
 * Share My Win: optional, in your own words, to the Home Feed. A personal win
 * carries its challenge so friends can join with their own starting point.
 * Body measurements stay private unless you choose to include them.
 */
export function ShareWinSheet({ visible, onClose, win }: { visible: boolean; onClose: () => void; win: Win }) {
  const share = useShareWin(win.id);
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('followers');
  const [numbers, setNumbers] = useState(false);

  const send = () =>
    share.mutate(
      { caption: caption.trim(), visibility, includeNumbers: win.bodyData ? numbers : true },
      {
        onSuccess: () => {
          onClose();
          Alert.alert('Shared', 'Your win is on your feed.');
        },
        onError: (e) => Alert.alert("Couldn't share", errorMessage(e)),
      },
    );

  return (
    <FrostSheet visible={visible} onClose={onClose} title="Share my win" footer={<NeuButton label={share.isPending ? 'Sharing…' : 'Share to my feed'} icon="share" disabled={share.isPending} onPress={send} />}>
      <View style={{ gap: 16 }}>
        <WinBadge win={win} />
        <SoftWell radius={20} style={{ padding: 14 }}>
          <TextInput
            value={caption}
            onChangeText={setCaption}
            placeholder="Say it your way…"
            placeholderTextColor={INK.subtle}
            multiline
            maxLength={500}
            accessibilityLabel="Your caption"
            style={[{ minHeight: 80, fontFamily: font.family.regular, fontSize: 16, lineHeight: 23, color: INK.hi, textAlignVertical: 'top' }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
          />
        </SoftWell>
        <NeuSegment
          accessibilityLabel="Who can see it"
          options={[
            { key: 'everyone', label: 'Everyone' },
            { key: 'followers', label: 'Followers' },
            { key: 'only_me', label: 'Only me' },
          ]}
          value={visibility}
          onChange={setVisibility}
        />
        {win.bodyData ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: font.family.semibold, fontSize: 15, color: INK.hi }}>Include my numbers</Text>
              <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>Off: the post shows the badge, not your measurements.</Text>
            </View>
            <Switch accessibilityLabel="Include my numbers" value={numbers} onValueChange={setNumbers} trackColor={{ true: ACCENT.ink, false: 'rgba(255,255,255,0.12)' }} thumbColor="#F4F8FC" {...({ activeThumbColor: '#F4F8FC' } as object)} />
          </View>
        ) : null}
        {win.kind === 'personal' ? (
          <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>Friends can join the same goal from your post, starting from their own point.</Text>
        ) : null}
      </View>
    </FrostSheet>
  );
}
