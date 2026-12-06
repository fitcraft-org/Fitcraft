import { handleSchema, onboardingSchema, type DietPref, type Experience, type Goal, type MovementPref, type Units } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { NeuSegment } from '@/components/frost/Matte';
import { OnboardingPage } from '@/components/onboarding/OnboardingPage';
import { AvatarPicker } from '@/components/profile/AvatarPicker';
import { Button, ChipGroup, Enter, InlineMessage, Stepper, Text, TextField } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useHandleAvailable, useMe, useOnboard } from '@/features/me/queries';
import { useOnboardingFlow } from '@/features/onboarding/flowStore';
import { DIET_OPTIONS, EXPERIENCE_OPTIONS, GOAL_OPTIONS, MOVEMENT_OPTIONS } from '@/features/onboarding/labels';
import { ApiError, errorMessage } from '@/lib/api';
import { serverFieldErrors, zodFieldErrors } from '@/lib/forms';
import { deviceTimeZone } from '@/lib/time';
import { useTheme } from '@/theme';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

const STEPS = 3;

export default function OnboardingProfile() {
  const t = useTheme();
  const router = useRouter();
  const { signOut } = useAuth();
  const me = useMe();
  const onboard = useOnboard();
  const begin = useOnboardingFlow((s) => s.begin);

  useEffect(() => begin(), [begin]);

  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState(me.data?.displayName ?? '');
  const [handle, setHandle] = useState(me.data?.handle ?? '');
  const [goal, setGoal] = useState<Goal | null>(null);
  const [experience, setExperience] = useState<Experience | null>(null);
  const [movementPrefs, setMovementPrefs] = useState<MovementPref[]>([]);
  const [minutesPerDay, setMinutes] = useState(20);
  const [dietPref, setDiet] = useState<DietPref | null>(null);
  const [birthYear, setBirthYear] = useState('');
  const [units, setUnits] = useState<Units>('metric');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const debouncedHandle = useDebounced(handle.trim().toLowerCase(), 400);
  const handleValid = handleSchema.safeParse(debouncedHandle).success;
  const isOwnHandle = me.data?.handle === debouncedHandle;
  const availability = useHandleAvailable(debouncedHandle, handleValid && !isOwnHandle);
  const handleTaken = handleValid && !isOwnHandle && availability.data?.available === false;

  const draft = {
    displayName: displayName.trim(),
    handle: handle.trim().toLowerCase(),
    timeZone: deviceTimeZone(),
    units,
    goal,
    experience,
    movementPrefs,
    minutesPerDay,
    dietPref,
    birthYear: birthYear ? Number(birthYear) : undefined,
  };

  const STEP_FIELDS: Record<number, string[]> = {
    1: ['displayName', 'handle'],
    2: ['goal', 'experience', 'movementPrefs'],
    3: ['minutesPerDay', 'dietPref', 'birthYear', 'units'],
  };

  const validateStep = (s: number): boolean => {
    const parsed = onboardingSchema.safeParse(draft);
    const all = parsed.success ? {} : zodFieldErrors(parsed.error);
    const stepErrors: Record<string, string> = {};
    for (const f of STEP_FIELDS[s] ?? []) if (all[f]) stepErrors[f] = f === 'goal' || f === 'experience' || f === 'dietPref' ? 'Choose one option' : all[f]!;
    if (s === 1 && handleTaken) stepErrors.handle = 'That handle is taken';
    setErrors(stepErrors);
    return Object.keys(stepErrors).length === 0;
  };

  const next = () => {
    if (!validateStep(step)) return;
    if (step < STEPS) setStep(step + 1);
    else submit();
  };

  const submit = () => {
    const parsed = onboardingSchema.safeParse(draft);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    onboard.mutate(parsed.data, {
      onSuccess: () => router.push('/onboarding/consent'),
      onError: (e) => {
        const fe = serverFieldErrors(e);
        if (e instanceof ApiError && e.status === 409) fe.handle = fe.handle ?? 'That handle is taken';
        setErrors(fe);
        if (fe.displayName || fe.handle) setStep(1);
      },
    });
  };

  const label = { fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: '#A9B6C6' } as const;

  const handleStatus = !handle
    ? 'Lowercase letters, numbers, dots and underscores.'
    : !handleValid
      ? undefined
      : isOwnHandle
        ? 'This is your current handle.'
        : availability.isFetching
          ? 'Checking…'
          : availability.data?.available
            ? `@${debouncedHandle} is available`
            : availability.isError
              ? "Couldn't check availability right now."
              : undefined;

  return (
    <OnboardingPage
      step={step}
      title={step === 1 ? "Let's set up your profile" : step === 2 ? 'What brings you to FitCraft?' : 'A few more details'}
      onBack={step > 1 ? () => setStep(step - 1) : undefined}
      footer={<Button label={onboard.isPending ? 'Saving…' : step < STEPS ? 'Continue' : 'Save and continue'} size="lg" loading={onboard.isPending} onPress={next} />}
    >
      {step === 1 ? (
        <>
          <Enter>
            <AvatarPicker name={displayName} />
          </Enter>
          <Enter index={1}>
            <TextField label="Display name" value={displayName} onChangeText={setDisplayName} error={errors.displayName} maxLength={60} autoComplete="name" />
          </Enter>
          <Enter index={2}>
            <TextField
              label="Handle"
              value={handle}
              onChangeText={(v) => setHandle(v.toLowerCase().replace(/\s/g, ''))}
              error={errors.handle ?? (handleTaken ? 'That handle is taken' : undefined)}
              helper={handleStatus}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={30}
              right={availability.isFetching ? <ActivityIndicator color={t.colors.primaryText} /> : null}
            />
          </Enter>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Enter>
            <ChipGroup label="Main goal" options={GOAL_OPTIONS} value={goal} onChange={setGoal} error={errors.goal} />
          </Enter>
          <Enter index={1}>
            <ChipGroup label="Experience" options={EXPERIENCE_OPTIONS} value={experience} onChange={setExperience} error={errors.experience} />
          </Enter>
          <Enter index={2}>
            <ChipGroup
              label="How do you like to move? (choose any)"
              multiple
              options={MOVEMENT_OPTIONS}
              value={movementPrefs}
              onChange={(v) => setMovementPrefs((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]))}
              error={errors.movementPrefs ? 'Choose at least one' : undefined}
            />
          </Enter>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Enter>
            <View style={{ gap: 10 }}>
              <Text style={label}>Time you can usually give each day</Text>
              <Stepper label="Minutes per day" value={minutesPerDay} onChange={setMinutes} step={5} min={5} max={240} format={(v) => `${v} min`} />
            </View>
          </Enter>
          <Enter index={1}>
            <ChipGroup label="Food preference" options={DIET_OPTIONS} value={dietPref} onChange={setDiet} error={errors.dietPref} />
          </Enter>
          <Enter index={2}>
            <TextField
              label="Birth year"
              value={birthYear}
              onChangeText={(v) => setBirthYear(v.replace(/\D/g, '').slice(0, 4))}
              keyboardType="number-pad"
              maxLength={4}
              error={errors.birthYear}
              helper="FitCraft is for adults (18+). We store only the year."
            />
          </Enter>
          <Enter index={3}>
            <View style={{ gap: 10 }}>
              <Text style={label}>Units</Text>
              <NeuSegment
                accessibilityLabel="Units"
                options={[
                  { key: 'metric', label: 'Metric (km, kg)' },
                  { key: 'imperial', label: 'Imperial (mi, lb)' },
                ]}
                value={units}
                onChange={setUnits}
                height={46}
              />
            </View>
          </Enter>
        </>
      ) : null}

      {onboard.isError && !Object.keys(errors).length ? <InlineMessage text={errorMessage(onboard.error)} /> : null}

      {step === 1 ? <Button label="Sign out" variant="ghost" onPress={() => void signOut()} /> : null}
    </OnboardingPage>
  );
}
