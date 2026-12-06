import { addDays, createActivitySchema, DISTANCE_SPORTS, type Sport, type Visibility } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { EffortPicker } from '@/components/EffortPicker';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Hairline } from '@/components/record/Parts';
import { SportPicker } from '@/components/SportPicker';
import { VisibilityPicker } from '@/components/VisibilityPicker';
import { ChipGroup, InlineMessage, PressableScale, Text, TextField } from '@/components/ui';
import { useCreateActivity } from '@/features/activities/queries';
import { useToday, useUnits } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { defaultActivityTitle, formatLocalDate, sportLabel } from '@/lib/format';
import { serverFieldErrors, zodFieldErrors } from '@/lib/forms';
import { useIdempotencyKey } from '@/lib/idempotency';
import { recentSports, SPORT_ICON } from '@/lib/sports';
import { isoWithOffset } from '@/lib/time';
import { useTheme } from '@/theme';


/** Build a Date for a local calendar date + HH:MM on this device. */
function localDateTime(date: string, hhmm: string): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(y ?? 1970, (mo ?? 1) - 1, d ?? 1, h, min, 0);
}

export default function ManualActivity() {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const { today, timeZone } = useToday();
  const create = useCreateActivity();
  const key = useIdempotencyKey();

  const [sport, setSport] = useState<Sport>(() => recentSports()[0] ?? 'gym');
  const [picker, setPicker] = useState(false);
  const [date, setDate] = useState(today);
  const now = new Date();
  const [time, setTime] = useState(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('30');
  const [distance, setDistance] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('followers');
  const [effort, setEffort] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const dateOptions = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(today, -i)).map((d, i) => ({ value: d, label: i === 0 ? 'Today' : i === 1 ? 'Yesterday' : formatLocalDate(d) })),
    [today],
  );

  const submit = () => {
    const start = localDateTime(date, time);
    const errs: Record<string, string> = {};
    if (!start) errs.startedAt = 'Use 24-hour time, e.g. 07:30';
    else if (start.getTime() > Date.now()) errs.startedAt = 'Start time cannot be in the future';
    const elapsed = (Number(hours) || 0) * 3600 + (Number(minutes) || 0) * 60;
    if (elapsed < 60) errs.elapsedSeconds = 'Enter how long it lasted (at least 1 minute)';
    const distNum = distance ? Number(distance.replace(',', '.')) : undefined;
    if (distance && (distNum == null || !Number.isFinite(distNum) || distNum < 0)) errs.distanceMeters = 'Enter a valid distance';
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    const meters = distNum != null ? distNum * (units === 'imperial' ? 1609.344 : 1000) : undefined;
    const parsed = createActivitySchema.safeParse({
      idempotencyKey: key.get(),
      sport,
      source: 'manual',
      title: title.trim() || defaultActivityTitle(sport, start!.getHours()),
      description: description.trim() || undefined,
      startedAt: isoWithOffset(start!),
      timeZone,
      elapsedSeconds: elapsed,
      distanceMeters: meters,
      visibility,
      hideMap: false,
      perceivedEffort: effort ?? undefined,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: (a) => {
        key.reset();
        router.replace(`/activity/${a.id}`);
      },
      onError: (e) => setErrors(serverFieldErrors(e)),
    });
  };

  return (
    <FrostPage
      title="Log manually"
      titleIcon="edit"
      fallback="/record"
      keyboard
      footer={<NeuButton label={create.isPending ? 'Saving…' : 'Save activity'} icon="check" wellIcon height={56} disabled={create.isPending} onPress={submit} />}
    >
      <View style={{ gap: 8, paddingTop: 4 }}>
        <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.3, fontFamily: t.font.family.semibold, color: INK.title }}>
          Log a past activity
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ marginTop: 3 }}>
            <Icon name="edit" size={16} color={INK.meta} />
          </View>
          <Text style={{ flex: 1, fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.muted }}>
            Entered by hand, so it is always labelled self-reported and never shown as GPS-recorded or verified.
          </Text>
        </View>
      </View>
      <Section title="Sport" style={styles.group}>
        <View>
          <Hairline />
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Sport: ${sportLabel(sport)}. Change`}
            haptic="selection"
            scaleTo={0.985}
            onPress={() => setPicker(true)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 }}
          >
            <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.move.soft }}>
              <Icon name={SPORT_ICON[sport]} size={20} color={TONE.move.ink} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>{sportLabel(sport)}</Text>
              <Text style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.meta }}>{DISTANCE_SPORTS.includes(sport) ? 'Time and distance' : 'Time only'}</Text>
            </View>
            <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: ACCENT.ink }}>Change</Text>
          </PressableScale>
          <Hairline />
        </View>
        <SportPicker visible={picker} value={sport} onChange={setSport} onClose={() => setPicker(false)} />
      </Section>
      <Section title="When" style={styles.group}>
        <ChipGroup label="Date" options={dateOptions} value={date} onChange={setDate} />
        <TextField label="Start time (24-hour)" value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" maxLength={5} error={errors.startedAt} />
      </Section>
      <Section title={DISTANCE_SPORTS.includes(sport) ? 'How long and how far' : 'How long'} style={styles.group}>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <TextField label="Hours" value={hours} onChangeText={(v) => setHours(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={3} containerStyle={{ flex: 1 }} />
          <TextField
            label="Minutes"
            value={minutes}
            onChangeText={(v) => setMinutes(v.replace(/\D/g, ''))}
            keyboardType="number-pad"
            maxLength={3}
            containerStyle={{ flex: 1 }}
            error={errors.elapsedSeconds}
          />
        </View>
        {DISTANCE_SPORTS.includes(sport) ? (
          <TextField
            label={`Distance (${units === 'imperial' ? 'mi' : 'km'}, optional)`}
            value={distance}
            onChangeText={setDistance}
            keyboardType="decimal-pad"
            error={errors.distanceMeters}
          />
        ) : null}
      </Section>
      <Section title="Name and notes" style={styles.group}>
        <TextField label="Title (optional)" value={title} onChangeText={setTitle} placeholder={defaultActivityTitle(sport, now.getHours())} maxLength={120} error={errors.title} />
        <TextField label="Description (optional)" value={description} onChangeText={setDescription} multiline maxLength={2000} />
      </Section>
      <View style={styles.group}>
        <VisibilityPicker value={visibility} onChange={setVisibility} />
      </View>
      <View style={styles.group}>
        <EffortPicker value={effort} onChange={setEffort} />
      </View>
      {create.isError && !Object.keys(errors).length ? <InlineMessage text={errorMessage(create.error)} /> : null}
    </FrostPage>
  );
}

// Fields of one group sit 14 apart; groups sit 34 apart (the page's own 20 plus this).
const styles = StyleSheet.create({
  group: { marginTop: 14 },
});
