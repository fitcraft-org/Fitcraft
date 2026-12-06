import { Image } from 'expo-image';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { ACCENT, NeuButton } from '@/components/frost/Matte';
import { FrostSheet } from '@/components/share/Sheets';
import { Skeleton, Text } from '@/components/ui';
import { useSetMoments } from '@/features/intelligence/queries';
import { useMeData } from '@/features/me/queries';
import { useUserPosts } from '@/features/social/network';
import { flattenPages } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';

const MAX = 5;

/**
 * Choose My Moments: up to five of your own photo posts, in the order you tap
 * them. The first is the large one. Who can see each still follows the post.
 */
export function MomentsSheet({ visible, onClose, current }: { visible: boolean; onClose: () => void; current: string[] }) {
  const me = useMeData();
  const posts = useUserPosts(me.id, visible);
  const save = useSetMoments();
  const [picked, setPicked] = useState<string[]>(current);
  const [openedWith, setOpenedWith] = useState<string | null>(null);
  // Start from the current choice each time the sheet opens (adjusted while rendering, not in an effect).
  const key = visible ? current.join(',') : null;
  if (key !== openedWith) {
    setOpenedWith(key);
    if (visible) setPicked(current);
  }

  const photos = flattenPages(posts.data).filter((p) => p.mediaUrls.length > 0);
  const toggle = (id: string) =>
    setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : list.length >= MAX ? list : [...list, id]));

  return (
    <FrostSheet
      visible={visible}
      onClose={onClose}
      title="Choose your moments"
      footer={
        <NeuButton
          label={save.isPending ? 'Saving…' : picked.length ? `Save ${picked.length} of ${MAX}` : 'Use my newest photos'}
          icon="check"
          disabled={save.isPending}
          onPress={() => save.mutate(picked, { onSuccess: onClose, onError: (e) => Alert.alert("Couldn't save", errorMessage(e)) })}
        />
      }
    >
      <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: '#A9B6C6', marginBottom: 14 }}>
        Tap up to five photos in order. The first shows large. Each one stays visible only to the people who can see its post.
      </Text>
      {photos.length ? (
        <View style={styles.grid}>
          {photos.map((p) => {
            const n = picked.indexOf(p.id);
            return (
              <Pressable
                key={p.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: n >= 0 }}
                accessibilityLabel={n >= 0 ? `Photo, moment ${n + 1}` : 'Photo'}
                onPress={() => toggle(p.id)}
                style={styles.cell}
              >
                <Image source={{ uri: p.mediaUrls[0] }} style={[StyleSheet.absoluteFill, { opacity: n >= 0 || picked.length < MAX ? 1 : 0.45 }]} contentFit="cover" />
                {n >= 0 ? (
                  <View style={styles.badge}>
                    <Text style={{ fontFamily: font.family.metricStrong, fontSize: 13, lineHeight: 17, color: '#06121F' }}>{n + 1}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : posts.isLoading ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your photos" style={styles.grid}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} width="32%" height={104} radius={14} />
          ))}
        </View>
      ) : posts.isError ? (
        <View style={{ gap: 6 }}>
          <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' }}>Couldn’t load your photos.</Text>
          <Pressable accessibilityRole="button" onPress={() => void posts.refetch()} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
            <Text style={{ fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: ACCENT.ink }}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' }}>Post a photo first, then pick it here.</Text>
      )}
    </FrostSheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { width: '32%', aspectRatio: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.05)' },
  badge: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: ACCENT.ink },
});
