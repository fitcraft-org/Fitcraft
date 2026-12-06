import type { PlanPreview } from '@fitcraft/shared';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { ACCENT, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { FrostSheet } from '@/components/share/Sheets';
import { Skeleton, Text } from '@/components/ui';
import { useAcceptPlan, usePlanPreview } from '@/features/intelligence/queries';
import { errorMessage } from '@/lib/api';

export function planDay(localDate: string) {
  return new Date(`${localDate}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/**
 * "Plan my week": a suggestion built from the days and lengths you usually
 * move, shown first and saved only for the steps you keep. Nothing changes
 * until you accept.
 */
export function PlanSheet({ visible, onClose, insightId }: { visible: boolean; onClose: () => void; insightId?: string | null }) {
  const preview = usePlanPreview();
  const accept = useAcceptPlan();
  const [skip, setSkip] = useState<number[]>([]);
  const [opened, setOpened] = useState(false);
  // Every opening starts with all suggested steps kept (adjusted while rendering).
  if (visible !== opened) {
    setOpened(visible);
    if (visible) setSkip([]);
  }
  // Ask for a fresh suggestion each time the sheet opens.
  useEffect(() => {
    if (visible) preview.mutate({ insightId: insightId ?? undefined, kind: 'activity' });
  }, [visible, insightId]); // eslint-disable-line react-hooks/exhaustive-deps
  const data: PlanPreview | null = visible ? (preview.data ?? null) : null;

  const kept = data ? data.items.filter((_, i) => !skip.includes(i)) : [];
  const save = () =>
    accept.mutate(
      { sourceInsightId: insightId ?? null, items: kept },
      { onSuccess: onClose, onError: (e) => Alert.alert("Couldn't save your plan", errorMessage(e)) },
    );

  return (
    <FrostSheet
      visible={visible}
      onClose={onClose}
      title="Plan my week"
      footer={
        <NeuButton
          label={accept.isPending ? 'Saving…' : kept.length ? `Keep ${kept.length} ${kept.length === 1 ? 'step' : 'steps'}` : 'Nothing to keep'}
          icon="check"
          disabled={!kept.length || accept.isPending}
          onPress={save}
        />
      }
    >
      {preview.isError ? (
        <View accessibilityLiveRegion="polite" style={{ gap: 4 }}>
          <Text style={styles.body}>Couldn’t make a suggestion right now. Your plan is unchanged.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Try again" onPress={() => preview.mutate({ insightId: insightId ?? undefined, kind: 'activity' })} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: 12 }}>
            <Text style={{ fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: ACCENT.ink }}>Try again</Text>
          </Pressable>
        </View>
      ) : !data ? (
        <View style={{ gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityLiveRegion="polite">
            {/* Intelligence is working: its sparkles twinkle until the suggestion arrives. */}
            <AnimatedIcon preset="thinking" active size={20} color={TONE.calm.ink} />
            <Text style={[styles.body, { flex: 1 }]}>Looking at the days you usually move…</Text>
          </View>
          <View accessible accessibilityRole="progressbar" accessibilityLabel="Building a suggestion" style={{ gap: 18 }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Skeleton width={24} height={24} radius={12} />
                <View style={{ flex: 1, gap: 8 }}>
                  <Skeleton width="58%" height={15} />
                  <Skeleton width="34%" height={13} />
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : !data.items.length ? (
        <Text style={styles.body}>{data.basis || 'Not enough recorded sessions to suggest a week yet.'}</Text>
      ) : (
        <View style={{ gap: 14 }}>
          <Text style={styles.body}>{data.basis}</Text>
          <View>
            {data.items.map((item, i) => {
              const off = skip.includes(i);
              return (
                <Pressable
                  key={`${item.localDate}-${i}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: !off }}
                  accessibilityLabel={`${planDay(item.localDate)}: ${item.title}${item.minutes ? `, ${item.minutes} minutes` : ''}`}
                  onPress={() => setSkip((s) => (off ? s.filter((x) => x !== i) : [...s, i]))}
                  style={[styles.row, i ? styles.rule : null]}
                >
                  <View style={[styles.check, off ? null : { backgroundColor: ACCENT.ink, borderColor: ACCENT.ink }]}>{off ? null : <Icon name="check" size={14} color="#06121F" />}</View>
                  <View style={{ flex: 1, gap: 2, opacity: off ? 0.5 : 1 }}>
                    <Text style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: '#EEF3F9' }}>{item.title}</Text>
                    <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: '#8B97A8' }}>
                      {planDay(item.localDate)}
                      {item.minutes ? ` · ${item.minutes} min` : ''}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.body, { fontSize: 13, lineHeight: 18 }]}>A suggestion, not a prescription. Change or drop any step later.</Text>
        </View>
      )}
    </FrostSheet>
  );
}

const styles = StyleSheet.create({
  body: { fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: '#A9B6C6' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  rule: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.3)', alignItems: 'center', justifyContent: 'center' },
});
