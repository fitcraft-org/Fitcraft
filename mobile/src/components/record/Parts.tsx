import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { HoldToStart } from '@/components/frost/HoldToStart';
import { LiquidGlass } from '@/components/frost/Liquid';
import { FROST } from '@/components/frost/Materials';
import { ACCENT, MatteGlass, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { PressableScale, Pulse, Text } from '@/components/ui';
import type { GpsQuality } from '@/features/record/useLiveRecording';
import { useTheme } from '@/theme';

export const HAIRLINE = 'rgba(255,255,255,0.06)';

/** A hairline between rows of an open list. */
export function Hairline({ inset = 0 }: { inset?: number }) {
  return <View style={{ height: 1, backgroundColor: HAIRLINE, marginLeft: inset }} />;
}

/**
 * The Frost page without a back button, for the steps of a recording that must
 * not be left by accident (saving, uploading). Same canvas, margins and title
 * pill as FrostPage.
 */
export function RecordPage({ title, children, footer, keyboard, gap = 20 }: { title: string; children: ReactNode; footer?: ReactNode; keyboard?: boolean; /** Space between the page's blocks (34 between sections on long reviews). */ gap?: number }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const body = (
    <>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{ paddingTop: insets.top + 72, paddingHorizontal: 20, paddingBottom: 32, gap }}
      >
        {children}
      </ScrollView>
      {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: insets.bottom + 12 }}>{footer}</View> : null}
    </>
  );
  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <Canvas scene="base" />
      {keyboard ? (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          {body}
        </KeyboardAvoidingView>
      ) : (
        body
      )}
      <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0.97), canvasFade('base', 0.82), canvasFade('base', 0)]} locations={[0, 0.55, 1]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 96 }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 14, right: 14, top: insets.top + 10, alignItems: 'center' }}>
        <LiquidGlass radius={22} style={{ height: 44, justifyContent: 'center', paddingHorizontal: 18 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
            {title}
          </Text>
        </LiquidGlass>
      </View>
    </View>
  );
}

/** One status in plain words with its icon. Only something that needs attention takes the warning colour, and it always says why. */
export function StateLine({ icon, text, warn, strong, center, leading }: { icon: IconName; text: string; warn?: boolean; strong?: boolean; center?: boolean; /** Something in place of the icon (an animated one). */ leading?: ReactNode }) {
  const t = useTheme();
  const color = warn ? t.colors.warning : strong ? INK.title : INK.muted;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: center ? 'center' : 'flex-start', gap: 8, minHeight: 22 }}>
      {leading ?? <Icon name={icon} size={16} color={warn ? t.colors.warning : strong ? ACCENT.ink : INK.meta} />}
      <Text style={{ flexShrink: 1, fontSize: strong ? 15 : 14, lineHeight: 20, fontFamily: strong ? t.font.family.semibold : t.font.family.regular, color }}>{text}</Text>
    </View>
  );
}

/** The one giant number of a recording, with what it is above and its unit beside it. */
export function LeadMetric({ label, value, unit, note, dim }: { label: string; value: string; unit?: string; note?: string; dim?: boolean }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${label} ${value}${unit ? ` ${unit}` : ''}${note ? `. ${note}` : ''}`} style={{ alignItems: 'center', gap: 2 }}>
      <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.muted }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 8, alignSelf: 'stretch' }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, fontFamily: t.font.family.dot, fontSize: 76, lineHeight: 86, color: dim ? INK.meta : INK.title, fontVariant: ['tabular-nums'] }}>
          {value}
        </Text>
        {unit ? <Text style={{ fontSize: 20, lineHeight: 26, fontFamily: t.font.family.medium, color: INK.muted }}>{unit}</Text> : null}
      </View>
      {note ? <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.muted, textAlign: 'center' }}>{note}</Text> : null}
    </View>
  );
}

export interface Metric {
  label: string;
  value: string;
  unit?: string;
}

/** Two or three supporting numbers in one row, straight on the page with hairlines between them. */
export function MetricRow({ items }: { items: Metric[] }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row' }}>
      {items.map((m, i) => (
        <View
          key={m.label}
          accessible
          accessibilityLabel={`${m.label}: ${m.value}${m.unit ? ` ${m.unit}` : ''}`}
          style={{ flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 6, borderLeftWidth: i ? 1 : 0, borderLeftColor: HAIRLINE }}
        >
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: t.font.family.dot, fontSize: 28, lineHeight: 34, color: INK.title, fontVariant: ['tabular-nums'] }}>
            {m.value}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.regular, color: INK.meta }}>
            {m.unit ? `${m.label} · ${m.unit}` : m.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A quiet text action: at least 44 high, blue like every link (or the danger colour for a destructive one). */
export function QuietAction({ label, onPress, danger, accessibilityLabel }: { label: string; onPress: () => void; danger?: boolean; accessibilityLabel?: string }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} onPress={onPress} haptic="selection" hitSlop={6} style={{ minHeight: 44, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: danger ? t.colors.danger : ACCENT.ink, textAlign: 'center' }}>{label}</Text>
    </PressableScale>
  );
}

/** The GPS signal in words, for the live screen's header. */
export function gpsWords(q: GpsQuality, accuracyM: number | null): { text: string; spoken: string; warn: boolean } {
  const metres = accuracyM != null ? Math.max(1, Math.round(accuracyM)) : null;
  const acc = metres != null && (q === 'good' || q === 'fair' || q === 'poor') ? ` · ±${metres} m` : '';
  const spokenAcc = metres != null ? `, accurate to ${metres} metres` : '';
  switch (q) {
    case 'searching':
      return { text: 'Finding GPS…', spoken: 'Searching for GPS', warn: false };
    case 'lost':
      return { text: 'No GPS signal', spoken: 'No GPS signal', warn: true };
    case 'poor':
      return { text: `Weak GPS${acc}`, spoken: `Weak GPS${spokenAcc}`, warn: true };
    case 'fair':
      return { text: `GPS fair${acc}`, spoken: `GPS fair${spokenAcc}`, warn: false };
    case 'good':
      return { text: `GPS good${acc}`, spoken: `GPS good${spokenAcc}`, warn: false };
    case 'paused':
      return { text: 'GPS paused', spoken: 'GPS paused while the recording is paused', warn: false };
  }
}

/**
 * The GPS status as a small glass pill: the moving GPS icon while it searches,
 * a warning icon when the signal is weak or gone. Tap or hold it for GPS details.
 */
export function GpsPill({ quality, accuracyM, onOpen }: { quality: GpsQuality; accuracyM: number | null; onOpen: () => void }) {
  const t = useTheme();
  const w = gpsWords(quality, accuracyM);
  const searching = quality === 'searching';
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={w.spoken}
      accessibilityHint="Opens GPS details"
      accessibilityLiveRegion="polite"
      onPress={onOpen}
      onLongPress={onOpen}
      haptic="selection"
      hitSlop={6}
      style={{ flexShrink: 1 }}
    >
      <LiquidGlass radius={18} variant="clear" style={{ height: 36, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12 }}>
        {searching ? (
          <AnimatedIcon preset="gps" active size={16} color={TONE.move.ink} />
        ) : (
          <Icon name={w.warn ? 'alert' : quality === 'paused' ? 'pause' : 'navigation'} size={15} color={w.warn ? t.colors.warning : quality === 'paused' ? INK.muted : TONE.action.ink} />
        )}
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.medium, color: w.warn ? t.colors.warning : '#F4F8FC', fontVariant: ['tabular-nums'] }}>
          {w.text}
        </Text>
      </LiquidGlass>
    </PressableScale>
  );
}

/** A large round control with its name underneath. The main one is the bright frosted disc; side controls are matte glass. */
function RoundControl({ label, icon, onPress, main, disabled, pulse, compact, accessibilityLabel, accessibilityHint }: { label: string; icon: IconName; onPress: () => void; main?: boolean; disabled?: boolean; pulse?: boolean; compact?: boolean; accessibilityLabel: string; accessibilityHint?: string }) {
  const t = useTheme();
  const size = main ? (compact ? 76 : 92) : compact ? 56 : 64;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      haptic={main ? 'heavy' : 'light'}
      scaleTo={0.92}
      onPress={onPress}
      style={{ width: 96, alignItems: 'center', gap: compact ? 6 : 8, opacity: disabled ? 0.45 : 1 }}
    >
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        {main ? (
          <>
            <Pulse active={!!pulse} size={1.3} style={[StyleSheet.absoluteFill, { borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.14)' }]} />
            <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)' }}>
              <LinearGradient colors={FROST.frosted} style={StyleSheet.absoluteFill} />
              <Icon name={icon} size={compact ? 30 : 34} color={FROST.ink} filled />
            </View>
          </>
        ) : (
          <MatteGlass radius={size / 2} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={icon} size={compact ? 22 : 24} color={INK.title} filled={icon === 'stop'} />
          </MatteGlass>
        )}
      </View>
      <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 18, fontFamily: t.font.family.medium, color: INK.body }}>
        {label}
      </Text>
    </PressableScale>
  );
}

/**
 * The bottom of a live recording: lock, pause or resume, and finish.
 * Finish only works once paused (so a stray touch can't end a session), and
 * locking swaps every control for one hold-to-unlock.
 */
export function RecordControls({
  noun,
  paused,
  busy,
  locked,
  live,
  note,
  onLock,
  onUnlock,
  onToggle,
  onFinish,
  onDiscard,
  compact = false,
}: {
  /** "recording" or "workout", as the screen already calls it. */
  noun: 'recording' | 'workout';
  paused: boolean;
  busy?: boolean;
  locked: boolean;
  /** Counting right now: the main control breathes. */
  live: boolean;
  /** One line under the controls while recording. */
  note: string;
  onLock: () => void;
  onUnlock: () => void;
  onToggle: () => void;
  onFinish: () => void;
  onDiscard: () => void;
  /** Smaller controls under a stats panel (the map-first live screen). */
  compact?: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  if (locked) {
    return (
      <View style={{ alignItems: 'center', gap: 12, paddingTop: compact ? 8 : 12, paddingBottom: insets.bottom + 16, paddingHorizontal: 20 }}>
        <HoldToStart label="Unlock the screen" text="Hold to unlock" hint="Hold to bring back pause and finish" onStart={onUnlock} />
        <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.muted, textAlign: 'center' }}>
          Touches are ignored while locked. Your {noun} carries on.
        </Text>
      </View>
    );
  }
  return (
    <View style={{ alignItems: 'center', gap: compact ? 2 : 6, paddingTop: compact ? 8 : 12, paddingBottom: insets.bottom + (compact ? 4 : 8), paddingHorizontal: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
        <RoundControl compact={compact} label="Lock" icon="lock" onPress={onLock} accessibilityLabel="Lock the screen" accessibilityHint="Ignores touches until you hold to unlock" />
        <RoundControl
          main
          compact={compact}
          label={paused ? 'Resume' : 'Pause'}
          icon={paused ? 'play' : 'pause'}
          pulse={live}
          disabled={busy}
          onPress={onToggle}
          accessibilityLabel={paused ? `Resume ${noun}` : `Pause ${noun}`}
        />
        <RoundControl compact={compact} label="Finish" icon="stop" disabled={!paused} onPress={onFinish} accessibilityLabel={`Finish ${noun}`} accessibilityHint={paused ? 'Opens the save screen' : 'Pause first, then finish'} />
      </View>
      {paused ? (
        <QuietAction label={`Discard ${noun}`} danger onPress={onDiscard} />
      ) : (
        <View style={{ minHeight: compact ? 36 : 44, justifyContent: 'center' }}>
          <Text style={{ fontSize: compact ? 13.5 : 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta, textAlign: 'center' }}>{note}</Text>
        </View>
      )}
    </View>
  );
}
