import { useEffect, useRef, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import Animated, { FadeInDown, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { MatteGlass, TONE, WELL } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

const INK = { hi: '#F4F8FC', body: '#C8D3E0', muted: '#A9B6C6', off: '#9AA8BA' };
const H = 44;

/** One control row: a short label on the left, the control filling the rest. */
export function ControlRow({ label, children }: { label: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.row}>
      <Text style={{ width: 68, fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 18, color: INK.muted }}>{label}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </View>
  );
}

export interface Choice<T extends string> {
  key: T;
  label: string;
  icon?: IconName;
  hint?: string;
}

/**
 * Options cut into the surface; the chosen one rises out of it (the same
 * matte as NeuSegment). Scrolls sideways when the options don't fit, and keeps
 * the chosen one in view. Pressing the chosen one again still calls `onPress`
 * (the camera opens again for a retake).
 */
export function ChoiceTrack<T extends string>({ options, value, onPress, accessibilityLabel, scroll = false }: { options: readonly Choice<T>[]; value: T; onPress: (key: T) => void; accessibilityLabel: string; scroll?: boolean }) {
  const t = useTheme();
  const ref = useRef<ScrollViewInstance>(null);
  const xs = useRef<Partial<Record<T, number>>>({});
  useEffect(() => {
    const x = xs.current[value];
    if (scroll && x != null) ref.current?.scrollTo({ x: Math.max(0, x - 24), animated: true });
  }, [value, scroll]);

  const cells = options.map((o) => {
    const on = o.key === value;
    const content = (
      <View style={styles.cellInner}>
        {o.icon ? <Icon name={o.icon} size={16} color={on ? INK.hi : INK.off} /> : null}
        <Text numberOfLines={1} style={{ fontSize: 13.5, lineHeight: 18, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? INK.hi : INK.off }}>
          {o.label}
        </Text>
      </View>
    );
    return (
      <Pressable
        key={o.key}
        accessibilityRole="tab"
        accessibilityLabel={o.label}
        accessibilityHint={o.hint}
        accessibilityState={{ selected: on }}
        onLayout={(e) => {
          xs.current[o.key] = e.nativeEvent.layout.x;
        }}
        onPress={() => onPress(o.key)}
        style={scroll ? null : { flex: 1 }}
      >
        {on ? (
          <MatteGlass radius={(H - 8) / 2} style={[styles.cell, scroll ? styles.cellScroll : null]}>
            {content}
          </MatteGlass>
        ) : (
          <View style={[styles.cell, scroll ? styles.cellScroll : null]}>{content}</View>
        )}
      </Pressable>
    );
  });

  return (
    <View accessibilityRole="tablist" accessibilityLabel={accessibilityLabel} style={styles.track}>
      {scroll ? (
        <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4, padding: 4 }}>
          {cells}
        </ScrollView>
      ) : (
        <View style={{ flexDirection: 'row', gap: 4, padding: 4 }}>{cells}</View>
      )}
    </View>
  );
}

export interface NoticeSpec {
  tone: 'success' | 'warning' | 'info';
  text: string;
  action?: { label: string; onPress: () => void };
  /** Changes when the same words should play the success tick again. */
  id: number;
}

/** A short message above the actions: saved, posted, or what to do when access is off. */
export function Notice({ notice, onClose }: { notice: NoticeSpec; onClose: () => void }) {
  const t = useTheme();
  return (
    <Animated.View
      key={notice.id}
      entering={FadeInDown.duration(220).reduceMotion(ReduceMotion.System)}
      exiting={FadeOut.duration(160).reduceMotion(ReduceMotion.System)}
      accessibilityLiveRegion="polite"
      style={styles.notice}
    >
      {notice.tone === 'success' ? (
        <AnimatedIcon preset="success" size={22} color={TONE.reward.ink} />
      ) : (
        <Icon name={notice.tone === 'warning' ? 'alert' : 'info'} size={20} color={notice.tone === 'warning' ? t.colors.warning : INK.muted} />
      )}
      <Text style={{ flex: 1, fontFamily: t.font.family.medium, fontSize: 14.5, lineHeight: 20, color: INK.hi }}>{notice.text}</Text>
      {notice.action ? (
        <Pressable accessibilityRole="button" accessibilityLabel={notice.action.label} onPress={notice.action.onPress} hitSlop={8} style={styles.noticeAction}>
          <Text style={{ fontFamily: t.font.family.semibold, fontSize: 14.5, lineHeight: 20, color: TONE.action.ink }}>{notice.action.label}</Text>
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onClose} hitSlop={10} style={styles.noticeClose}>
        <Icon name="close" size={16} color={INK.muted} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { minHeight: H, borderRadius: H / 2, backgroundColor: '#0B111B', borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)', boxShadow: WELL, overflow: 'hidden' },
  cell: { height: H - 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  cellScroll: { paddingHorizontal: 16 },
  cellInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingLeft: 14, paddingRight: 6, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', marginBottom: 10 },
  noticeAction: { minHeight: 36, paddingHorizontal: 6, justifyContent: 'center' },
  noticeClose: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
