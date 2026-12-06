import { MEALS, type Meal, type MealPhotoInput } from '@fitcraft/shared';
import { useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as Network from 'expo-network';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { INK } from '@/components/activity/Parts';
import { Analysing } from '@/components/food-photo/Analysing';
import { MealCamera } from '@/components/food-photo/MealCamera';
import { UsualMeals } from '@/components/food-photo/UsualMeals';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton, NeuSegment, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Button, Enter, ErrorState, InlineMessage, Skeleton, Text, TextField } from '@/components/ui';
import { useVaultType } from '@/components/vault/VaultUi';
import { useToday } from '@/features/me/queries';
import { MEAL_LABELS, mealForHour } from '@/features/track/draftStore';
import { chooseMealPhoto, type PreparedPhoto } from '@/features/track/photo';
import { failureKind, useDescribeMeal, useMealPhotoEstimate, usePreciseDraft, type EstimateResult } from '@/features/track/precise';
import { useAiStatus } from '@/features/track/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

type Step = 'capture' | 'side' | 'confirm' | 'describe' | 'analysing';
type Outcome = { kind: 'not_food' } | { kind: 'empty' } | { kind: 'poor'; tip: string | null };

const TITLE = 'Snap your plate';

/** The calm hero of the explain screens: an icon well, a title and a line. */
function Hero({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  const t = useTheme();
  return (
    <GlassCard tone="calm" radius={32} style={{ padding: 22, gap: 14 }}>
      <View style={[styles.well, { backgroundColor: TONE.calm.soft }]}>
        <Icon name={icon} size={24} color={TONE.calm.ink} />
      </View>
      <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, color: INK.title }}>
        {title}
      </Text>
      <Text style={{ fontFamily: t.font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>{body}</Text>
    </GlassCard>
  );
}

/** A short titled block of plain text under the hero. */
function Note({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6, paddingHorizontal: 2 }}>
      <Text style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: INK.title }}>{title}</Text>
      <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>{children}</Text>
    </View>
  );
}

/**
 * Photo a meal (precise estimate): guided camera from above, an optional
 * side photo, then a check before sending. The estimate runs on the server
 * (`POST /ai/food/photo`, falling back to the older `/ai/food/estimate`), and
 * nothing reaches the diary until the member saves the review.
 */
export default function MealPhoto() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const reduce = useReducedMotion();
  const web = Platform.OS === 'web';
  const params = useLocalSearchParams<{ date?: string; mode?: string; meal?: Meal }>();
  const { today } = useToday();
  const day = params.date ?? today;
  const ai = useAiStatus();
  const [permission, requestPermission] = useCameraPermissions();
  const net = Network.useNetworkState();
  const online = net.isConnected !== false && net.isInternetReachable !== false;
  const estimate = useMealPhotoEstimate();
  const describe = useDescribeMeal();
  const startReview = usePreciseDraft((s) => s.start);

  const [step, setStep] = useState<Step>(params.mode === 'describe' ? 'describe' : 'capture');
  const [returnTo, setReturnTo] = useState<'confirm' | 'describe'>('confirm');
  const [top, setTop] = useState<PreparedPhoto | null>(null);
  const [side, setSide] = useState<PreparedPhoto | null>(null);
  const [note, setNote] = useState('');
  const [meal, setMeal] = useState<Meal>(() => (params.meal && MEALS.includes(params.meal) ? params.meal : mealForHour(new Date().getHours())));
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  // Leaving the screen mid-estimate cancels the request.
  useEffect(() => () => abort.current?.abort(), []);

  const kind = failure ? failureKind(failure) : null;
  const quotaLeft = ai.data ? ai.data.limits.foodScansPerDay - ai.data.usedToday.foodScans : null;
  const outOfScans = kind === 'quota' || (quotaLeft != null && quotaLeft <= 0);
  const aiOff = kind === 'ai_off' || (ai.data != null && !ai.data.enabled);
  const blocked = permission?.granted === false && permission.canAskAgain === false;

  const searchInstead = () => router.replace({ pathname: '/track/add-food', params: { meal, date: day } });
  const close = () => (router.canGoBack() ? router.back() : router.replace('/track'));

  const resetResult = () => {
    setOutcome(null);
    setFailure(null);
  };

  const fromGallery = async (as: 'top' | 'side') => {
    setPickError(null);
    setPicking(true);
    try {
      const p = await chooseMealPhoto();
      if (!p) return;
      if (as === 'top') {
        setTop(p);
        setSide(null);
      } else setSide(p);
      resetResult();
      setStep('confirm');
    } catch (e) {
      setPickError(errorMessage(e));
    } finally {
      setPicking(false);
    }
  };

  const onShot = (p: PreparedPhoto) => {
    resetResult();
    if (step === 'side') {
      setSide(p);
      setStep('confirm');
    } else {
      setTop(p);
      setSide(null);
      setStep('side');
    }
  };

  const retake = () => {
    setTop(null);
    setSide(null);
    resetResult();
    setStep('capture');
  };

  const addSide = () => {
    if (web || !permission?.granted) void fromGallery('side');
    else setStep('side');
  };

  const handle = (r: EstimateResult, from: 'confirm' | 'describe') => {
    const e = r.estimate;
    if (e.notFood) {
      setOutcome({ kind: 'not_food' });
      setStep(from);
      return;
    }
    if (!e.items.length) {
      setOutcome(e.photoCheck.ok ? { kind: 'empty' } : { kind: 'poor', tip: e.photoCheck.tip });
      setStep(from);
      return;
    }
    setDone(true);
    startReview({ estimate: e, legacy: r.legacy, notes: r.notes, photoUri: from === 'confirm' ? (top?.uri ?? null) : null, sideUri: from === 'confirm' ? (side?.uri ?? null) : null, meal, date: day });
    setTimeout(() => router.replace('/track/review'), reduce ? 0 : 500);
  };

  const fail = (e: unknown, from: 'confirm' | 'describe') => {
    if (failureKind(e) === 'cancelled') return;
    setFailure(e);
    setStep(from);
  };

  const analyse = () => {
    if (!top) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    resetResult();
    setDone(false);
    setReturnTo('confirm');
    setStep('analysing');
    const images: MealPhotoInput['images'] = [{ base64: top.base64, mediaType: top.mediaType, angle: 'top' }];
    if (side) images.push({ base64: side.base64, mediaType: side.mediaType, angle: 'side' });
    estimate.mutate(
      { input: { images, note: note.trim() || undefined, meal }, signal: ctrl.signal },
      { onSuccess: (r) => handle(r, 'confirm'), onError: (e) => fail(e, 'confirm') },
    );
  };

  const runDescribe = () => {
    const text = note.trim();
    if (text.length < 2) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    resetResult();
    setDone(false);
    setReturnTo('describe');
    setStep('analysing');
    describe.mutate({ text, signal: ctrl.signal }, { onSuccess: (r) => handle(r, 'describe'), onError: (e) => fail(e, 'describe') });
  };

  const cancel = () => {
    abort.current?.abort();
    setStep(returnTo);
  };

  // ------------------------------------------------------------ states before the camera

  if (ai.isLoading) {
    return (
      <FrostPage title={TITLE} fallback="/track">
        <View style={{ gap: 20 }} accessibilityLabel="Loading">
          <Skeleton height={300} radius={28} />
          <Skeleton height={20} width="60%" />
          <Skeleton height={56} radius={28} />
        </View>
      </FrostPage>
    );
  }
  // Offline is fine for taking the photo; the estimate waits for a connection.
  if (ai.isError && !(ai.error instanceof ApiError && ai.error.isNetwork)) {
    return (
      <FrostPage title={TITLE} fallback="/track" footer={<NeuButton label="Search foods instead" icon="search" onPress={searchInstead} />}>
        <ErrorState error={ai.error} onRetry={() => void ai.refetch()} title="Couldn't check AI photo estimates" />
      </FrostPage>
    );
  }

  if (aiOff && step !== 'analysing') {
    return (
      <FrostPage title={TITLE} fallback="/track" contentStyle={{ gap: 32 }} footer={<Button label="Search foods" icon="search" size="lg" onPress={searchInstead} />}>
        <Enter>
          <Hero
            icon="sparkle"
            title="Photo estimates are off right now"
            body={ai.data?.reason ?? (failure instanceof ApiError && failure.message ? failure.message : 'FitCraft AI is not available at the moment.')}
          />
        </Enter>
        <Enter index={1}>
          <Note title="Log it another way">Search the food database, with household measures like katori, cup and roti. Your logs are safe.</Note>
        </Enter>
        <UsualMeals date={day} hairlineInset={0} />
      </FrostPage>
    );
  }

  if (outOfScans && step !== 'analysing') {
    return (
      <FrostPage title={TITLE} fallback="/track" contentStyle={{ gap: 32 }} footer={<Button label="Search foods" icon="search" size="lg" onPress={searchInstead} />}>
        <Enter>
          <Hero
            icon="clock"
            title="That's today's photo estimates"
            body={`You've used ${ai.data ? `all ${ai.data.limits.foodScansPerDay}` : 'all of them'} for today. They reset tomorrow.`}
          />
        </Enter>
        <Enter index={1}>
          <Note title="You can still log food">Search the food database, or log one of your usual meals in a tap.</Note>
        </Enter>
        <UsualMeals date={day} hairlineInset={0} />
      </FrostPage>
    );
  }

  // ------------------------------------------------------------ analysing

  if (step === 'analysing') {
    return (
      <FrostPage title="Estimating" hideBack contentStyle={{ gap: 28 }} footer={done ? undefined : <NeuButton label="Cancel" onPress={cancel} />}>
        <Analysing photoUri={returnTo === 'confirm' ? (top?.uri ?? null) : null} done={done} describing={returnTo === 'describe'} />
        <Text style={[type.meta, { paddingHorizontal: 2 }]}>The AI only names the foods and judges how much is there. Every number comes from the food database, and you check each item before saving.</Text>
      </FrostPage>
    );
  }

  const failureText = (() => {
    if (!failure) return null;
    switch (kind) {
      case 'offline':
        return "You're offline. Your photo is kept here, so try again when you're back online.";
      case 'failed':
        return "We couldn't estimate this meal right now. Try again, or search the food database.";
      case 'busy':
        return 'Too many tries just now. Wait a moment and try again.';
      default:
        return errorMessage(failure);
    }
  })();

  const outcomeBlock = outcome ? (
    <View style={{ gap: 12 }}>
      <InlineMessage
        tone="warning"
        text={
          outcome.kind === 'not_food'
            ? "This doesn't look like food. Retake the photo, or search the food database."
            : outcome.kind === 'empty'
              ? "We couldn't find any foods here. Try a photo from above with the whole plate in view."
              : (outcome.tip ?? 'The photo is hard to read. Take it from above in good light, with the whole plate in view.')
        }
      />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {step === 'confirm' ? <NeuButton label="Retake" icon="camera" style={{ flex: 1 }} onPress={retake} /> : null}
        <NeuButton label="Search foods" icon="search" style={{ flex: 1 }} onPress={searchInstead} />
      </View>
    </View>
  ) : null;

  const mealPicker = (
    <View style={{ gap: 10 }}>
      <Text style={[type.label, { color: INK.muted }]}>Meal</Text>
      <NeuSegment accessibilityLabel="Meal" options={MEALS.map((m) => ({ key: m, label: MEAL_LABELS[m] }))} value={meal} onChange={setMeal} />
    </View>
  );

  const scansLine = ai.data ? `${Math.max(0, quotaLeft ?? 0)} of ${ai.data.limits.foodScansPerDay} photo estimates left today · you check every item before saving` : 'You check every item before saving.';

  // ------------------------------------------------------------ describe in words

  if (step === 'describe') {
    return (
      <FrostPage
        title="Describe your meal"
        fallback="/track"
        keyboard
        contentStyle={{ gap: 28 }}
        footer={<Button label="Estimate this meal" icon="sparkle" size="lg" disabled={note.trim().length < 2 || !online} onPress={runDescribe} />}
      >
        <TextField
          label="What did you eat?"
          value={note}
          onChangeText={setNote}
          placeholder="e.g. 2 rotis, a katori of dal and some rice"
          helper="Amounts help: katori, cup, pieces or grams."
          multiline
          autoFocus
          maxLength={300}
        />
        {mealPicker}
        {!online ? <InlineMessage tone="info" text="You're offline. Estimates need a connection." /> : null}
        {failureText ? <InlineMessage tone={kind === 'offline' ? 'info' : 'danger'} text={failureText} /> : null}
        {outcomeBlock}
        <Text style={[type.meta, { paddingHorizontal: 2 }]}>{scansLine}</Text>
        {!web ? <NeuButton label="Take a photo instead" icon="camera" onPress={() => setStep('capture')} /> : null}
      </FrostPage>
    );
  }

  // ------------------------------------------------------------ check before sending

  if (step === 'confirm' && top) {
    return (
      <FrostPage
        title="Your meal photo"
        fallback="/track"
        keyboard
        contentStyle={{ gap: 28 }}
        footer={
          <Button
            label={!online ? 'Waiting for a connection' : 'Estimate this meal'}
            icon="sparkle"
            size="lg"
            disabled={!online || picking}
            onPress={analyse}
          />
        }
      >
        <Enter>
          <View style={styles.photo}>
            <Image source={{ uri: top.uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityLabel="Your meal photo from above" />
            <View style={styles.photoTop}>
              <LiquidButton label="Retake" icon="camera" variant="clear" accessibilityLabel="Retake the photo" onPress={retake} />
            </View>
            <View style={styles.photoBottom}>
              {side ? (
                <View style={{ alignItems: 'center', gap: 6 }}>
                  <Image source={{ uri: side.uri }} style={styles.sideThumb} contentFit="cover" accessibilityLabel="Your side photo" />
                  <LiquidButton label="Remove side" variant="clear" size={36} accessibilityLabel="Remove the side photo" onPress={() => setSide(null)} />
                </View>
              ) : (
                <LiquidButton
                  label={picking ? 'Opening…' : 'Add a side photo'}
                  icon="plus"
                  variant="clear"
                  accessibilityHint="Optional. A photo from the side helps with bowls and glasses"
                  disabled={picking}
                  onPress={addSide}
                />
              )}
            </View>
          </View>
        </Enter>
        {pickError ? <InlineMessage text={pickError} /> : null}
        {outcomeBlock}
        {failureText ? <InlineMessage tone={kind === 'offline' ? 'info' : 'danger'} text={failureText} /> : null}
        {kind === 'failed' ? <NeuButton label="Search foods instead" icon="search" onPress={searchInstead} /> : null}
        {!online && !failure ? <InlineMessage tone="info" text="You're offline. Your photo is kept here, and you can estimate it when you're back online." /> : null}
        <Enter index={1}>
          <TextField
            label="Anything the photo can't show? (optional)"
            value={note}
            onChangeText={setNote}
            placeholder="e.g. cooked in ghee, 2 rotis under the rice"
            multiline
            maxLength={300}
          />
        </Enter>
        <Enter index={2}>{mealPicker}</Enter>
        <Text style={[type.meta, { paddingHorizontal: 2 }]}>{scansLine}</Text>
      </FrostPage>
    );
  }

  // ------------------------------------------------------------ capture

  if (web) {
    return (
      <FrostPage
        title={TITLE}
        fallback="/track"
        contentStyle={{ gap: 32 }}
        footer={
          <View style={{ gap: 10 }}>
            <Button label={picking ? 'Opening…' : 'Choose a photo'} icon="image" size="lg" loading={picking} onPress={() => void fromGallery('top')} />
            <Button label="Describe it in words instead" variant="ghost" onPress={() => setStep('describe')} />
          </View>
        }
      >
        <Enter>
          <Hero icon="image" title="Choose a photo of your meal" body="One photo from above, with the whole plate in view, gives the best estimate. You check every item before anything is saved." />
        </Enter>
        <Enter index={1}>
          <Note title="On your phone">The FitCraft app has a guided camera that tells you when the photo is straight from above.</Note>
        </Enter>
        {pickError ? <InlineMessage text={pickError} /> : null}
      </FrostPage>
    );
  }

  if (!permission) {
    return (
      <View style={[styles.black, styles.center]}>
        <ActivityIndicator color="#FFFFFF" accessibilityLabel="Starting the camera" />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <FrostPage
        title={TITLE}
        fallback="/track"
        contentStyle={{ gap: 32 }}
        footer={
          <View style={{ gap: 10 }}>
            {blocked ? (
              <Button label="Open settings" icon="settings" size="lg" onPress={() => void Linking.openSettings()} />
            ) : (
              <Button label="Allow camera" icon="camera" size="lg" onPress={() => void requestPermission()} />
            )}
            <NeuButton label={picking ? 'Opening…' : 'Choose from gallery'} icon="image" disabled={picking} onPress={() => void fromGallery('top')} />
          </View>
        }
      >
        <Enter>
          <Hero
            icon="camera"
            title={blocked ? 'Camera access is off' : 'Photograph your meal'}
            body={
              blocked
                ? 'Allow the camera for FitCraft in your phone settings to use the guided camera, or choose a photo from your gallery.'
                : 'FitCraft uses the camera only while this screen is open. A guide shows when the photo is straight from above, which gives the best estimate.'
            }
          />
        </Enter>
        <Enter index={1}>
          <Note title="If you say no">You can still choose a photo from your gallery, describe the meal in words, or search foods.</Note>
        </Enter>
        {pickError ? <InlineMessage text={pickError} /> : null}
        <Button label="Describe it in words instead" variant="ghost" onPress={() => setStep('describe')} />
      </FrostPage>
    );
  }

  return (
    <View style={styles.black}>
      <MealCamera
        angle={step === 'side' ? 'side' : 'top'}
        topUri={top?.uri}
        onShot={onShot}
        onGallery={() => void fromGallery('top')}
        onDescribe={() => setStep('describe')}
        onSkip={() => setStep('confirm')}
        onClose={step === 'side' ? () => setStep('confirm') : close}
      />
      {picking ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: 'rgba(12,14,18,0.6)' }]}>
          <ActivityIndicator color="#FFFFFF" accessibilityLabel="Preparing the photo" />
          <Text style={{ marginTop: 10, fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: '#FFFFFF' }}>Preparing the photo…</Text>
        </View>
      ) : null}
      {pickError ? (
        <View style={styles.pickError}>
          <InlineMessage text={pickError} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  well: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  photo: { height: 340, borderRadius: 28, overflow: 'hidden', backgroundColor: '#1C1E23' },
  photoTop: { position: 'absolute', top: 12, right: 12 },
  photoBottom: { position: 'absolute', left: 12, bottom: 12, alignItems: 'flex-start' },
  sideThumb: { width: 76, height: 76, borderRadius: 18, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.7)' },
  black: { flex: 1, backgroundColor: '#0C0E12' },
  center: { alignItems: 'center', justifyContent: 'center' },
  pickError: { position: 'absolute', left: 20, right: 20, top: 140 },
});
