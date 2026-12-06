import type { Food } from '@fitcraft/shared';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { ACCENT, GlassCard } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { ErrorState, PressableScale, Skeleton, Text, TextField } from '@/components/ui';
import { Hairline, useVaultType } from '@/components/vault/VaultUi';
import { shortSourceLabel } from '@/features/track/precise';
import { useFoodSearch, useRecentFoods } from '@/features/track/queries';
import { useTheme } from '@/theme';

const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

function useDebounced(value: string, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Search the food database to swap an item or add one the photo missed. Recent foods show before typing. */
export function FoodPickSheet({ visible, title, initialQuery = '', onClose, onPick }: { visible: boolean; title: string; initialQuery?: string; onClose: () => void; onPick: (food: Food) => void }) {
  const t = useTheme();
  const type = useVaultType();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState(initialQuery);
  const q = useDebounced(query, 300);
  const search = useFoodSearch(q);
  const recent = useRecentFoods();
  const searching = q.trim().length >= 2;
  const active = searching ? search : recent;
  const data = (searching ? search.data : recent.data) ?? [];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
      <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined} pointerEvents="box-none">
        <View style={{ paddingHorizontal: 10, paddingBottom: insets.bottom + 10 }}>
          <GlassCard radius={32} style={{ height: 560, maxHeight: '100%', paddingTop: 10 }}>
            <View style={styles.grabber} />
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 6, gap: 10 }}>
              <Text accessibilityRole="header" style={{ flex: 1, fontFamily: t.font.family.semibold, fontSize: 19, lineHeight: 25, color: INK.title }}>
                {title}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={styles.close}>
                <Icon name="close" size={20} color={INK.muted} />
              </Pressable>
            </View>
            <View style={{ paddingHorizontal: 20, paddingTop: 4 }}>
              <TextField
                label="Search foods"
                value={query}
                onChangeText={setQuery}
                placeholder="e.g. dal, rice, roti, banana"
                autoFocus
                autoCorrect={false}
                returnKeyType="search"
                style={noWebOutline}
                right={search.isFetching ? <ActivityIndicator color={INK.meta} /> : <Icon name="search" size={18} color={INK.meta} />}
              />
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20 }} keyboardShouldPersistTaps="handled">
              {data.length ? (
                <View>
                  <Text style={[type.meta, { paddingBottom: 4 }]}>{searching ? `${data.length} ${data.length === 1 ? 'result' : 'results'}` : 'Recent foods'}</Text>
                  {data.map((f, i) => (
                    <View key={f.id}>
                      {i ? <Hairline /> : null}
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel={`${f.name}, ${Math.round(f.per100g.kcal)} kcal per 100 grams`}
                        onPress={() => onPick(f)}
                        haptic="light"
                        scaleTo={0.985}
                        style={styles.row}
                      >
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <Text numberOfLines={1} style={type.rowTitle}>
                            {f.name}
                          </Text>
                          <Text numberOfLines={1} style={type.meta}>
                            {[f.localNames.slice(0, 2).join(' · '), `${Math.round(f.per100g.kcal)} kcal / 100 g`, shortSourceLabel(f.dataSource)].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                        <Icon name="plus" size={18} color={ACCENT.ink} strokeWidth={2.4} />
                      </PressableScale>
                    </View>
                  ))}
                </View>
              ) : active.isLoading && (searching || !recent.data) ? (
                <View style={{ gap: 18, paddingTop: 8 }} accessibilityLabel="Loading foods">
                  {[0, 1, 2].map((i) => (
                    <View key={i} style={{ gap: 8 }}>
                      <Skeleton width="55%" height={16} />
                      <Skeleton width="75%" height={13} />
                    </View>
                  ))}
                </View>
              ) : active.isError ? (
                <ErrorState error={active.error} onRetry={() => void active.refetch()} title="Couldn't search foods" />
              ) : searching ? (
                <Text style={[type.body, { paddingTop: 8 }]}>No foods match “{q.trim()}”. Try a simpler or local name, like “chapati” for roti.</Text>
              ) : (
                <Text style={[type.body, { paddingTop: 8 }]}>Type at least 2 letters to search the food database.</Text>
              )}
            </ScrollView>
          </GlassCard>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,7,10,0.55)' },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
});
