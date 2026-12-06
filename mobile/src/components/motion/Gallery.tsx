import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { TONE } from '@/components/frost/Matte';
import { Text } from '@/components/ui';
import { useTheme, type Theme } from '@/theme';

import { AnimatedIcon } from './AnimatedIcon';
import { useMotionOff } from './hooks';
import { PRESETS, type AnimatedIconPreset } from './presets';

/**
 * Dev-only gallery of the animated icon presets. Not routed and not shipped
 * anywhere: to look at it, render `<MotionGallery />` from a scratch screen
 * for a moment. Tap a one-shot to replay it; tap a loop to start or stop it
 * (one loop at a time, as on a real screen). Each preset shows at 20, 28 and
 * 40 points in the colour it is meant to use.
 */

const ORDER: readonly AnimatedIconPreset[] = ['success', 'trophy', 'token', 'water', 'cheer', 'shutter', 'thinking', 'gps', 'sync', 'stopwatch', 'upload'];

const TITLE: Record<AnimatedIconPreset, string> = {
  success: 'Success tick',
  trophy: 'Trophy',
  token: 'Token shine',
  water: 'Water fill',
  thinking: 'AI thinking',
  gps: 'GPS searching',
  sync: 'Syncing',
  stopwatch: 'Stopwatch running',
  cheer: 'Cheer',
  upload: 'Uploading',
  shutter: 'Camera shutter',
};

const SIZES = [20, 28, 40] as const;

function colourOf(preset: AnimatedIconPreset, t: Theme): string {
  switch (preset) {
    case 'success':
    case 'trophy':
    case 'token':
      return TONE.reward.ink;
    case 'water':
    case 'upload':
      return TONE.action.ink;
    case 'thinking':
      return TONE.calm.ink;
    case 'gps':
    case 'stopwatch':
    case 'cheer':
      return TONE.move.ink;
    case 'sync':
      return t.colors.textMuted;
    case 'shutter':
      return t.colors.text;
  }
}

function Row({ preset, live, onToggle }: { preset: AnimatedIconPreset; live: AnimatedIconPreset | null; onToggle: (p: AnimatedIconPreset) => void }) {
  const t = useTheme();
  const spec = PRESETS[preset];
  const loop = spec.kind === 'loop';
  const [playKey, setPlayKey] = useState(0);
  const [level, setLevel] = useState(0.25);
  const active = live === preset;
  const action = loop ? (active ? 'Stop' : 'Start') : preset === 'water' ? 'Add water' : 'Play';

  const onPress = () => {
    if (loop) onToggle(preset);
    else if (preset === 'water') setLevel((l) => (l >= 1 ? 0.25 : Math.min(1, l + 0.25)));
    else setPlayKey((k) => k + 1);
  };

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${TITLE[preset]}, ${action}`}
      style={{ minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.colors.hairline }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, width: 124 }}>
        {SIZES.map((size) => (
          <AnimatedIcon key={size} preset={preset} size={size} color={colourOf(preset, t)} active={active} playKey={playKey} playOnMount={false} level={level} />
        ))}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong">{TITLE[preset]}</Text>
        <Text variant="small" tone="muted">
          {spec.timing}
        </Text>
      </View>
      <Text variant="smallStrong" tone="primary">
        {action}
      </Text>
    </Pressable>
  );
}

export default function MotionGallery() {
  const t = useTheme();
  const off = useMotionOff();
  const [live, setLive] = useState<AnimatedIconPreset | null>(null);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.colors.background }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: 48 }}>
      <Text variant="title">Animated icons</Text>
      <Text tone="muted" style={{ marginTop: 6, marginBottom: 16 }}>
        {off ? 'Reduce Motion is on, so every icon shows its final frame and stays still.' : 'Tap a row to play it. Live icons move until you stop them.'}
      </Text>
      {ORDER.map((p) => (
        <Row key={p} preset={p} live={live} onToggle={(next) => setLive((cur) => (cur === next ? null : next))} />
      ))}
    </ScrollView>
  );
}
