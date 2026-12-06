import type { LiveFriend } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { INK } from '@/components/activity/Parts';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { FrostSheet } from '@/components/share/Sheets';
import { Avatar, InlineMessage, PressableScale, Text } from '@/components/ui';
import { useCheer } from '@/features/live/queries';
import { useUnits } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { formatDistance, sportLabel } from '@/lib/format';
import { rememberSport } from '@/lib/sports';
import { useTheme } from '@/theme';

/** A ring that breathes outward around someone who is moving right now (still with Reduce Motion). */
export function LiveRing({ size }: { size: number }) {
  const reduce = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    if (!reduce) p.set(withRepeat(withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }), -1));
  }, [p, reduce]);
  const style = useAnimatedStyle(() => ({ opacity: 0.7 * (1 - p.get()), transform: [{ scale: 1 + p.get() * 0.25 }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: TONE.move.ink }, style]} />;
}

export const liveMinutes = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;

/**
 * Someone you follow or a club-mate, moving right now: what they're doing,
 * a cheer they feel mid-workout, and the nudge to move too. Opened from the
 * live bubbles in the stories row on the Feed.
 */
export function MoverSheet({ mover, onClose }: { mover: LiveFriend | null; onClose: () => void }) {
  const t = useTheme();
  const units = useUnits();
  const router = useRouter();
  const cheer = useCheer();
  const [cheered, setCheered] = useState<Set<string>>(new Set());
  const done = !!mover && cheered.has(mover.user.id);
  const first = mover ? mover.user.displayName.split(' ')[0] : '';

  return (
    <FrostSheet visible={!!mover} onClose={onClose} title={mover ? `${first} is moving` : ''}>
      {mover ? (
        <View style={{ gap: 22, alignItems: 'center', paddingHorizontal: 6, paddingTop: 6 }}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`${mover.user.displayName}, view profile`}
            onPress={() => {
              onClose();
              router.push(`/users/${mover.user.handle}`);
            }}
            style={{ alignItems: 'center', gap: 12 }}
          >
            <View style={{ width: 96, height: 96, alignItems: 'center', justifyContent: 'center' }}>
              <LiveRing size={96} />
              <Avatar name={mover.user.displayName} url={mover.user.avatarUrl} size={84} />
            </View>
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Text style={{ fontFamily: t.font.family.semibold, fontSize: 19, lineHeight: 25, color: INK.title }}>{sportLabel(mover.sport)}</Text>
              <Text style={{ fontFamily: t.font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted, textAlign: 'center' }}>
                {liveMinutes(mover.movingSeconds)} moving{mover.distanceM > 0 ? ` · ${formatDistance(mover.distanceM, units)}` : ''} · {mover.via === 'club' ? 'from your club' : 'you follow them'}
              </Text>
            </View>
          </PressableScale>
          {cheer.isError ? <InlineMessage text={errorMessage(cheer.error)} /> : null}
          <View style={{ flexDirection: 'row', gap: 10, alignSelf: 'stretch' }}>
            <NeuButton
              label={done ? 'Cheered' : cheer.isPending ? 'Cheering…' : 'Cheer them on'}
              icon={done ? 'check' : 'zap'}
              disabled={done || cheer.isPending}
              height={52}
              style={{ flex: 1 }}
              onPress={() =>
                cheer.mutate(mover.user.id, {
                  onSuccess: () => {
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    setCheered((s) => new Set(s).add(mover.user.id));
                  },
                })
              }
            />
            <NeuButton
              label={`${sportLabel(mover.sport)} too`}
              icon="run"
              height={52}
              style={{ flex: 1 }}
              onPress={() => {
                rememberSport(mover.sport);
                onClose();
                router.navigate('/record');
              }}
            />
          </View>
        </View>
      ) : null}
    </FrostSheet>
  );
}

