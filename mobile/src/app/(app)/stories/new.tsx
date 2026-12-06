import { STORY_BACKGROUNDS } from '@fitcraft/shared';
import { Image } from 'expo-image';
import type * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions, type TextStyle } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, NeuButton, NeuSegment, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { RouteMap } from '@/components/RouteMap';
import { Button, Enter, Skeleton, SkeletonOut, Text, TextField } from '@/components/ui';
import { useMyActivities } from '@/features/activities/queries';
import { useMeData, useUnits } from '@/features/me/queries';
import { flattenPages } from '@/features/social/queries';
import { STORY_GRADIENT_NAMES, STORY_GRADIENTS, useCreateStory } from '@/features/stories/queries';
import { errorMessage } from '@/lib/api';
import { formatDistance, formatDuration, formatRelative, sportLabel } from '@/lib/format';
import { pickPhoto, uploadPhoto } from '@/lib/media';
import { useTheme } from '@/theme';

type Mode = 'photo' | 'text' | 'activity';

/** Removes the browser focus ring on web; the gradient card is the field. */
const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

/** Post a 24-hour story: a photo, a line of text on a gradient, or one of your activities. */
export default function NewStory() {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const units = useUnits();
  const params = useLocalSearchParams<{ activityId?: string }>();
  const [mode, setMode] = useState<Mode>(params.activityId ? 'activity' : 'photo');
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [caption, setCaption] = useState('');
  const [text, setText] = useState('');
  const [background, setBackground] = useState<(typeof STORY_BACKGROUNDS)[number]>('bloom');
  const [activityId, setActivityId] = useState<string | null>(params.activityId ?? null);
  const [visibility, setVisibility] = useState<'followers' | 'everyone'>('followers');
  const [busy, setBusy] = useState(false);
  const create = useCreateStory();
  const activities = useMyActivities();
  const mine = useMemo(() => flattenPages(activities.data).slice(0, 12), [activities.data]);
  const { width } = useWindowDimensions();
  const previewW = width - 40;
  const previewH = Math.min(previewW * 1.5, 520);

  const choose = async (source: 'library' | 'camera') => {
    try {
      const picked = await pickPhoto('story', source);
      if (picked?.[0]) setAsset(picked[0]);
    } catch (e) {
      Alert.alert("Couldn't open photos", errorMessage(e));
    }
  };

  const ready = mode === 'photo' ? !!asset : mode === 'text' ? text.trim().length > 0 : !!activityId;

  const share = async () => {
    setBusy(true);
    try {
      if (mode === 'photo' && asset) {
        const mediaKey = await uploadPhoto(asset, 'story', me.id);
        await create.mutateAsync({ kind: 'photo', mediaKey, body: caption.trim(), visibility });
      } else if (mode === 'text') {
        await create.mutateAsync({ kind: 'text', body: text.trim(), background, visibility });
      } else if (activityId) {
        await create.mutateAsync({ kind: 'activity', activityId, body: caption.trim(), visibility });
      }
      router.back();
    } catch (e) {
      Alert.alert("Couldn't share your story", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const selected = mine.find((a) => a.id === activityId);

  return (
    <FrostPage
      title="New story"
      backIcon="close"
      keyboard
      contentStyle={{ gap: 24 }}
      footer={<Button label={busy ? 'Sharing…' : 'Share to your story'} size="lg" icon="send" disabled={!ready} loading={busy} onPress={() => void share()} />}
    >
      <Enter>
        <NeuSegment
          accessibilityLabel="Story type"
          options={[
            { key: 'photo', label: 'Photo' },
            { key: 'text', label: 'Text' },
            { key: 'activity', label: 'Activity' },
          ]}
          value={mode}
          onChange={setMode}
        />
      </Enter>

      {/* Keyed by the type: switching fades the new composer in. */}
      {mode === 'photo' ? (
        <Enter key="photo" index={1} style={{ gap: t.space[3] }}>
          {asset ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Change photo" onPress={() => void choose('library')}>
              <Image source={{ uri: asset.uri }} style={{ width: previewW, height: previewH, borderRadius: 24 }} contentFit="cover" />
            </Pressable>
          ) : (
            <View style={[styles.empty, { height: previewH }]}>
              <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.social.soft }}>
                <Icon name="image" size={30} color={TONE.social.ink} />
              </View>
              <Text style={{ textAlign: 'center', fontFamily: t.font.family.regular, fontSize: 16, lineHeight: 23, color: INK.body }}>A photo from today: a run, a meal, a view</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <NeuButton label="Choose photo" icon="image" onPress={() => void choose('library')} />
                <NeuButton label="Camera" icon="camera" onPress={() => void choose('camera')} />
              </View>
            </View>
          )}
          <TextField label="Caption (optional)" value={caption} onChangeText={setCaption} maxLength={280} />
        </Enter>
      ) : mode === 'text' ? (
        <Enter key="text" index={1} style={{ gap: t.space[3] }}>
          <View style={{ width: previewW, height: previewH, borderRadius: 24, overflow: 'hidden' }}>
            <LinearGradient colors={STORY_GRADIENTS[background]!} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Say something…"
                placeholderTextColor="rgba(255,255,255,0.6)"
                multiline
                maxLength={280}
                accessibilityLabel="Story text"
                style={[{ color: '#FFFFFF', fontSize: 30, lineHeight: 38, textAlign: 'center', fontFamily: t.font.family.displayHeavy }, noWebOutline]}
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 12, justifyContent: 'center' }}>
            {STORY_BACKGROUNDS.map((b) => (
              <Pressable key={b} accessibilityRole="radio" accessibilityState={{ checked: b === background }} accessibilityLabel={`${STORY_GRADIENT_NAMES[b] ?? b} background`} onPress={() => setBackground(b)}>
                <LinearGradient colors={STORY_GRADIENTS[b]!} style={[styles.swatch, { borderColor: b === background ? '#FFFFFF' : 'transparent' }]}>
                  {b === background ? <Icon name="check" size={16} color="#FFFFFF" strokeWidth={2.6} /> : null}
                </LinearGradient>
              </Pressable>
            ))}
          </View>
        </Enter>
      ) : (
        <Enter key="activity" index={1} style={{ gap: t.space[3] }}>
          {selected ? (
            <View style={{ width: previewW, borderRadius: 24, overflow: 'hidden', padding: 20, gap: 12 }}>
              <LinearGradient colors={STORY_GRADIENTS.dusk!} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <Text variant="smallStrong" style={{ color: 'rgba(255,255,255,0.8)' }}>
                {sportLabel(selected.sport)}
              </Text>
              <Text variant="heading" style={{ color: '#FFFFFF' }}>
                {selected.title}
              </Text>
              {selected.polyline ? <RouteMap polyline={selected.polyline} height={180} /> : null}
              <Text style={{ color: '#FFFFFF' }}>
                {selected.distanceM > 0 ? `${formatDistance(selected.distanceM, units)} · ` : ''}
                {formatDuration(selected.movingSeconds)}
              </Text>
            </View>
          ) : null}
          <SectionLabel title="Choose an activity" style={{ marginHorizontal: 2 }} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
            {mine.length === 0 && activities.isLoading ? (
              // Cards in the shape of the activity picks while they load.
              <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your activities" style={{ flexDirection: 'row', gap: 10 }}>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} width={176} height={82} radius={20} />
                ))}
              </SkeletonOut>
            ) : mine.length === 0 ? (
              <View style={{ gap: 12, alignItems: 'flex-start' }}>
                <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>Record an activity first, then share it here.</Text>
                <NeuButton label="Record an activity" icon="run" onPress={() => router.replace('/record')} />
              </View>
            ) : (
              mine.map((a) => (
                <Pressable
                  key={a.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: a.id === activityId }}
                  accessibilityLabel={a.title}
                  onPress={() => setActivityId(a.id)}
                  style={[styles.pick, { borderColor: a.id === activityId ? ACCENT.ink : 'rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.04)' }]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
                    <Text numberOfLines={2} style={{ flex: 1, fontFamily: t.font.family.medium, fontSize: 15, lineHeight: 20, color: INK.title }}>
                      {a.title}
                    </Text>
                    {a.id === activityId ? <Icon name="check" size={16} color={ACCENT.ink} strokeWidth={2.6} /> : null}
                  </View>
                  <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>
                    {sportLabel(a.sport)} · {formatRelative(a.startedAt)}
                  </Text>
                </Pressable>
              ))
            )}
          </ScrollView>
          <TextField label="Caption (optional)" value={caption} onChangeText={setCaption} maxLength={280} />
        </Enter>
      )}

      <Enter index={2} style={{ gap: 12 }}>
        <SectionLabel title="Who can see it" style={{ marginHorizontal: 2 }} />
        <NeuSegment
          accessibilityLabel="Who can see it"
          options={[
            { key: 'followers', label: 'Followers' },
            { key: 'everyone', label: 'Everyone' },
          ]}
          value={visibility}
          onChange={setVisibility}
        />
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 19, color: INK.meta, marginHorizontal: 2 }}>Stories disappear after 24 hours. You can see who viewed yours.</Text>
      </Enter>
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  empty: { borderRadius: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', borderStyle: 'dashed', backgroundColor: 'rgba(255,255,255,0.03)', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  swatch: { width: 44, height: 44, borderRadius: 22, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  pick: { width: 176, padding: 14, borderRadius: 20, borderWidth: 1.5, gap: 6 },
});
