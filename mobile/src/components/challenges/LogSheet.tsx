import type { MyChallenge } from '@fitcraft/shared';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { NeuButton } from '@/components/frost/Matte';
import { FrostSheet } from '@/components/share/Sheets';
import { Text } from '@/components/ui';
import { useLogChallenge } from '@/features/challenges/queries';
import { useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';

import { amount } from './look';
import { INK } from './Parts';

/**
 * Log a set, add a check-in or log a session. A set is one go: separate sets
 * never add together. Check-ins for body goals stay private.
 */
export function LogSheet({ visible, onClose, run }: { visible: boolean; onClose: () => void; run: MyChallenge }) {
  const { today } = useToday();
  const log = useLogChallenge(run.id);
  const rule = run.challenge.rule;
  const unit = run.challenge.unit;
  const kind = rule === 'best_set' ? 'set' : rule === 'reach_down' ? 'check_in' : 'session';
  const p = run.progress;
  const suggested = p.rule === 'best_set' ? (p.best ?? p.start ?? 1) : p.rule === 'reach_down' ? (p.latest ?? p.start) : 1;
  const [value, setValue] = useState(suggested);
  const [opened, setOpened] = useState(false);
  if (visible !== opened) {
    setOpened(visible);
    if (visible) setValue(suggested);
  }
  const step = unit === 'kg' || unit === 'percent' ? 0.1 : 1;
  const title = kind === 'set' ? 'Log a set' : kind === 'check_in' ? 'Add a check-in' : 'Log a session';
  const prompt = kind === 'set' ? `How many in one go${run.challenge.variation ? ` (${run.challenge.variation.toLowerCase()})` : ''}?` : kind === 'check_in' ? (unit === 'kg' ? 'Your weight today' : 'Your body fat today') : 'A session you did outside FitCraft';

  const save = () =>
    log.mutate(
      { kind, value: kind === 'session' ? 1 : Math.round(value * 10) / 10, localDate: today, source: 'manual' },
      { onSuccess: onClose, onError: (e) => Alert.alert("Couldn't save", errorMessage(e)) },
    );

  return (
    <FrostSheet visible={visible} onClose={onClose} title={title} footer={<NeuButton label={log.isPending ? 'Saving…' : 'Save'} icon="check" disabled={log.isPending} onPress={save} />}>
      <View style={{ gap: 16 }}>
        <Text style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 22, color: INK.body }}>{prompt}</Text>
        {kind !== 'session' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <NeuButton round={52} icon="minus" accessibilityLabel="Less" disabled={value <= step} onPress={() => setValue((v) => Math.max(step, Math.round((v - step) * 10) / 10))} />
            <View style={{ flex: 1, alignItems: 'center' }} accessible accessibilityLabel={amount(value, unit)}>
              <Text style={{ fontFamily: font.family.dot, fontSize: 52, lineHeight: 58, letterSpacing: -1.5, color: INK.hi, fontVariant: ['tabular-nums'] }}>{step < 1 ? value.toFixed(1) : value}</Text>
              <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{unit === 'percent' ? '%' : unit}</Text>
            </View>
            <NeuButton round={52} icon="plus" accessibilityLabel="More" onPress={() => setValue((v) => Math.round((v + step) * 10) / 10)} />
          </View>
        ) : null}
        <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>
          {kind === 'set'
            ? 'One set is one go. Separate sets never add together; your best set counts. Sets from GymCraft workouts are added for you.'
            : kind === 'check_in'
              ? 'Private to you. Only your progress toward the goal is ever shared, and only if you choose.'
              : 'Sessions you record in FitCraft count by themselves. Log one here only if you did it without recording.'}
        </Text>
      </View>
    </FrostSheet>
  );
}
