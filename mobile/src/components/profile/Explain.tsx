import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

/** Plain-words meaning of every number the profile and Progress show. */
export const EXPLAIN: Record<string, { title: string; body: string }> = {
  orbit: { title: 'Your Orbit', body: 'Each dot is one day from the last 12 weeks. A lit dot means you moved that day. Today is the glowing dot at the top, and the ring fills clockwise.' },
  week: { title: 'This week', body: 'The last 7 days, one dot per day. Your usual week is your average over the 4 weeks before.' },
  momentum: { title: 'Momentum', body: 'Your moving minutes in the last 4 weeks, compared with the 4 weeks before. Up means you are doing more; down after a busy month is normal.' },
  record: { title: 'New record', body: 'Your fastest time or longest distance so far, and how much better it is than your best before it.' },
  rhythm: { title: 'Rhythm', body: 'The hour of the day you start sessions most often, over the last 90 days. Keeping a regular time makes habits easier.' },
  mix: { title: 'Sport mix', body: 'How your moving time splits between sports over the last 30 days.' },
  goal: { title: 'Daily goal', body: 'How many of the last 84 days reached the daily minutes you chose. You can change the goal in Settings.' },
  lifetime: { title: 'Lifetime', body: 'Everything you have recorded since you started: distance, hours and sessions.' },
  fuel: { title: 'Fuel', body: 'Days you logged food this week. Only you see this.' },
  versus: { title: 'You and them', body: 'Your sessions, minutes and distance next to theirs over the same 28 days. It counts only what they share with you.' },
  since: { title: 'Since you started', body: 'Your first 4 weeks on FitCraft compared with your last 4 weeks.' },
  best: { title: 'Your best this month', body: 'The newest personal record you set in the last 30 days.' },
  next: { title: 'A good next step', body: 'A suggestion from your recent training load. It is general guidance, not medical advice.' },
  load: { title: 'Training load', body: 'Your last 7 days compared with your usual week. Around 1.0 is steady. Much higher means you are building fast, so add easy days.' },
};

/** A small sheet with one plain sentence about a number. */
export function ExplainSheet({ topic, onClose }: { topic: string | null; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const e = topic ? EXPLAIN[topic] : null;
  return (
    <Modal visible={!!e} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
      {e ? (
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
          <GlassCard radius={30} style={{ padding: 22, gap: 10 }}>
            <Text accessibilityRole="header" style={{ fontSize: 18, lineHeight: 24, fontFamily: t.font.family.semibold, color: '#F4F8FC' }}>
              {e.title}
            </Text>
            <Text style={{ fontSize: 16, lineHeight: 24, fontFamily: t.font.family.regular, color: '#D6DEE8' }}>{e.body}</Text>
            <NeuButton label="Got it" onPress={onClose} style={{ marginTop: 8 }} />
          </GlassCard>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(3,6,10,0.6)' },
  sheet: { position: 'absolute', left: 14, right: 14, bottom: 0 },
});
