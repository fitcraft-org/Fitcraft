import type { Moment, Pulse as PulseData } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Section } from '@/components/activity/Parts';
import { runIntelAction } from '@/components/intelligence/actions';
import { Pulse } from '@/components/intelligence/Pulse';
import { SleepSheet } from '@/components/intelligence/SleepSheet';
import { health } from '@/features/devices/health';
import { intelKeys, logIntelEvent } from '@/features/intelligence/queries';
import { api } from '@/lib/api';

import { MomentsSheet } from './MomentsSheet';

// ---------------------------------------------------------------- Health Connect sleep

/** Pulls last week's nights from Health Connect (Android) at most every 30 minutes. */
let sleepSyncedAt = 0;
function useHealthSleepSync() {
  const qc = useQueryClient();
  useEffect(() => {
    if (!health.sleep || Date.now() - sleepSyncedAt < 30 * 60_000) return;
    sleepSyncedAt = Date.now();
    void (async () => {
      if ((await health.availability()) !== 'available') return;
      const since = new Date();
      since.setDate(since.getDate() - 7);
      const nights = await health.sleep!(since);
      for (const n of nights) await api.post('/sleep', { ...n, source: 'health_connect' }).catch(() => undefined);
      if (nights.length) void qc.invalidateQueries({ queryKey: intelKeys.sleepAll });
    })();
  }, [qc]);
}

/**
 * Keeps last week's sleep from Health Connect in step while you look at your
 * own profile (the Pulse reads it). Draws nothing.
 */
export function HealthSleepSync() {
  useHealthSleepSync();
  return null;
}

// ---------------------------------------------------------------- Moments

function Shot({ m, label, style }: { m: Moment; label: string; style: object }) {
  const router = useRouter();
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={label} onPress={() => router.push(`/post/${m.postId}`)} style={({ pressed }) => [styles.shot, style, { opacity: pressed ? 0.88 : 1 }]}>
      <Image source={{ uri: m.mediaUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={m.postId} />
    </Pressable>
  );
}

/**
 * Moments: the member's chosen photos (their newest photos until they choose),
 * only when there are some. The layout follows the count, so there is never an
 * empty square: one wide photo, two side by side, or one large photo with the
 * rest beside it. Visitors see only moments from posts they may see.
 */
export function MyMoments({ moments, self, onViewAll }: { moments: Moment[]; self: boolean; onViewAll: () => void }) {
  const [choosing, setChoosing] = useState(false);
  if (!moments.length) return null;
  const list = moments.slice(0, 5);
  const [big, ...rest] = list;
  const label = (i: number) => (i === 0 ? 'Featured moment. Opens the post' : `Moment ${i + 1}. Opens the post`);
  return (
    <Section
      title={self ? 'Your moments' : 'Moments'}
      action={self ? 'Edit' : 'View posts'}
      onAction={self ? () => setChoosing(true) : onViewAll}
    >
      {list.length === 1 ? (
        <Shot m={big!} label={label(0)} style={{ width: '100%', aspectRatio: 1.6 }} />
      ) : list.length === 2 ? (
        <View style={styles.row}>
          {list.map((m, i) => (
            <Shot key={m.postId} m={m} label={label(i)} style={{ flex: 1, aspectRatio: 1 }} />
          ))}
        </View>
      ) : (
        <View style={styles.row}>
          <Shot m={big!} label={label(0)} style={{ flex: 1, aspectRatio: 1 }} />
          <View style={{ flex: 1, gap: 8 }}>
            {rest.length === 2 ? (
              rest.map((m, i) => <Shot key={m.postId} m={m} label={label(i + 1)} style={{ flex: 1 }} />)
            ) : (
              <>
                <View style={[styles.row, { flex: 1 }]}>
                  {rest.slice(0, rest.length === 3 ? 1 : 2).map((m, i) => (
                    <Shot key={m.postId} m={m} label={label(i + 1)} style={{ flex: 1 }} />
                  ))}
                </View>
                <View style={[styles.row, { flex: 1 }]}>
                  {rest.slice(rest.length === 3 ? 1 : 2).map((m, i) => (
                    <Shot key={m.postId} m={m} label={label(i + (rest.length === 3 ? 2 : 3))} style={{ flex: 1 }} />
                  ))}
                </View>
              </>
            )}
          </View>
        </View>
      )}
      {self ? <MomentsSheet visible={choosing} onClose={() => setChoosing(false)} current={moments.map((m) => m.postId)} /> : null}
    </Section>
  );
}

// ---------------------------------------------------------------- Pulse

/** The Intelligence Pulse on your own profile: one observation, one action. The caller has loaded it. */
export function ProfilePulse({ pulse, onRetry, onRecords }: { pulse: PulseData; onRetry: () => void; onRecords: () => void }) {
  const router = useRouter();
  const [sleepOpen, setSleepOpen] = useState(false);
  const id = pulse.id ?? null;
  useEffect(() => {
    if (pulse.state !== 'UNAVAILABLE') logIntelEvent('pulse_view', id);
  }, [id, pulse.state]);

  return (
    <View>
      <Pulse
        pulse={pulse}
        onOpen={() => {
          if (pulse.state === 'UNAVAILABLE') return onRetry();
          logIntelEvent('pulse_open', id);
          router.push(id ? { pathname: '/intelligence', params: { insight: id } } : '/intelligence');
        }}
        onAction={() => {
          if (pulse.state === 'UNAVAILABLE') return onRetry();
          logIntelEvent('action', id);
          runIntelAction(router, pulse.action, { insightId: id, ruleKey: pulse.ruleKey, onLogSleep: () => setSleepOpen(true), onRecords });
        }}
      />
      <SleepSheet visible={sleepOpen} onClose={() => setSleepOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  shot: { borderRadius: 18, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.05)' },
});
