import { updateProfileSchema } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { ActionMenu, Avatar, Button, Enter, InlineMessage, PressableScale, Text, TextField, type MenuAction } from '@/components/ui';
import { Well } from '@/components/vault/VaultUi';
import { useMeData, useUpdateProfile } from '@/features/me/queries';
import { useSetProfilePhoto } from '@/features/social/network';
import { errorMessage } from '@/lib/api';
import { serverFieldErrors, zodFieldErrors } from '@/lib/forms';
import { pickPhoto, type PhotoSource } from '@/lib/media';
import { PHOTOS } from '@/lib/photos';
import { deviceTimeZone, sameTimeZone } from '@/lib/time';
import { useTheme } from '@/theme';

const FALLBACK_COVER = PHOTOS.track;
const COVER_H = 170;
const AVATAR = 96;

type PhotoKind = 'avatar' | 'cover';

export default function EditProfile() {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const update = useUpdateProfile();
  const photo = useSetProfilePhoto();
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<PhotoKind | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const tz = deviceTimeZone();
  const busy = photo.isPending ? photo.variables?.kind : null;

  const save = () => {
    const parsed = updateProfileSchema.safeParse({ displayName, bio });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    update.mutate(parsed.data, { onSuccess: () => router.back(), onError: (e) => setErrors(serverFieldErrors(e)) });
  };

  const changePhoto = (kind: PhotoKind, source: PhotoSource) => {
    setPhotoError(null);
    void (async () => {
      try {
        const picked = await pickPhoto(kind, source);
        if (!picked?.[0]) return;
        photo.mutate({ kind, asset: picked[0], userId: me.id }, { onError: (e) => setPhotoError(`Couldn't update your photo. ${errorMessage(e)}`) });
      } catch (e) {
        setPhotoError(errorMessage(e));
      }
    })();
  };

  const photoActions = (kind: PhotoKind): MenuAction[] => [
    { label: 'Take a photo', icon: 'camera', onPress: () => changePhoto(kind, 'camera') },
    { label: 'Choose from library', icon: 'image', onPress: () => changePhoto(kind, 'library') },
    ...((kind === 'avatar' ? me.avatarUrl : me.coverUrl)
      ? [
          {
            label: kind === 'avatar' ? 'Remove profile photo' : 'Remove cover photo',
            icon: 'trash' as const,
            destructive: true,
            onPress: () => photo.mutate({ kind, asset: null, userId: me.id }, { onError: (e) => setPhotoError(errorMessage(e)) }),
          },
        ]
      : []),
  ];

  return (
    <FrostPage title="Edit profile" fallback="/settings" keyboard footer={<Button label={update.isPending ? 'Saving…' : 'Save'} size="lg" loading={update.isPending} onPress={save} />} contentStyle={{ gap: 30 }}>

      <Enter>
        <View style={{ height: COVER_H + AVATAR / 2 }}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Change cover photo"
            onPress={() => setMenu('cover')}
            scaleTo={0.985}
            style={[styles.cover, { borderColor: t.colors.hairline, backgroundColor: t.colors.surface }]}
          >
            <Image source={me.coverUrl ? { uri: me.coverUrl } : FALLBACK_COVER} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} accessible={false} />
            <LinearGradient colors={['rgba(20,21,25,0.1)', 'rgba(20,21,25,0.55)']} style={StyleSheet.absoluteFill} />
            <View style={[styles.coverChip, { backgroundColor: 'rgba(20,21,25,0.6)', borderColor: 'rgba(255,255,255,0.16)' }]}>
              {busy === 'cover' ? <ActivityIndicator size="small" color={t.colors.inverse} /> : <Icon name="camera" size={14} color={t.colors.inverse} />}
              <Text style={{ fontSize: 13, lineHeight: 18, color: t.colors.inverse, fontFamily: t.font.family.semibold }}>
                {me.coverUrl ? 'Change cover' : 'Add cover'}
              </Text>
            </View>
          </PressableScale>

          {/* A sibling of the cover button (not nested), overlapping its lower edge. */}
          <PressableScale accessibilityRole="button" accessibilityLabel="Change profile photo" onPress={() => setMenu('avatar')} scaleTo={0.95} style={styles.avatarBtn}>
            <View style={{ padding: 4, borderRadius: AVATAR, backgroundColor: t.colors.background }}>
              <Avatar name={me.displayName} url={me.avatarUrl} size={AVATAR} ring />
            </View>
            <View style={[styles.camBadge, { backgroundColor: t.colors.inverse, borderColor: t.colors.background }]}>
              {busy === 'avatar' ? <ActivityIndicator size="small" color={t.colors.onInverse} /> : <Icon name="camera" size={14} color={t.colors.onInverse} strokeWidth={2.2} />}
            </View>
          </PressableScale>
        </View>
      </Enter>
      {photoError ? <InlineMessage text={photoError} /> : null}

      <Enter index={1}>
        <View style={{ gap: 18 }}>
          <TextField label="Display name" value={displayName} onChangeText={setDisplayName} maxLength={60} error={errors.displayName} />
          <TextField
            label="Bio"
            value={bio}
            onChangeText={setBio}
            maxLength={280}
            multiline
            error={errors.bio}
            placeholder="A line about how you like to move"
            helper={`${bio.length}/280`}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="lock" size={14} color="#8B97A8" />
            <Text style={{ flex: 1, fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: '#8B97A8' }}>Your handle @{me.handle} can&apos;t be changed here.</Text>
          </View>
        </View>
      </Enter>

      <Enter index={2}>
        <Section title="Time zone">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Well icon="globe" size={42} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: '#EEF3F9' }}>{me.timeZone}</Text>
              <Text style={{ fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: '#8B97A8' }}>{sameTimeZone(tz, me.timeZone) ? 'Matches this phone' : `This phone is set to ${tz}`}</Text>
            </View>
          </View>
          {!sameTimeZone(tz, me.timeZone) ? <NeuButton label={update.isPending ? 'Updating…' : `Use ${tz}`} disabled={update.isPending} onPress={() => update.mutate({ timeZone: tz })} /> : null}
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: '#8B97A8' }}>&quot;Today&quot; in FitCraft (streaks, club days and your food diary) follows this time zone.</Text>
        </Section>
      </Enter>
      {update.isError && !Object.keys(errors).length ? <InlineMessage text={errorMessage(update.error)} /> : null}

      <ActionMenu visible={menu === 'avatar'} onClose={() => setMenu(null)} title="Profile photo" actions={photoActions('avatar')} />
      <ActionMenu visible={menu === 'cover'} onClose={() => setMenu(null)} title="Cover photo" actions={photoActions('cover')} />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  cover: { height: COVER_H, borderRadius: 24, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, alignItems: 'flex-end', padding: 12 },
  coverChip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  avatarBtn: { position: 'absolute', left: 16, top: COVER_H - AVATAR / 2 - 4 },
  camBadge: { position: 'absolute', right: 2, bottom: 2, width: 32, height: 32, borderRadius: 16, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
});
