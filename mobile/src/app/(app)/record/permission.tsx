import type { Sport } from '@fitcraft/shared';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { Hairline, QuietAction } from '@/components/record/Parts';
import { InlineMessage, Text } from '@/components/ui';
import { useToday } from '@/features/me/queries';
import { recEvent } from '@/features/record/diagnostics';
import { beginRecording, checkLocation, openAppSettings, preciseFrom, turnOnLocation } from '@/features/record/engine';
import { sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

type Step = 'checking' | 'services' | 'foreground' | 'denied' | 'approximate' | 'background' | 'starting';

/** The top of a step: what is being asked, and why, in two short blocks. */
function Ask({ icon, warn, title, body, live }: { icon: IconName; warn?: boolean; title: string; body: string; /** The moving GPS icon (while starting). */ live?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: 18, paddingTop: 12 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: warn ? 'rgba(255,255,255,0.06)' : TONE.action.soft }}>
        {live ? <AnimatedIcon preset="gps" active size={28} color={TONE.move.ink} /> : <Icon name={icon} size={28} color={warn ? t.colors.warning : TONE.action.ink} />}
      </View>
      <View style={{ gap: 10 }}>
        <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.3, fontFamily: t.font.family.semibold, color: INK.title }}>
          {title}
        </Text>
        <Text style={{ fontSize: 16, lineHeight: 24, fontFamily: t.font.family.regular, color: INK.body }}>{body}</Text>
      </View>
    </View>
  );
}

/** Plain facts about the permission, one to a row. */
function Points({ items }: { items: { icon: IconName; text: string }[] }) {
  const t = useTheme();
  return (
    <View>
      {items.map((p, i) => (
        <View key={p.text}>
          {i ? <Hairline inset={32} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingVertical: 12 }}>
            <Icon name={p.icon} size={18} color={INK.meta} />
            <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, fontFamily: t.font.family.regular, color: INK.body }}>{p.text}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** What happens if the answer is no. */
function IfNot({ title = 'If you say no', text }: { title?: string; text: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>{title}</Text>
      <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.muted }}>{text}</Text>
    </View>
  );
}

/**
 * Before a GPS recording: location on for the phone, then location for
 * FitCraft (precise, not approximate), then an explanation before the
 * background ("Allow all the time" / "Always") request. Coming back from
 * Settings checks again by itself. Recording starts as soon as access is
 * there, even while GPS is still searching.
 */
export default function RecordPermission() {
  const router = useRouter();
  const { sport = 'run' } = useLocalSearchParams<{ sport?: Sport }>();
  const { timeZone } = useToday();
  const [step, setStep] = useState<Step>('checking');
  const [error, setError] = useState<string | null>(null);
  const approximateOk = useRef(false);

  const start = async () => {
    setStep('starting');
    setError(null);
    const res = await beginRecording(sport, timeZone);
    if (res.ok) {
      router.replace('/record/live');
      return;
    }
    if (res.reason === 'services') setStep('services');
    else if (res.reason === 'permission') setStep('foreground');
    else {
      setError("GPS couldn't start. Check that location is on for FitCraft, then try again.");
      setStep('foreground');
    }
  };

  const evaluate = useCallback(async () => {
    const r = await checkLocation();
    if (!r.services) {
      setStep('services');
      return;
    }
    if (r.foreground !== 'granted') {
      setStep(r.canAskAgain ? 'foreground' : 'denied');
      return;
    }
    if (r.precise === false && !approximateOk.current) {
      setStep('approximate');
      return;
    }
    if (r.background === 'granted') {
      void start();
      return;
    }
    setStep('background');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start reads the latest sport and time zone
  }, [sport, timeZone]);

  useEffect(() => {
    void Promise.resolve().then(evaluate);
  }, [evaluate]);

  // Back from Settings (location turned on, precise allowed): check again without a tap.
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && ['services', 'denied', 'approximate'].includes(stepRef.current)) void evaluate();
    });
    return () => sub.remove();
  }, [evaluate]);

  const askForeground = async () => {
    const res = await Location.requestForegroundPermissionsAsync();
    if (res.status !== 'granted') {
      setStep(res.canAskAgain ? 'foreground' : 'denied');
      setError(res.canAskAgain ? 'FitCraft needs your location to record a route.' : null);
      return;
    }
    if (preciseFrom(res) === false) {
      recEvent('Only approximate location was allowed', true);
      setStep('approximate');
      return;
    }
    void evaluate();
  };

  const askPrecise = async () => {
    // Android shows the precise/approximate choice again; iOS changes it only in Settings.
    if (Platform.OS === 'android') {
      const res = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (res && preciseFrom(res) !== false) {
        void evaluate();
        return;
      }
    }
    openAppSettings();
  };

  const askBackground = async () => {
    try {
      await Location.requestBackgroundPermissionsAsync();
    } catch {
      // Some platforms throw when the prompt cannot be shown; continue in foreground mode.
    }
    void start();
  };

  const always = Platform.OS === 'ios' ? '"Always"' : '"All the time"';
  const name = sportLabel(sport).toLowerCase();

  return (
    <FrostPage
      title={`Record ${name}`}
      fallback="/record"
      contentStyle={{ gap: 28 }}
      footer={
        step === 'foreground' ? (
          <NeuButton label="Allow location" icon="pin" wellIcon height={56} onPress={() => void askForeground()} />
        ) : step === 'approximate' ? (
          <View style={{ gap: 4 }}>
            <NeuButton label={Platform.OS === 'android' ? 'Allow precise location' : 'Open settings'} icon="target" wellIcon height={56} onPress={() => void askPrecise()} />
            <QuietAction
              label="Record with approximate location"
              onPress={() => {
                approximateOk.current = true;
                void evaluate();
              }}
            />
          </View>
        ) : step === 'background' ? (
          <View style={{ gap: 4 }}>
            <NeuButton label={Platform.OS === 'ios' ? 'Continue to "Always" permission' : 'Continue to "Allow all the time"'} icon="lock" wellIcon height={56} onPress={() => void askBackground()} />
            <QuietAction label="Record only while the app is open" onPress={() => void start()} />
          </View>
        ) : step === 'denied' ? (
          <View style={{ gap: 4 }}>
            <NeuButton label="Open settings" icon="settings" wellIcon height={56} onPress={() => void Linking.openSettings()} />
            <QuietAction label="Log manually instead" onPress={() => router.replace('/record/manual')} />
          </View>
        ) : step === 'services' ? (
          <View style={{ gap: 4 }}>
            <NeuButton label="Turn on location" icon="pin" wellIcon height={56} onPress={() =>
              void turnOnLocation().then((on) => {
                if (on) void evaluate();
              })
            } />
            <QuietAction label="Check again" onPress={() => void evaluate()} />
          </View>
        ) : undefined
      }
    >
      {step === 'checking' ? <Ask icon="pin" title="Checking location access" body="One moment while FitCraft checks your phone's location settings." /> : null}

      {step === 'starting' ? (
        <>
          <Ask icon="navigation" live title={`Starting your ${name}`} body="Your time starts now. Distance and pace begin as soon as GPS finds you; open sky helps." />
        </>
      ) : null}

      {step === 'foreground' ? (
        <>
          <Ask icon="pin" title="Use your location while recording" body="FitCraft uses GPS to measure your route, distance and pace." />
          <Points
            items={[
              { icon: 'record', text: 'Location is only used while a recording you started is running.' },
              { icon: 'target', text: 'Choose "Precise" when asked: approximate location can be a kilometre off.' },
              { icon: 'shield', text: 'Your route stays private unless you choose to share it.' },
            ]}
          />
          <IfNot text="FitCraft can't record a route. You can still log the activity by hand from Record." />
        </>
      ) : null}

      {step === 'approximate' ? (
        <>
          <Ask icon="target" warn title="Precise location is off" body="Your phone only gives FitCraft an approximate location, which can be a kilometre or more off. Your route, distance and pace need precise location." />
          <Points
            items={
              Platform.OS === 'ios'
                ? [{ icon: 'settings', text: 'In Settings, open FitCraft, then Location, and turn on Precise Location.' }]
                : [
                    { icon: 'target', text: 'Tap below and choose "Precise" in the dialog.' },
                    { icon: 'settings', text: 'Or in Settings: Apps, FitCraft, Permissions, Location, then turn on "Use precise location".' },
                  ]
            }
          />
          <IfNot title="If you keep approximate" text="The recording runs, but the route will be rough and the distance may be far off." />
        </>
      ) : null}

      {step === 'background' ? (
        <>
          <Ask
            icon="lock"
            title="Keep recording with the screen locked"
            body={`Most people lock their phone or switch apps during a ${name}. To keep counting distance then, the next prompt asks for location access ${always}.`}
          />
          <Points
            items={[
              { icon: 'record', text: 'Location is used only between Start and Finish.' },
              { icon: 'info', text: Platform.OS === 'android' ? 'A notification shows while recording.' : 'iOS shows a location indicator while recording.' },
              { icon: 'shield', text: 'FitCraft never tracks you in the background otherwise.' },
            ]}
          />
          <IfNot text="You can still record, but distance stops counting whenever FitCraft is not on screen." />
        </>
      ) : null}

      {step === 'denied' ? (
        <>
          <Ask icon="alert" warn title="Location is turned off for FitCraft" body="To record GPS activities, allow location access in your phone's settings. FitCraft checks again when you come back." />
          <IfNot title="If you'd rather not" text="Nothing is lost. You can log this activity manually instead, and turn location on later." />
        </>
      ) : null}

      {step === 'services' ? (
        <>
          <Ask
            icon="alert"
            warn
            title="Location is off for your phone"
            body={Platform.OS === 'android' ? 'Turn on location and FitCraft starts recording. Your phone asks first.' : 'Turn on Location Services in Settings, under Privacy & Security. FitCraft checks again when you come back.'}
          />
          <IfNot title="While it's off" text="FitCraft can't record a route. You can still log the activity by hand from Record." />
        </>
      ) : null}

      {error ? <InlineMessage text={error} /> : null}
    </FrostPage>
  );
}
