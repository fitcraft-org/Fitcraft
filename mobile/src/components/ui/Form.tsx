import { useEffect, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  TextInput,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { Icon } from '@/components/Icon';
import { useTheme } from '@/theme';

import { PressableScale } from './Motion';
import { Text } from './Text';

export interface TextFieldProps extends TextInputProps {
  label: string;
  error?: string | null;
  helper?: string;
  right?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
}

export function TextField({
  label,
  error,
  helper,
  right,
  containerStyle,
  style,
  multiline,
  inputRef,
  ...rest
}: TextFieldProps) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ gap: t.space[1] }, containerStyle]}>
      <Text variant="label" tone="muted" nativeID={`${label}-label`}>
        {label}
      </Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          borderWidth: focused ? 1.5 : 1,
          borderColor: error ? t.colors.danger : focused ? t.colors.accent : t.colors.border,
          borderRadius: t.radius.md,
          backgroundColor: t.colors.surface,
          paddingHorizontal: t.space[4],
          minHeight: multiline ? 104 : 54,
        }}
      >
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          accessibilityHint={error ?? helper}
          placeholderTextColor={t.colors.textSubtle}
          multiline={multiline}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            {
              flex: 1,
              color: t.colors.text,
              fontFamily: t.font.family.regular,
              fontSize: t.font.size.md,
              paddingVertical: t.space[3],
              textAlignVertical: multiline ? 'top' : 'center',
            },
            // The field draws its own focus ring; hide the browser's in the web preview.
            Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
            style,
          ]}
          {...rest}
        />
        {right}
      </View>
      {error ? (
        <Text variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : helper ? (
        <Text variant="caption" tone="subtle">
          {helper}
        </Text>
      ) : null}
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  disabled,
  accessibilityHint,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityHint?: string;
}) {
  const t = useTheme();
  return (
    <PressableScale
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      disabled={disabled || !onPress}
      onPress={onPress}
      haptic="selection"
      scaleTo={0.94}
      style={{
        minHeight: t.touchTarget - 4,
        paddingHorizontal: t.space[4],
        justifyContent: 'center',
        borderRadius: t.radius.pill,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: selected ? t.colors.inverse : t.colors.border,
        backgroundColor: selected ? t.colors.inverse : t.colors.surface,
        opacity: disabled ? 0.5 : 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
      }}
    >
      {selected ? <Icon name="check" size={14} color={t.colors.onInverse} strokeWidth={2.4} /> : null}
      <Text variant="label" style={{ fontFamily: t.font.family.semibold, color: selected ? t.colors.onInverse : t.colors.text }}>
        {label}
      </Text>
    </PressableScale>
  );
}

export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
  multiple,
  label,
  error,
}: {
  options: readonly { value: T; label: string }[];
  value: T | T[] | null | undefined;
  onChange: (v: T) => void;
  multiple?: boolean;
  label?: string;
  error?: string | null;
}) {
  const t = useTheme();
  const isSelected = (v: T) => (multiple ? Array.isArray(value) && value.includes(v) : value === v);
  return (
    <View
      style={{ gap: t.space[2] }}
      accessibilityRole={multiple ? undefined : 'radiogroup'}
      accessibilityLabel={label}
    >
      {label ? (
        <Text variant="label" tone="muted">
          {label}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {options.map((o) => (
          <Chip
            key={o.value}
            label={o.label}
            selected={isSelected(o.value)}
            onPress={() => onChange(o.value)}
          />
        ))}
      </View>
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const segment = options.length ? (width - 8) / options.length : 0;
  const x = useSharedValue(0);
  const spring = t.springs.snappy;
  useEffect(() => {
    x.value = withSpring(index * segment, spring);
  }, [index, segment, x, spring]);
  const indicator = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{
        flexDirection: 'row',
        backgroundColor: t.colors.surface,
        borderRadius: t.radius.pill,
        padding: 4,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: t.colors.border,
      }}
    >
      {width > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: 4,
              bottom: 4,
              left: 4,
              width: segment,
              borderRadius: t.radius.pill,
              overflow: 'hidden',
            },
            indicator,
          ]}
        >
          <View style={{ flex: 1, backgroundColor: t.colors.inverse }} />
        </Animated.View>
      ) : null}
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            style={{
              flex: 1,
              minHeight: 42,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: t.radius.pill,
            }}
          >
            <Text
              variant="smallStrong"
              numberOfLines={1}
              style={{ fontFamily: t.font.family.semibold, color: active ? t.colors.onInverse : t.colors.textMuted }}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ToggleRow({
  label,
  description,
  value,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 56 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong">{label}</Text>
        {description ? (
          <Text variant="small" tone="subtle">
            {description}
          </Text>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={description}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: t.colors.borderStrong, true: t.colors.primary }}
        thumbColor={value ? '#F4F8FC' : t.colors.textMuted}
        // react-native-web ignores thumbColor for the on state.
        {...(Platform.OS === 'web' ? { activeThumbColor: '#FFFFFF' } : null)}
        ios_backgroundColor={t.colors.borderStrong}
      />
    </View>
  );
}

export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  max = 10_000,
  label,
  format,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  label: string;
  format?: (v: number) => string;
}) {
  const t = useTheme();
  const round = (v: number) => Math.round(v * 100) / 100;
  const dec = () => onChange(Math.max(min, round(value - step)));
  const inc = () => onChange(Math.min(max, round(value + step)));
  const btn = (icon: 'minus' | 'plus', onPress: () => void, a11y: string, disabled: boolean) => (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={a11y}
      disabled={disabled}
      onPress={onPress}
      haptic="light"
      scaleTo={0.88}
      style={{
        width: 48,
        height: 48,
        borderRadius: t.radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: t.colors.borderStrong,
        backgroundColor: t.colors.surfaceRaised,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Icon name={icon} size={20} color={t.colors.text} strokeWidth={2.6} />
    </PressableScale>
  );
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: format ? format(value) : String(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'increment' ? inc() : dec())}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}
    >
      {btn('minus', dec, `Decrease ${label}`, value <= min)}
      <Text variant="metric" style={{ minWidth: 80, fontSize: 27, lineHeight: 30 }} align="center">
        {format ? format(value) : value}
      </Text>
      {btn('plus', inc, `Increase ${label}`, value >= max)}
    </View>
  );
}

/** A simple accessible slider (drag or use screen-reader increment/decrement). */
export function Slider({
  value,
  min,
  max,
  step,
  onChange,
  label,
  format,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  label: string;
  format?: (v: number) => string;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const fromX = (x: number) => clamp(min + (x / Math.max(1, width)) * (max - min));
  // Tap or drag anywhere on the track; callbacks run on the JS thread.
  const gesture = Gesture.Simultaneous(
    Gesture.Pan()
      .runOnJS(true)
      .minDistance(0)
      .onBegin((e) => onChange(fromX(e.x)))
      .onUpdate((e) => onChange(fromX(e.x))),
    Gesture.Tap()
      .runOnJS(true)
      .onEnd((e) => onChange(fromX(e.x))),
  );
  const pct = (value - min) / (max - min);
  return (
    <View style={{ gap: t.space[2] }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text variant="label" tone="muted">
          {label}
        </Text>
        <Text variant="smallStrong" style={{ fontVariant: ['tabular-nums'] }}>
          {format ? format(value) : value}
        </Text>
      </View>
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{
            min,
            max,
            now: value,
            text: format ? format(value) : String(value),
          }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) =>
            onChange(clamp(value + (e.nativeEvent.actionName === 'increment' ? step : -step)))
          }
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: t.touchTarget, justifyContent: 'center' }}
        >
          <View
            pointerEvents="none"
            style={{
              height: 6,
              borderRadius: 3,
              backgroundColor: t.colors.track,
              overflow: 'hidden',
            }}
          >
            <View style={{ width: `${pct * 100}%`, height: 6, borderRadius: 3, backgroundColor: t.colors.accent }} />
          </View>
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: `${pct * 100}%`,
              marginLeft: -12,
              width: 26,
              height: 26,
              borderRadius: 13,
              backgroundColor: '#FFFFFF',
              borderWidth: 6,
              borderColor: t.colors.accent,
              ...t.elevation.card,
            }}
          />
        </View>
      </GestureDetector>
    </View>
  );
}
