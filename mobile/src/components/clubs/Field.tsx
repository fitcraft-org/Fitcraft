import { useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/challenges/Parts';
import { NeuButton } from '@/components/frost/Matte';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Text } from '@/components/ui';

import { clubStyles } from './Parts';

const web = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

/** A labelled text field cut into the surface. */
export function Field({ label, value, onChange, placeholder, multiline, max, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; max: number; hint?: string }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={clubStyles.field}>{label}</Text>
        {value.length > max * 0.7 ? <Text style={[clubStyles.meta, { fontVariant: ['tabular-nums'] }]}>{max - value.length}</Text> : null}
      </View>
      <SoftWell radius={18} style={{ paddingHorizontal: 14, paddingVertical: multiline ? 10 : 0 }}>
        <TextInput
          value={value}
          onChangeText={(v) => onChange(v.slice(0, max))}
          placeholder={placeholder}
          placeholderTextColor={INK.subtle}
          multiline={multiline}
          accessibilityLabel={label}
          style={[styles.input, multiline ? { minHeight: 84, textAlignVertical: 'top', paddingTop: 4 } : { height: 50 }, web]}
        />
      </SoftWell>
      {hint ? <Text style={clubStyles.small}>{hint}</Text> : null}
    </View>
  );
}

/** One choice from a few: the chosen chip rises, the rest stay cut in. */
export function Choice<T extends string | number>({ options, value, onChange, label }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={clubStyles.field}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((o) => {
          const on = o.key === value;
          const inner = <Text style={{ fontFamily: on ? font.family.semibold : font.family.regular, fontSize: 14.5, lineHeight: 19, color: on ? INK.hi : INK.muted }}>{o.label}</Text>;
          return (
            <Pressable key={String(o.key)} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o.key)}>
              {on ? (
                <SoftRaised radius={22} style={styles.chip}>
                  {inner}
                </SoftRaised>
              ) : (
                <SoftWell radius={22} style={styles.chip}>
                  {inner}
                </SoftWell>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A number with − and +, editable by typing. */
export function Stepper({ label, value, onChange, step = 1, min = 0, max = 100_000, decimals = 0, unit }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; decimals?: number; unit?: string }) {
  const [text, setText] = useState<string | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v * 10 ** decimals) / 10 ** decimals));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <NeuButton round={44} icon="minus" accessibilityLabel={`Less ${label}`} disabled={value <= min} onPress={() => onChange(clamp(value - step))} />
      <SoftWell radius={22} style={styles.numWell}>
        <TextInput
          value={text ?? String(value)}
          onChangeText={setText}
          onBlur={() => {
            const n = Number((text ?? '').replace(',', '.'));
            if (text != null && Number.isFinite(n)) onChange(clamp(n));
            setText(null);
          }}
          keyboardType="decimal-pad"
          accessibilityLabel={label}
          style={[styles.numInput, web]}
        />
        {unit ? <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{unit}</Text> : null}
      </SoftWell>
      <NeuButton round={44} icon="plus" accessibilityLabel={`More ${label}`} disabled={value >= max} onPress={() => onChange(clamp(value + step))} />
    </View>
  );
}

const styles = StyleSheet.create({
  numWell: { flex: 1, height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12 },
  numInput: { position: 'relative', zIndex: 1, minWidth: 60, textAlign: 'center', fontFamily: font.family.metric, fontSize: 22, color: '#F4F8FC' },
  input: { position: 'relative', zIndex: 1, fontFamily: font.family.regular, fontSize: 16, lineHeight: 22, color: INK.hi },
  chip: { height: 44, minWidth: 52, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
});
