import type { SleepLog } from '@fitcraft/shared';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { NeuButton, NeuSegment } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { Text } from '@/components/ui';
import { useDeleteSleep, useLogSleep, useSleep } from '@/features/intelligence/queries';
import { useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';

const STEP = 15;
const MIN = 30;
const MAX = 16 * 60;

/** "7 h 30 min" */
export function sleepText(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function shiftDay(localDate: string, days: number) {
  const d = new Date(`${localDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dayName(localDate: string, today: string) {
  if (localDate === today) return 'Last night';
  if (localDate === shiftDay(today, -1)) return 'The night before';
  return new Date(`${localDate}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/**
 * Log a night's sleep by hand, and see the last week's nights with where each
 * came from (you or Health Connect). Nights are dated by the morning you woke.
 */
export function SleepSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { today } = useToday();
  const nights = useSleep(7);
  const log = useLogSleep();
  const del = useDeleteSleep();
  const [night, setNight] = useState<'last' | 'before'>('last');
  const [minutes, setMinutes] = useState(450);
  const localDate = night === 'last' ? today : shiftDay(today, -1);

  const save = () =>
    log.mutate(
      { localDate, minutes, source: 'manual' },
      {
        onSuccess: onClose,
        onError: (e) => Alert.alert("Couldn't save", errorMessage(e)),
      },
    );

  const list = (nights.data ?? []).slice(0, 7);

  return (
    <FrostSheet
      visible={visible}
      onClose={onClose}
      title="Log sleep"
      footer={<NeuButton label={log.isPending ? 'Saving…' : 'Save'} icon="check" disabled={log.isPending} onPress={save} />}
    >
      <View style={{ gap: 22 }}>
        <NeuSegment
          accessibilityLabel="Which night"
          options={[
            { key: 'last', label: 'Last night' },
            { key: 'before', label: 'The night before' },
          ]}
          value={night}
          onChange={setNight}
        />
        <View style={styles.stepper}>
          <NeuButton round={50} icon="minus" accessibilityLabel="15 minutes less" disabled={minutes <= MIN} onPress={() => setMinutes((m) => Math.max(MIN, m - STEP))} />
          <View style={{ alignItems: 'center', flex: 1 }} accessible accessibilityLabel={`${sleepText(minutes)} of sleep`}>
            <Text style={{ fontFamily: font.family.dot, fontSize: 40, lineHeight: 46, letterSpacing: -1, color: '#F4F8FC' }}>
              {Math.floor(minutes / 60)}
              <Text style={styles.unit}> h </Text>
              {String(minutes % 60).padStart(2, '0')}
              <Text style={styles.unit}> min</Text>
            </Text>
          </View>
          <NeuButton round={50} icon="plus" accessibilityLabel="15 minutes more" disabled={minutes >= MAX} onPress={() => setMinutes((m) => Math.min(MAX, m + STEP))} />
        </View>

        {list.length ? (
          <View>
            <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 16, lineHeight: 21, color: '#EEF3F9', marginBottom: 4 }}>
              Your last nights
            </Text>
            {list.map((n: SleepLog, i) => (
              <View key={n.id} style={[styles.row, i ? styles.rule : null]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: font.family.medium, fontSize: 15, lineHeight: 20, color: '#EEF3F9' }}>{dayName(n.localDate, today)}</Text>
                  <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: '#8B97A8' }}>{n.source === 'health_connect' ? 'Health Connect' : 'Logged by you'}</Text>
                </View>
                <Text style={{ fontFamily: font.family.metric, fontSize: 16, lineHeight: 20, color: '#EEF3F9' }}>{sleepText(n.minutes)}</Text>
                {n.source === 'manual' ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${dayName(n.localDate, today)}`} disabled={del.isPending} onPress={() => del.mutate(n.id)} style={{ width: 44, height: 44, marginRight: -12, alignItems: 'center', justifyContent: 'center', opacity: del.isPending ? 0.5 : 1 }}>
                    <Icon name="trash" size={17} color="#A9B6C6" />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : nights.isError ? (
          <Text accessibilityLiveRegion="polite" style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: '#A9B6C6' }}>
            Couldn’t load your earlier nights. You can still log one.
          </Text>
        ) : null}

        <Text style={{ fontFamily: font.family.regular, fontSize: 13, lineHeight: 19, color: '#A9B6C6' }}>
          Private to you. Intelligence reads sleep only while Sleep and water is on in its settings, and a week of logs can’t tell us about your health.
        </Text>
      </View>
    </FrostSheet>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  unit: { fontFamily: font.family.label, fontSize: 13, color: '#A9B6C6' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingVertical: 8, gap: 10 },
  rule: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
});
