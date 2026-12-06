import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { Icon, type IconName } from '@/components/Icon';
import { Button, Enter, InlineMessage, Text } from '@/components/ui';
import { Hairline, Tag, Well, useVaultType } from '@/components/vault/VaultUi';
import { useTheme } from '@/theme';

const LEVELS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'watch', title: 'Device', body: 'Measured by a watch, band, strap or gym machine (via Apple Health, Health Connect or Bluetooth). The strongest proof.' },
  { icon: 'navigation', title: 'Phone GPS', body: 'Recorded live with FitCraft, route checked for jumps and impossible speeds.' },
  { icon: 'dumbbell', title: 'In-app session', body: 'A guided GymCraft or YogaCraft session, or a timed live workout, completed in the app without a sensor.' },
  { icon: 'edit', title: 'Self-reported', body: 'Typed in by hand. Always shown as self-reported and never used for rewards.' },
];

const CHECKS = [
  'Speed that no one could sustain for the sport',
  'Heart rate outside human limits, or that does not match the pace',
  'The same workout arriving twice from two sources',
  'Device workouts with no device data at all',
];

export default function ProofOfMovement() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  return (
    <FrostPage title="Proof of Movement" fallback="/settings" contentStyle={{ gap: 34 }}>
      <Enter>
        <View style={{ gap: 12, paddingHorizontal: 2 }}>
          <Tag icon="check" label="Live: trust levels and checks" />
          <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: INK.title }}>
            Proof of Movement
          </Text>
          <Text style={[type.body, { fontSize: 16, lineHeight: 24 }]}>
            Every activity gets a trust level from where it was measured, and is checked for anything physically implausible. A flagged activity stays on your
            profile; it just doesn&apos;t count towards rewards until reviewed.
          </Text>
        </View>
      </Enter>
      <Enter index={1}>
        <Section title="Trust levels, strongest first" style={{ gap: 6 }}>
          <View>
            {LEVELS.map((p, i) => (
              <View key={p.title}>
                {i ? <Hairline inset={56} /> : null}
                <View style={{ flexDirection: 'row', gap: 14, paddingVertical: 16, alignItems: 'flex-start' }}>
                  <Well icon={p.icon} tone={i === 0 ? 'move' : undefined} size={42} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={type.rowTitle}>{p.title}</Text>
                    <Text style={type.body}>{p.body}</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        </Section>
      </Enter>
      <Enter index={2}>
        <Section title="What the checks look for">
          {CHECKS.map((c) => (
            <View key={c} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
              <View style={{ paddingTop: 3 }}>
                <Icon name="check" size={16} color={INK.muted} />
              </View>
              <Text style={[type.body, { flex: 1 }]}>{c}</Text>
            </View>
          ))}
        </Section>
      </Enter>
      <Enter index={3}>
        <View style={{ gap: 16 }}>
          <Button label="Connect a device" icon="watch" size="lg" onPress={() => router.push('/devices')} />
          <InlineMessage tone="info" text="Rewards are not live yet. No tokens, credits or prizes exist today, and you never need a wallet to use FitCraft." />
        </View>
      </Enter>
    </FrostPage>
  );
}
