import { createPostSchema, type CreatePostInput, type PostType, type Visibility } from '@fitcraft/shared';
import { Image } from 'expo-image';
import type { ImagePickerAsset } from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { colors, font } from '@fitcraft/ui-tokens';

import { CardWell } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { VitalFill } from '@/components/frost/Materials';
import { GlassCard, NeuSegment, WELL, type Tone } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { VISIBILITY_OPTIONS, visibilityLabel } from '@/components/VisibilityPicker';
import { Avatar, ErrorState, InlineMessage, SkeletonList, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { useCreatePost, useEditPost, usePost } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { zodFieldErrors } from '@/lib/forms';
import { pickPhoto, uploadPhoto, type PhotoSource } from '@/lib/media';

const MAX_PHOTOS = 10;
const INK = { hi: '#F4F8FC', body: '#C8D3E0', muted: '#A9B6C6', subtle: '#7D8A9C' };

type LinkedType = NonNullable<CreatePostInput['linkedType']>;

const LINKED: Record<string, { label: string; icon: IconName; tone?: Tone }> = {
  activity: { label: 'Linked session', icon: 'run', tone: 'move' },
  challenge: { label: 'Linked challenge', icon: 'swords', tone: 'move' },
  club: { label: 'Linked club', icon: 'users', tone: 'social' },
  record: { label: 'Linked best', icon: 'award', tone: 'reward' },
  personal_challenge: { label: 'Your challenge · friends can join', icon: 'swords' },
  course: { label: 'Practice · friends can try it', icon: 'play' },
  lesson: { label: 'Practice · friends can try it', icon: 'play' },
  live_class: { label: 'Live class · friends see the next one', icon: 'live' },
  routine: { label: 'Routine · friends can save it', icon: 'dumbbell' },
};

/** An add-photo tile, cut into the page like the chat tray's wells. */
function AddTile({ icon, label, onPress, a11y }: { icon: IconName; label: string; onPress: () => void; a11y: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={({ pressed }) => [styles.thumb, styles.add, pressed ? { opacity: 0.75 } : null]}>
      <Icon name={icon} size={24} color={INK.body} />
      <Text style={{ fontFamily: font.family.medium, fontSize: 13, lineHeight: 17, color: INK.muted }}>{label}</Text>
    </Pressable>
  );
}

export default function Compose() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    editId?: string;
    linkedType?: LinkedType;
    linkedId?: string;
    linkedTitle?: string;
    type?: PostType;
    body?: string;
    /** Open the photo library straight away. */
    photo?: string;
  }>();
  const me = useMeData();
  const [photos, setPhotos] = useState<ImagePickerAsset[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
  const opened = useRef(false);

  const addPhotos = (source: PhotoSource) => {
    void (async () => {
      try {
        const picked = await pickPhoto('post', source, source === 'library');
        if (picked) setPhotos((cur) => [...cur, ...picked].slice(0, MAX_PHOTOS));
      } catch (e) {
        Alert.alert('Photo not available', errorMessage(e));
      }
    })();
  };

  useEffect(() => {
    if (params.photo && !opened.current) {
      opened.current = true;
      addPhotos('library');
    }
    // Only on first open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const editing = !!params.editId;
  const existing = usePost(params.editId ?? '');
  const create = useCreatePost();
  const edit = useEditPost();

  const [body, setBody] = useState(params.body ?? '');
  const [visibility, setVisibility] = useState<Visibility>('followers');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Prefill once when the post being edited has loaded.
  const [prefilledId, setPrefilledId] = useState<string | null>(null);
  if (editing && existing.data && prefilledId !== existing.data.id) {
    setPrefilledId(existing.data.id);
    setBody(existing.data.body);
  }

  const submit = () => {
    if (editing && params.editId) {
      if (!body.trim()) {
        setErrors({ body: 'Write something first' });
        return;
      }
      edit.mutate({ id: params.editId, body: body.trim() }, { onSuccess: () => router.back() });
      return;
    }
    const parsed = createPostSchema.safeParse({
      type: params.type ?? (params.linkedType === 'activity' ? 'activity' : 'text'),
      body,
      visibility,
      linkedType: params.linkedType,
      linkedId: params.linkedId,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    if (!parsed.data.body && !parsed.data.linkedId && photos.length === 0) {
      setErrors({ body: 'Write something or add a photo' });
      return;
    }
    setErrors({});
    void (async () => {
      try {
        const mediaKeys: string[] = [];
        for (let i = 0; i < photos.length; i++) {
          setUploading(`Uploading photo ${i + 1} of ${photos.length}…`);
          mediaKeys.push(await uploadPhoto(photos[i]!, 'post', me.id));
        }
        setUploading(null);
        create.mutate({ ...parsed.data, mediaKeys, type: parsed.data.type === 'text' && mediaKeys.length ? 'progress' : parsed.data.type }, { onSuccess: (p) => router.replace(`/post/${p.id}`) });
      } catch (e) {
        setUploading(null);
        Alert.alert("Couldn't upload your photos", errorMessage(e));
      }
    })();
  };

  const title = editing ? 'Edit post' : params.linkedId ? 'Share' : 'New post';
  if (editing && (existing.isLoading || existing.isError)) {
    return (
      <FrostPage title={title} backIcon="close">
        {existing.isLoading ? <SkeletonList count={1} /> : <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />}
      </FrostPage>
    );
  }

  const mutation = editing ? edit : create;
  const busy = mutation.isPending || !!uploading;
  const linked = params.linkedType ? (LINKED[params.linkedType] ?? { label: `Linked ${params.linkedType}`, icon: 'bookmark' as IconName, tone: 'action' as Tone }) : null;
  const vis = VISIBILITY_OPTIONS.find((o) => o.value === visibility);

  const post = (
    <Pressable accessibilityRole="button" accessibilityLabel={uploading ?? (editing ? 'Save changes' : 'Post')} accessibilityState={{ busy }} disabled={busy} onPress={submit}>
      <VitalFill radius={28} style={[styles.post, busy ? { opacity: 0.75 } : null]}>
        {busy ? <ActivityIndicator color="#06121F" /> : <Icon name={editing ? 'check' : 'send'} size={18} color="#06121F" />}
        <Text style={{ fontFamily: font.family.semibold, fontSize: 17, lineHeight: 22, color: '#06121F' }}>{uploading ?? (editing ? 'Save changes' : 'Post')}</Text>
      </VitalFill>
    </Pressable>
  );

  return (
    <FrostPage title={title} titleIcon={editing ? 'edit' : 'compose'} backIcon="close" keyboard footer={post} contentStyle={{ paddingBottom: 24 }}>
      {linked && params.linkedTitle ? (
        <GlassCard radius={24} style={styles.linked}>
          <CardWell icon={linked.icon} tone={linked.tone ?? 'move'} size={40} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.label}>{linked.label}</Text>
            <Text numberOfLines={1} style={{ fontFamily: font.family.semibold, fontSize: 16.5, lineHeight: 22, color: INK.hi }}>
              {params.linkedTitle}
            </Text>
          </View>
        </GlassCard>
      ) : null}

      <GlassCard radius={28} style={{ padding: 16, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Avatar name={me.displayName} url={me.avatarUrl} size={42} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={{ fontFamily: font.family.semibold, fontSize: 15.5, lineHeight: 21, color: INK.hi }}>{me.displayName}</Text>
            <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{editing ? `@${me.handle}` : `To ${visibilityLabel(visibility).toLowerCase()}`}</Text>
          </View>
          {body.length > 4000 ? <Text style={{ fontFamily: font.family.meta, fontSize: 13, color: INK.muted }}>{5000 - body.length}</Text> : null}
        </View>
        <TextInput
          value={body}
          onChangeText={(v) => {
            setBody(v);
            if (errors.body) setErrors({});
          }}
          placeholder={editing ? 'Your post' : params.linkedId ? 'Say something about it…' : "What's on your mind?"}
          placeholderTextColor={INK.subtle}
          multiline
          maxLength={5000}
          autoFocus={!params.linkedId}
          accessibilityLabel={editing ? 'Post' : "What's on your mind?"}
          style={[styles.input, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
        />
      </GlassCard>
      {errors.body ? (
        <Text accessibilityLiveRegion="polite" style={{ marginTop: -6, paddingHorizontal: 8, fontFamily: font.family.medium, fontSize: 13.5, lineHeight: 18, color: colors.dark.danger }}>
          {errors.body}
        </Text>
      ) : null}

      {!editing ? (
        <View style={{ gap: 10 }}>
          <SectionLabel title="Photos" right={photos.length ? `${photos.length} / ${MAX_PHOTOS}` : undefined} style={{ paddingHorizontal: 6 }} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 2, paddingVertical: 2 }}>
            {photos.map((ph, i) => (
              <Animated.View key={ph.uri} entering={FadeIn} exiting={FadeOut} layout={LinearTransition} style={[styles.thumb, styles.photo]}>
                <Image source={{ uri: ph.uri }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel={`Photo ${i + 1}`} />
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} hitSlop={10} onPress={() => setPhotos((cur) => cur.filter((x) => x.uri !== ph.uri))} style={styles.remove}>
                  <Icon name="close" size={13} color="#F4F8FC" />
                </Pressable>
              </Animated.View>
            ))}
            {photos.length < MAX_PHOTOS ? (
              <>
                <AddTile icon="image" label="Library" a11y="Add photos from your library" onPress={() => addPhotos('library')} />
                <AddTile icon="camera" label="Camera" a11y="Take a photo" onPress={() => addPhotos('camera')} />
              </>
            ) : null}
          </ScrollView>
        </View>
      ) : null}

      {editing ? (
        <Text style={{ paddingHorizontal: 8, fontFamily: font.family.regular, fontSize: 13.5, lineHeight: 19, color: INK.muted }}>Only the text can be edited. Who can see it stays as it was posted.</Text>
      ) : (
        <View style={{ gap: 10 }}>
          <SectionLabel title="Who can see this" style={{ paddingHorizontal: 6 }} />
          <NeuSegment accessibilityLabel="Who can see this" options={VISIBILITY_OPTIONS.map((o) => ({ key: o.value, label: o.label }))} value={visibility} onChange={setVisibility} height={46} />
          {vis ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8 }}>
              <Icon name={vis.icon} size={14} color={INK.muted} />
              <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 13.5, lineHeight: 19, color: INK.muted }}>{vis.body}</Text>
            </View>
          ) : null}
        </View>
      )}
      {mutation.isError ? <InlineMessage text={errorMessage(mutation.error)} /> : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: '#8B97A8' },
  linked: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  post: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  // Positioned so it paints above the card's blur layer on the web.
  input: { position: 'relative', zIndex: 1, minHeight: 132, maxHeight: 320, paddingHorizontal: 4, paddingTop: 4, paddingBottom: 6, textAlignVertical: 'top', fontFamily: font.family.regular, fontSize: 17, lineHeight: 25, color: '#F4F8FC' },
  thumb: { width: 104, height: 128, borderRadius: 20, overflow: 'hidden' },
  photo: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  add: { alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(5,9,15,0.5)', boxShadow: WELL, borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  remove: { position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,21,25,0.72)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
});
