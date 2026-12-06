import { useRouter } from 'expo-router';
import { Alert, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { useOutboxItems } from '@/features/record/useOutbox';
import { outbox } from '@/lib/outbox';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

import { TONE } from './frost/Matte';
import { Icon } from './Icon';
import { AnimatedIcon } from './motion';
import { PressableScale, Text } from './ui';

/**
 * Shows activities stored on the phone that the server has not confirmed yet.
 * Never claims "synced" before the server responds.
 */
export function OutboxBanner() {
  const t = useTheme();
  const router = useRouter();
  const now = useNow(15_000);
  const items = useOutboxItems().filter((i) => i.state !== 'done' || i.createdAt > now - 60_000);
  if (items.length === 0) return null;
  return (
    <View style={{ gap: t.space[2] }}>
      {items.map((i) => {
        const done = i.state === 'done';
        const failed = i.state === 'failed';
        const action =
          done && i.serverId
            ? { label: 'View', onPress: () => router.push(`/activity/${i.serverId}`) }
            : !done
              ? {
                  label: failed ? 'Options' : 'Retry',
                  onPress: () =>
                    failed
                      ? Alert.alert('Upload failed', i.lastError ?? 'The server rejected this activity.', [
                          { text: 'Keep', style: 'cancel' },
                          { text: 'Try again', onPress: () => outbox.retry(i.id) },
                          { text: 'Discard', style: 'destructive', onPress: () => outbox.discard(i.id) },
                        ])
                      : outbox.retry(i.id),
                }
              : null;
        return (
          <Animated.View
            key={i.id}
            entering={FadeIn.duration(220)}
            exiting={FadeOut.duration(200)}
            layout={LinearTransition}
            style={[styles.row, { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }]}
          >
            <View style={[styles.icon, { backgroundColor: t.colors.surfaceRaised }]}>
              {done ? (
                <Icon name="check" size={18} color={t.colors.textMuted} strokeWidth={2.6} />
              ) : failed ? (
                <Icon name="alert" size={18} color={t.colors.danger} />
              ) : i.attempts > 0 ? (
                <Icon name="upload" size={18} color={t.colors.textMuted} />
              ) : (
                // Uploading: the arrow floats up and back until the server confirms (still with Reduce Motion).
                <AnimatedIcon preset="upload" active size={18} color={TONE.action.ink} accessibilityLabel="Uploading" />
              )}
            </View>
            <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
              <Text variant="smallStrong" numberOfLines={1}>
                {i.label}
              </Text>
              <Text variant="caption" tone={failed ? 'danger' : 'subtle'} numberOfLines={2}>
                {done
                  ? 'Uploaded'
                  : failed
                    ? `Upload failed: ${i.lastError ?? 'unknown error'}`
                    : i.attempts > 0
                      ? `Saved on phone — will retry upload${i.lastError ? ` (${i.lastError})` : ''}`
                      : 'Saved on phone — uploading…'}
              </Text>
            </View>
            {action ? (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={action.label}
                haptic="selection"
                scaleTo={0.92}
                hitSlop={6}
                onPress={action.onPress}
                style={[styles.pill, { backgroundColor: t.colors.surfaceRaised, borderColor: t.colors.hairline }]}
              >
                <Text variant="caption" style={{ fontFamily: t.font.family.semibold, color: t.colors.text }}>
                  {action.label}
                </Text>
              </PressableScale>
            ) : null}
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 12, paddingRight: 12, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  pill: { height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
});
