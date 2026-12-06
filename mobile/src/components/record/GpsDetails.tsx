import { useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { Icon, type IconName } from '@/components/Icon';
import type { MapStatus } from '@/components/map/StreetMap';
import { Sheet, Text } from '@/components/ui';
import { onRecEvent } from '@/features/record/diagnostics';
import { getRecordingDiagnostics, openAppSettings, type RecordingDiagnostics } from '@/features/record/engine';
import { useTheme } from '@/theme';

import { Hairline, QuietAction } from './Parts';

const MODE: Record<RecordingDiagnostics['mode'], string> = {
  background: 'Background: keeps going when the screen is locked',
  foreground: 'App open only: stops when FitCraft is not on screen',
  both: 'Background and a backup GPS watch',
  none: 'Not running',
};

function permissionWords(fg: string, bg: string): string {
  if (fg !== 'granted') return fg === 'denied' ? 'Not allowed' : 'Not asked yet';
  return bg === 'granted' ? 'Allowed all the time' : 'Allowed while using the app';
}

function time(at: number) {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

/** One fact: what it is, and its value in plain words. A problem says so with an icon, never colour alone. */
function Fact({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${label}: ${value}${warn ? '. Needs attention' : ''}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 9 }}>
      <Text style={{ width: 118, fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.meta }}>{label}</Text>
      <View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
        {warn ? (
          <View style={{ marginTop: 2 }}>
            <Icon name="alert" size={15} color={t.colors.warning} />
          </View>
        ) : null}
        <Text style={{ flex: 1, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: warn ? t.colors.warning : INK.title }}>{value}</Text>
      </View>
    </View>
  );
}

/**
 * "GPS details": how the recording gets its location right now, in plain
 * words, small enough to screenshot in one go. It refreshes every 2 seconds
 * while open and lists the engine's last steps (start, mode, first fix, backup
 * GPS, errors), so one phone test shows what is going on.
 */
export function GpsDetails({ visible, onClose, mapStatus, mapProblem }: { visible: boolean; onClose: () => void; mapStatus: MapStatus | null; mapProblem: string | null }) {
  const t = useTheme();
  const [d, setD] = useState<RecordingDiagnostics | null>(null);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    const load = () =>
      void getRecordingDiagnostics()
        .then((x) => {
          if (alive) setD(x);
        })
        .catch(() => undefined);
    load();
    const id = setInterval(load, 2000);
    const off = onRecEvent(load);
    return () => {
      alive = false;
      clearInterval(id);
      off();
    };
  }, [visible]);

  const facts: { label: string; value: string; warn?: boolean }[] = d
    ? [
        { label: 'Location source', value: MODE[d.mode], warn: d.mode === 'none' || d.mode === 'foreground' },
        { label: 'Permission', value: permissionWords(d.foreground, d.background), warn: d.foreground !== 'granted' },
        { label: 'Precision', value: d.precise == null ? 'Not reported on this device' : d.precise ? 'Precise' : 'Approximate only: routes will be rough', warn: d.precise === false },
        { label: 'Phone location', value: d.services == null ? 'Unknown' : d.services ? 'On' : 'Off', warn: d.services === false },
        ...(Platform.OS === 'android' && (d.gpsProvider != null || d.networkProvider != null)
          ? [{ label: 'Providers', value: `GPS ${d.gpsProvider ? 'on' : 'off'} · network ${d.networkProvider ? 'on' : 'off'}`, warn: d.gpsProvider === false }]
          : []),
        {
          label: 'Background task',
          value: d.taskRunning == null ? 'Not available here' : d.taskRunning ? `Running${d.taskDefined ? '' : ' (not defined yet)'}` : 'Not running',
          warn: d.taskRunning === false && d.mode !== 'foreground',
        },
        { label: 'Fixes saved', value: d.points.toLocaleString() },
        {
          label: 'Last fix',
          value: d.lastFixAgoS == null ? 'None yet' : `${d.lastFixAgoS} s ago${d.lastAccuracyM != null ? ` · ±${d.lastAccuracyM} m` : ''}`,
          warn: d.lastFixAgoS == null || d.lastFixAgoS > 15,
        },
        {
          label: 'Map',
          value: mapStatus === 'ready' ? (mapProblem ? `Loaded, but ${mapProblem.charAt(0).toLowerCase()}${mapProblem.slice(1)}` : 'Loaded') : mapStatus === 'failed' ? `Couldn't load: ${mapProblem ?? 'no reason given'}` : mapStatus === 'loading' ? 'Loading' : 'Waiting for your first fix',
          warn: mapStatus === 'failed' || !!mapProblem,
        },
      ]
    : [];

  return (
    <Sheet visible={visible} onClose={onClose} title="GPS details">
      <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 14, paddingBottom: 4 }} showsVerticalScrollIndicator={false}>
        <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.muted }}>
          If recording isn&apos;t working, take a screenshot of this and send it to FitCraft support.
        </Text>
        {d ? (
          <View>
            {facts.map((f, i) => (
              <View key={f.label}>
                {i ? <Hairline /> : null}
                <Fact {...f} />
              </View>
            ))}
          </View>
        ) : (
          <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta }}>Checking…</Text>
        )}
        {d?.events.length ? (
          <View style={{ gap: 6 }}>
            <Text accessibilityRole="header" style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.semibold, color: INK.title }}>
              Recent steps
            </Text>
            {d.events.slice(0, 8).map((e) => (
              <View key={`${e.at}-${e.text}`} style={{ flexDirection: 'row', gap: 10 }}>
                <Text style={{ width: 62, fontSize: 12.5, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.faint, fontVariant: ['tabular-nums'] }}>{time(e.at)}</Text>
                <View style={{ marginTop: 2 }}>
                  <Icon name={(e.warn ? 'alert' : 'check') as IconName} size={13} color={e.warn ? t.colors.warning : INK.meta} />
                </View>
                <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, fontFamily: t.font.family.regular, color: e.warn ? INK.title : INK.muted }}>{e.text}</Text>
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <QuietAction label="Location settings" onPress={openAppSettings} />
          <QuietAction label="Close" onPress={onClose} />
        </View>
      </ScrollView>
    </Sheet>
  );
}
