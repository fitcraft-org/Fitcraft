import { SPORT_CATEGORY_LABEL, SPORT_INFO, SPORTS, type Sport, type SportCategory } from '@fitcraft/shared';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ACCENT } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { PressableScale, Text } from '@/components/ui';
import { recentSports, rememberSport, SPORT_ICON, sportsByCategory } from '@/lib/sports';
import { useTheme } from '@/theme';

/** One sport as a glass tile with its icon; the chosen one takes the accent. */
export function SportChoice({ sport, selected, onPress }: { sport: Sport; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={SPORT_INFO[sport].label}
      haptic="selection"
      scaleTo={0.94}
      onPress={onPress}
      style={[styles.tile, { backgroundColor: selected ? ACCENT.ink : t.colors.surface, borderColor: selected ? ACCENT.ink : t.colors.hairline }]}
    >
      <View style={[styles.tileIcon, { backgroundColor: selected ? 'rgba(255,255,255,0.18)' : t.colors.surfaceRaised }]}>
        <Icon name={SPORT_ICON[sport]} size={22} color={selected ? t.colors.onPrimary : t.colors.text} />
      </View>
      <Text variant="caption" align="center" numberOfLines={2} style={{ color: selected ? t.colors.onPrimary : t.colors.text, fontFamily: t.font.family.semibold }}>
        {SPORT_INFO[sport].label}
      </Text>
    </PressableScale>
  );
}

/**
 * Full sport picker: search, recent choices, and every sport grouped by
 * category. `only` narrows the list (e.g. GPS sports for live recording).
 */
export function SportPicker({ visible, value, onChange, onClose, only, title = 'Choose a sport' }: { visible: boolean; value: Sport; onChange: (s: Sport) => void; onClose: () => void; only?: (s: Sport) => boolean; title?: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<SportCategory | 'all'>('all');
  const allowed = (s: Sport) => (only ? only(s) : true);
  const query = q.trim().toLowerCase();
  const groups = useMemo(
    () =>
      sportsByCategory()
        .map((g) => ({ ...g, sports: g.sports.filter((s) => allowed(s) && (cat === 'all' || g.category === cat) && (!query || SPORT_INFO[s].label.toLowerCase().includes(query))) }))
        .filter((g) => g.sports.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, cat, only],
  );
  const recent = recentSports().filter(allowed);
  const categories = Array.from(new Set(SPORTS.filter(allowed).map((s) => SPORT_INFO[s].category)));

  const choose = (s: Sport) => {
    rememberSport(s);
    onChange(s);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {visible ? (
        <>
          <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} style={StyleSheet.absoluteFill}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }]} onPress={onClose} />
          </Animated.View>
          <Animated.View entering={SlideInDown.springify().damping(22).stiffness(190)} exiting={SlideOutDown.duration(200)} style={[styles.sheet, { backgroundColor: t.colors.sheet, paddingBottom: insets.bottom + 12, top: insets.top + 40 }]}>
            <View style={[styles.handle, { backgroundColor: t.colors.borderStrong }]} />
            <View style={styles.head}>
              <Text variant="heading" style={{ flex: 1 }} accessibilityRole="header">
                {title}
              </Text>
              <PressableScale accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={[styles.close, { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }]}>
                <Icon name="close" size={18} />
              </PressableScale>
            </View>
            <View style={[styles.search, { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }]}>
              <Icon name="search" size={18} color={t.colors.textSubtle} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Search sports"
                placeholderTextColor={t.colors.textSubtle}
                accessibilityLabel="Search sports"
                style={[styles.input, { color: t.colors.text, fontFamily: t.font.family.regular }]}
                autoCorrect={false}
              />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }} style={{ flexGrow: 0, marginHorizontal: -20 }}>
              {(['all', ...categories] as const).map((c) => {
                const on = cat === c;
                return (
                  <PressableScale key={c} accessibilityRole="button" accessibilityState={{ selected: on }} haptic="selection" onPress={() => setCat(c)} style={[styles.chip, { backgroundColor: on ? t.colors.inverse : t.colors.surface, borderColor: on ? t.colors.inverse : t.colors.hairline }]}>
                    <Text variant="smallStrong" style={{ color: on ? t.colors.onInverse : t.colors.textMuted }}>
                      {c === 'all' ? 'All' : SPORT_CATEGORY_LABEL[c]}
                    </Text>
                  </PressableScale>
                );
              })}
            </ScrollView>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 18, paddingBottom: 24 }}>
              {recent.length && !query && cat === 'all' ? (
                <View style={{ gap: 10 }}>
                  <Text variant="overline" tone="subtle">
                    Recent
                  </Text>
                  <View style={styles.grid}>
                    {recent.map((s) => (
                      <SportChoice key={s} sport={s} selected={s === value} onPress={() => choose(s)} />
                    ))}
                  </View>
                </View>
              ) : null}
              {groups.map((g) => (
                <View key={g.category} style={{ gap: 10 }}>
                  <Text variant="overline" tone="subtle">
                    {SPORT_CATEGORY_LABEL[g.category]}
                  </Text>
                  <View style={styles.grid}>
                    {g.sports.map((s) => (
                      <SportChoice key={s} sport={s} selected={s === value} onPress={() => choose(s)} />
                    ))}
                  </View>
                </View>
              ))}
              {groups.length === 0 ? (
                <Text tone="muted" align="center" style={{ paddingVertical: 24 }}>
                  No sport matches “{q}”. Choose Other and give it a title.
                </Text>
              ) : null}
            </ScrollView>
          </Animated.View>
        </>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 20, paddingTop: 10, gap: 14 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3 },
  head: { flexDirection: 'row', alignItems: 'center' },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, borderRadius: 24, paddingHorizontal: 16, borderWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, fontSize: 16, height: 48, outlineStyle: 'none' } as object,
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '31%', minHeight: 104, borderRadius: 22, padding: 10, gap: 8, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  tileIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
