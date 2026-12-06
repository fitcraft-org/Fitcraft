import { bodyMetricsSchema, type BodyMetricsInput } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { View } from 'react-native';

import { FrostPage } from '@/components/frost/FrostPage';
import { TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Button, ChipGroup, Enter, InlineMessage, Text, TextField } from '@/components/ui';
import { Well, useVaultType } from '@/components/vault/VaultUi';
import { useMeData, useUpdateBodyMetrics } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { serverFieldErrors, zodFieldErrors } from '@/lib/forms';

type Sex = NonNullable<BodyMetricsInput['sex']>;

const SEX_OPTIONS: { value: Sex; label: string }[] = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];

const WHY: { icon: IconName; text: string }[] = [
  { icon: 'flame', text: 'Weight, height, age and sex improve activity energy estimates.' },
  { icon: 'heartbeat', text: 'Max heart rate sets your heart-rate zones.' },
  { icon: 'info', text: 'Without them, FitCraft shows fewer estimates rather than guessing.' },
];

const num = (s: string): number | undefined => {
  const n = Number(s.replace(',', '.'));
  return s.trim() && Number.isFinite(n) ? n : undefined;
};

export default function BodyMetrics() {
  const type = useVaultType();
  const router = useRouter();
  const me = useMeData();
  const update = useUpdateBodyMetrics();
  const imperial = me.units === 'imperial';
  const [sex, setSex] = useState<Sex | null>((me.health.sex as Sex | null) ?? null);
  const [height, setHeight] = useState(me.health.heightCm ? String(me.health.heightCm) : '');
  const [weight, setWeight] = useState(
    me.health.weightKg != null
      ? String(imperial ? Math.round((me.health.weightKg / 0.45359237) * 10) / 10 : me.health.weightKg)
      : '',
  );
  const [maxHr, setMaxHr] = useState(me.health.maxHeartRate ? String(me.health.maxHeartRate) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = () => {
    const w = num(weight);
    const parsed = bodyMetricsSchema.safeParse({
      sex: sex ?? undefined,
      heightCm: num(height),
      weightKg: w != null ? (imperial ? Math.round(w * 0.45359237 * 10) / 10 : w) : undefined,
      maxHeartRate: num(maxHr) != null ? Math.round(num(maxHr)!) : undefined,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    update.mutate(parsed.data, { onSuccess: () => router.back(), onError: (e) => setErrors(serverFieldErrors(e)) });
  };

  return (
    <FrostPage title="Body metrics" fallback="/settings" keyboard footer={<Button label={update.isPending ? 'Saving…' : 'Save'} size="lg" loading={update.isPending} onPress={save} />} contentStyle={{ gap: 28 }}>
      <Enter>
        {/* The promise first, then what each number is for, as three short lines. */}
        <View style={{ gap: 16 }}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Well icon="lock" tone="calm" />
            <View style={{ flex: 1, gap: 2 }}>
              <Text accessibilityRole="header" style={type.pageTitle}>
                Optional and private
              </Text>
              <Text style={type.meta}>You can leave any field blank.</Text>
            </View>
          </View>
          <View style={{ gap: 10, paddingHorizontal: 2 }}>
            {WHY.map((w) => (
              <View key={w.text} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                <View style={{ paddingTop: 3 }}>
                  <Icon name={w.icon} size={16} color={TONE.calm.ink} />
                </View>
                <Text style={[type.body, { flex: 1 }]}>{w.text}</Text>
              </View>
            ))}
          </View>
        </View>
      </Enter>
      <Enter index={1}>
        <ChipGroup label="Sex (for energy formulas)" options={SEX_OPTIONS} value={sex} onChange={setSex} />
      </Enter>
      <Enter index={2}>
        <View style={{ gap: 18 }}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <TextField label="Height (cm)" value={height} onChangeText={setHeight} keyboardType="decimal-pad" error={errors.heightCm} containerStyle={{ flex: 1 }} />
            <TextField label={`Weight (${imperial ? 'lb' : 'kg'})`} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" error={errors.weightKg} containerStyle={{ flex: 1 }} />
          </View>
          <Text style={[type.meta, { marginTop: -8 }]}>For privacy your current weight isn&apos;t shown back here. Enter it to update.</Text>
          <TextField label="Max heart rate (bpm)" value={maxHr} onChangeText={setMaxHr} keyboardType="number-pad" error={errors.maxHeartRate} helper="Only if you know it from a test or a device." />
        </View>
      </Enter>
      {update.isError && !Object.keys(errors).length ? <InlineMessage text={errorMessage(update.error)} /> : null}
    </FrostPage>
  );
}
