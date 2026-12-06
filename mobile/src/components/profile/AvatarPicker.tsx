import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { ActionMenu, Avatar, PressableScale, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { useSetProfilePhoto } from '@/features/social/network';
import { errorMessage } from '@/lib/api';
import { pickPhoto, type PhotoSource } from '@/lib/media';
import { useTheme } from '@/theme';

/** Tap the avatar to take or choose a profile photo. Saves straight to the profile. */
export function AvatarPicker({ size = 96, name }: { size?: number; name?: string }) {
  const t = useTheme();
  const me = useMeData();
  const photo = useSetProfilePhoto();
  const [open, setOpen] = useState(false);

  const change = (source: PhotoSource) => {
    void (async () => {
      try {
        const picked = await pickPhoto('avatar', source);
        if (!picked?.[0]) return;
        photo.mutate({ kind: 'avatar', asset: picked[0], userId: me.id }, { onError: (e) => Alert.alert("Couldn't save your photo", errorMessage(e)) });
      } catch (e) {
        Alert.alert('Photo not available', errorMessage(e));
      }
    })();
  };

  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <PressableScale accessibilityRole="button" accessibilityLabel={me.avatarUrl ? 'Change profile photo' : 'Add a profile photo'} accessibilityState={{ busy: photo.isPending }} disabled={photo.isPending} onPress={() => setOpen(true)} scaleTo={0.94}>
        <Avatar name={name || me.displayName} url={me.avatarUrl} size={size} ring />
        <View style={[styles.badge, { backgroundColor: t.colors.inverse, borderColor: t.colors.background }]}>
          {photo.isPending ? <ActivityIndicator size="small" color={t.colors.onInverse} /> : <Icon name="camera" size={15} color={t.colors.onInverse} strokeWidth={2.2} />}
        </View>
      </PressableScale>
      <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.regular, color: '#A9B6C6' }}>
        {me.avatarUrl ? 'Tap to change your photo' : 'Add a photo (optional)'}
      </Text>
      <ActionMenu
        visible={open}
        onClose={() => setOpen(false)}
        title="Profile photo"
        actions={[
          { label: 'Take a photo', icon: 'camera', onPress: () => change('camera') },
          { label: 'Choose from library', icon: 'image', onPress: () => change('library') },
          ...(me.avatarUrl ? [{ label: 'Remove photo', icon: 'trash' as const, destructive: true, onPress: () => photo.mutate({ kind: 'avatar', asset: null, userId: me.id }) }] : []),
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', right: 0, bottom: 0, width: 34, height: 34, borderRadius: 17, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
});
