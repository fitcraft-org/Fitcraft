import { EQUIPMENT_LABEL, FORM_WATCH_SHARE } from '@fitcraft/shared';
import { useEventListener } from 'expo';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Cover, FactPairs, INK, Section } from '@/components/activity/Parts';
import { CardChip } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useExercise, useExerciseWatched } from '@/features/crafts/queries';
import { useTheme } from '@/theme';

/** A looping, silent demonstration; after half of it, the watch counts as lesson activity. */
function FormVideo({ url, slug, lessonId, onCounted }: { url: string; slug: string; lessonId?: string; onCounted: () => void }) {
  const watched = useExerciseWatched(slug);
  const sent = useRef(false);
  const seen = useRef(0);
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
    p.muted = true;
    p.timeUpdateEventInterval = 1;
    p.play();
  });
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    seen.current = Math.max(seen.current, currentTime);
    const need = player.duration > 0 ? player.duration * FORM_WATCH_SHARE : 8;
    if (!sent.current && seen.current >= need) {
      sent.current = true;
      watched.mutate({ seconds: Math.max(1, Math.round(seen.current)), lessonId }, { onSuccess: onCounted });
    }
  });
  return (
    <View style={{ borderRadius: 26, overflow: 'hidden', backgroundColor: '#0E0F12', aspectRatio: 1 }}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} surfaceType="textureView" />
    </View>
  );
}

/** Watch form: the demonstration, three cues, the muscles and what you need. */
export default function ExerciseScreen() {
  const t = useTheme();
  const { slug, lessonId } = useLocalSearchParams<{ slug: string; lessonId?: string }>();
  const q = useExercise(slug);
  const [counted, setCounted] = useState(false);
  const e = q.data;

  return (
    <FrostPage scene="activity" title="Watch form" backIcon="close" fallback="/">
      {q.isError && !e ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !e ? (
        <SkeletonOut style={{ gap: 20 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this exercise">
          <Skeleton height={350} radius={26} />
          <Skeleton width="60%" height={28} />
          <Skeleton width="45%" height={16} />
          <Skeleton height={18} />
          <Skeleton height={18} />
          <Skeleton width="85%" height={18} />
        </SkeletonOut>
      ) : (
        <>
          {e.videoUrl ? (
            <FormVideo
              url={e.videoUrl}
              slug={e.slug}
              lessonId={lessonId}
              onCounted={() => {
                void Haptics.selectionAsync().catch(() => undefined);
                setCounted(true);
              }}
            />
          ) : (
            <Enter>
              <Cover uri={e.posterUrl} height={360} radius={26}>
                <View style={{ position: 'absolute', left: 16, right: 16, bottom: 14 }}>
                  <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>A video demonstration is coming. Follow the three cues below.</Text>
                </View>
              </Cover>
            </Enter>
          )}
          {/* The video itself stays still (a moving parent can tear a video surface on Android); the words rise in under it. */}
          <Enter index={1} style={{ gap: 8, paddingHorizontal: 2 }}>
            <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 33, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
              {e.name}
            </Text>
            <FactPairs
              items={[
                { label: 'Works', value: e.muscles.join(', ') },
                { label: 'You need', value: e.equipment.map((x) => EQUIPMENT_LABEL[x]).join(', ') },
              ]}
            />
            {counted ? (
              <View style={{ marginTop: 4 }}>
                <CardChip label="Counted as lesson activity" icon="check" tone="reward" />
              </View>
            ) : null}
          </Enter>
          {e.cues.length ? (
            <Enter index={2}>
              <Section title="Form cues" style={{ marginTop: 14, gap: 6 }}>
                <View>
                  {e.cues.map((c, i) => (
                    <View key={c} style={{ flexDirection: 'row', gap: 12, paddingVertical: 14, borderTopWidth: i ? 1 : 0, borderTopColor: 'rgba(255,255,255,0.06)' }}>
                      <Text style={{ width: 24, fontSize: 16, lineHeight: 22, fontFamily: t.font.family.metric, color: INK.meta }}>{i + 1}</Text>
                      <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: INK.body }}>{c}</Text>
                    </View>
                  ))}
                </View>
              </Section>
            </Enter>
          ) : null}
        </>
      )}
    </FrostPage>
  );
}
