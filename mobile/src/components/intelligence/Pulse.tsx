import type { Pulse as PulseData, PulseState } from '@fitcraft/shared';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';

import { font } from '@fitcraft/ui-tokens';

import { AssistantOrb } from '@/components/assistant/AssistantOrb';
import { SoftRaised } from '@/components/frost/Soft';
import { TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Skeleton, Text } from '@/components/ui';

/**
 * The Intelligence Pulse on Profile ("Pulse line", the approved option B):
 * soft matte, a faint trace across the top that only beats when there is an
 * insight, ONE observation from real records, its meaning, ONE action, and
 * "Why this?" wherever there is evidence to explain.
 */

/** Shown when the Pulse can't be loaded: honest, and never an old claim presented as new. */
export const UNAVAILABLE_PULSE: PulseData = {
  id: null,
  state: 'UNAVAILABLE',
  category: null,
  ruleKey: null,
  title: 'Taking a moment',
  observation: 'Intelligence can’t refresh right now.',
  meaning: 'Old observations are never shown as new.',
  action: { label: 'Try again', type: 'OPEN_INTELLIGENCE', targetId: null },
  observedWindow: null,
  dataConfidence: 'LIMITED',
  updatedAt: new Date(0).toISOString(),
};

const explains = (s: PulseState) => s === 'INSIGHT_READY' || s === 'LIMITED_DATA';

export function Pulse({ pulse, onOpen, onAction }: { pulse: PulseData; onOpen: () => void; onAction: () => void }) {
  // The trace and the action arrow take lavender (calm, Intelligence) only when there is something to act on: an insight or a first step.
  const lit = (pulse.state === 'INSIGHT_READY' && !!pulse.category) || pulse.state === 'NEW_USER';
  const ink = lit ? TONE.calm.ink : '#8B97A8';
  const beat = pulse.state === 'INSIGHT_READY';
  const id = `trace-${pulse.state}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`FitCraft Intelligence, ${pulse.title}. ${pulse.observation}${pulse.meaning ? ` ${pulse.meaning}` : ''}. Opens Intelligence.`} onPress={onOpen}>
      <SoftRaised radius={28} style={{ overflow: 'hidden' }}>
        {/* Inset from the corners, fading out at both ends. */}
        <View style={{ marginHorizontal: 20, marginTop: 6 }}>
          <Svg width="100%" height={30} viewBox="0 0 300 30" preserveAspectRatio="none">
            <Defs>
              <SvgGradient id={id} x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={ink} stopOpacity={0} />
                <Stop offset="0.3" stopColor={ink} stopOpacity={beat ? 0.6 : 0.22} />
                <Stop offset="0.7" stopColor={ink} stopOpacity={beat ? 0.6 : 0.22} />
                <Stop offset="1" stopColor={ink} stopOpacity={0} />
              </SvgGradient>
            </Defs>
            <Path d={beat ? 'M0 18 H104 L113 18 L121 5 L131 27 L139 11 L145 18 H300' : 'M0 18 H300'} stroke={`url(#${id})`} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </Svg>
        </View>
        <View style={{ paddingHorizontal: 20, paddingBottom: 20, marginTop: -2, gap: 8 }}>
          <View style={styles.markRow}>
            <AssistantOrb size={20} halo={false} />
            <Text numberOfLines={1} style={[styles.eyebrow, { flex: 1 }]}>
              Intelligence · {pulse.title}
            </Text>
          </View>
          <Text style={styles.obs}>{pulse.observation}</Text>
          {pulse.meaning ? <Text style={styles.meaning}>{pulse.meaning}</Text> : null}
          <View style={styles.actions}>
            {explains(pulse.state) ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Why am I seeing this?" onPress={onOpen} hitSlop={8} style={styles.why}>
                <Icon name="info" size={15} color="#8B97A8" />
                <Text style={{ fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: '#A9B6C6' }}>Why this?</Text>
              </Pressable>
            ) : (
              <View />
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={pulse.action.label} onPress={onAction} hitSlop={4} style={({ pressed }) => ({ flexShrink: 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
              <SoftRaised radius={22} style={styles.pill}>
                <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>{pulse.action.label}</Text>
                <Icon name="arrowRight" size={15} color={lit ? ink : '#EEF3F9'} />
              </SoftRaised>
            </Pressable>
          </View>
        </View>
      </SoftRaised>
    </Pressable>
  );
}

export function PulseSkeleton() {
  return <Skeleton height={190} radius={28} />;
}

const styles = StyleSheet.create({
  markRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: { fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: '#A9B6C6' },
  obs: { fontFamily: font.family.semibold, fontSize: 19, lineHeight: 26, letterSpacing: -0.2, color: '#F4F8FC' },
  meaning: { fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: '#A9B6C6' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginTop: 4 },
  pill: { height: 44, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 9 },
  why: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44 },
});
