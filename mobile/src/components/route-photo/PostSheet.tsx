import type { Activity, Visibility } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { VisibilityPicker } from '@/components/VisibilityPicker';
import { Button, InlineMessage, Sheet, Text, TextField } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { useCreatePost } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

import { postRoutePhoto } from './actions';

/**
 * Post the route photo to the feed, linked to the activity: the photo goes up
 * through the same member-photo upload as any post, then the post is created
 * with its media key.
 */
export function PostSheet({ visible, onClose, imageUri, activity, onPosted, initialCaption = '' }: { visible: boolean; onClose: () => void; imageUri: string | null; activity: Activity; onPosted: (postId: string) => void; /** A caption to start from (a photo kept from saving starts with the activity's title). */ initialCaption?: string }) {
  const t = useTheme();
  const me = useMeData();
  const create = useCreatePost();
  const [caption, setCaption] = useState(initialCaption);
  // A private activity's photo starts with followers; anything wider stays as the activity was shared.
  const [visibility, setVisibility] = useState<Visibility>(activity.visibility === 'only_me' ? 'followers' : activity.visibility);
  const [stage, setStage] = useState<'idle' | 'uploading' | 'posting'>('idle');
  const [error, setError] = useState<string | null>(null);
  const busy = stage !== 'idle';

  const post = async () => {
    if (!imageUri || busy) return;
    setError(null);
    setStage('uploading');
    try {
      const p = await postRoutePhoto({
        uri: imageUri,
        caption,
        visibility,
        activityId: activity.id,
        userId: me.id,
        create: (input) => create.mutateAsync(input),
        onStage: setStage,
      });
      setStage('idle');
      setCaption('');
      onPosted(p.id);
    } catch (e) {
      setStage('idle');
      setError(errorMessage(e));
    }
  };

  return (
    <Sheet visible={visible} onClose={busy ? () => undefined : onClose} title="Post to feed">
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
        {imageUri ? <Image source={{ uri: imageUri }} style={styles.thumb} contentFit="cover" accessibilityLabel="Your route photo" /> : <View style={styles.thumb} />}
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={{ fontFamily: t.font.family.semibold, fontSize: 16, lineHeight: 21, color: '#F4F8FC' }} numberOfLines={2}>
            {activity.title}
          </Text>
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 14, lineHeight: 20, color: '#A9B6C6' }}>The post links to this activity, so people can open its map and splits.</Text>
        </View>
      </View>
      <TextField label="Caption" value={caption} onChangeText={setCaption} placeholder="Say something about it…" maxLength={5000} multiline editable={!busy} />
      <VisibilityPicker value={visibility} onChange={setVisibility} />
      {error ? <InlineMessage text={error} /> : null}
      <Button
        label={stage === 'uploading' ? 'Uploading your photo…' : stage === 'posting' ? 'Posting…' : 'Post'}
        icon="send"
        size="lg"
        loading={busy}
        disabled={!imageUri}
        onPress={() => void post()}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 84, height: 105, borderRadius: 14, backgroundColor: '#121822', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
});
