import type { FoodQuestion, PreciseFoodEstimate } from '@fitcraft/shared';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { ACCENT, GlassCard, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Chip, PressableScale, Text } from '@/components/ui';
import { Hairline, Tag, useVaultType, Well } from '@/components/vault/VaultUi';
import {
  CONFIDENCE_WORDS,
  dataSourceLabel,
  gramsRange,
  householdWords,
  itemNutrients,
  portionLine,
  roughKcal,
  shortSourceLabel,
  sliderBounds,
  type FoodSourceRef,
  type MealSum,
  type ReviewItem,
} from '@/features/track/precise';
import { useTheme } from '@/theme';

/** The item's number: the same on the photo and in the list. */
export function ItemNumber({ n, onPhoto }: { n: number; onPhoto?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.num, onPhoto ? styles.numOnPhoto : null]}>
      <Text style={{ fontFamily: t.font.family.metricStrong, fontSize: 13, lineHeight: 16, color: '#F4F8FC', fontVariant: ['tabular-nums'] }}>{n}</Text>
    </View>
  );
}

/** Where the item's nutrients come from: the server's own words when it still applies, else the chosen food's database. */
export function itemSource(it: ReviewItem): string | null {
  const s = it.server;
  if (s && it.food && s.match && s.match.id === it.food.id && s.source) return s.source;
  return it.food ? it.food.dataSource : (s?.source ?? null);
}

// ---------------------------------------------------------------- (1) photo and summary

/**
 * The meal photo with each item's number in list order (no boxes: the
 * numbers match the rows below), the side photo small in the corner, and the
 * one-line summary under it.
 */
export function PhotoSummary({ photoUri, sideUri, summary, items }: { photoUri: string | null; sideUri: string | null; summary: string; items: { n: number; name: string }[] }) {
  const t = useTheme();
  const type = useVaultType();
  return (
    <View style={{ gap: 14 }}>
      {photoUri ? (
        <View style={styles.photo}>
          <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityLabel="Your meal photo" />
          <View style={styles.markers} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {items.slice(0, 8).map((m) => (
              <View key={m.n} style={styles.marker}>
                <ItemNumber n={m.n} onPhoto />
                <Text numberOfLines={1} style={{ maxWidth: 120, fontFamily: t.font.family.medium, fontSize: 13, lineHeight: 17, color: '#F4F8FC' }}>
                  {m.name}
                </Text>
              </View>
            ))}
          </View>
          {sideUri ? <Image source={{ uri: sideUri }} style={styles.side} contentFit="cover" accessibilityLabel="Your side photo" /> : null}
        </View>
      ) : null}
      <View style={{ gap: 4, paddingHorizontal: 2 }}>
        <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3, color: INK.title }}>
          {summary}
        </Text>
        <Text style={type.meta}>AI estimate · you check it before saving</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- (2) totals hero

function Macro({ label, grams }: { label: string; grams: number | null }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, gap: 2 }} accessible accessibilityLabel={`${label}: ${grams == null ? 'not known' : `${Math.round(grams)} grams`}`}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
        <Text style={{ fontFamily: t.font.family.metric, fontSize: 24, lineHeight: 30, color: INK.title, fontVariant: ['tabular-nums'] }}>{grams == null ? '—' : Math.round(grams)}</Text>
        <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>g</Text>
      </View>
      <Text style={{ fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: INK.meta }}>{label}</Text>
    </View>
  );
}

const CONFIDENCE_ICON: Record<PreciseFoodEstimate['confidence'], IconName> = { high: 'check', medium: 'info', low: 'alert' };

/** "≈ 520 kcal · likely 440–600", the three macros, and how sure the estimate is, in words. */
export function TotalsHero({ sum, confidence, allSetByYou }: { sum: MealSum; confidence: PreciseFoodEstimate['confidence']; allSetByYou: boolean }) {
  const t = useTheme();
  const kcal = roughKcal(sum.kcal);
  const low = roughKcal(sum.low);
  const high = roughKcal(sum.high);
  const ranged = high > low;
  const words = allSetByYou ? 'Amounts set by you' : CONFIDENCE_WORDS[confidence];
  const iconColor = allSetByYou || confidence === 'high' ? TONE.reward.ink : confidence === 'low' ? t.colors.warning : INK.muted;
  return (
    <GlassCard tone="calm" radius={32} style={{ padding: 22, gap: 18 }}>
      <View accessible accessibilityLabel={`About ${kcal} kcal${ranged ? `, likely ${low} to ${high}` : ''}`} style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
          <Text style={{ fontFamily: t.font.family.dot, fontSize: 48, lineHeight: 56, color: INK.title, fontVariant: ['tabular-nums'] }}>≈ {kcal.toLocaleString()}</Text>
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: INK.muted }}>kcal</Text>
        </View>
        {ranged ? (
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 21, color: INK.body }}>
            likely <Text style={{ fontFamily: t.font.family.metric, fontSize: 15, lineHeight: 21, color: INK.title }}>{low.toLocaleString()}–{high.toLocaleString()}</Text> kcal
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Macro label="Protein" grams={sum.proteinG} />
        <Macro label="Carbs" grams={sum.carbsG} />
        <Macro label="Fat" grams={sum.fatG} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name={allSetByYou ? 'check' : CONFIDENCE_ICON[confidence]} size={16} color={iconColor} />
        <Text style={{ flex: 1, fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: INK.body }}>{words}</Text>
      </View>
      {sum.missing ? (
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: INK.meta }}>
          {sum.missing === 1 ? '1 item isn’t counted yet: pick its food below.' : `${sum.missing} items aren’t counted yet: pick their foods below.`}
        </Text>
      ) : null}
    </GlassCard>
  );
}

// ---------------------------------------------------------------- (3) item rows

/** A clean row: number, name (local name), "2 rotis · 70 g (60–85 g)", the source, and kcal. Tap for the detail. */
export function ItemRow({ n, item, onPress }: { n: number; item: ReviewItem; onPress: () => void }) {
  const t = useTheme();
  const type = useVaultType();
  const n100 = itemNutrients(item);
  const src = shortSourceLabel(itemSource(item));
  const usual = !item.edited && item.server?.personalDefault;
  const portion = portionLine(item);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${n}. ${item.name}${item.localName ? `, ${item.localName}` : ''}. ${portion}. ${n100 ? `${n100.kcal} kcal` : 'Not counted yet'}${src ? `. Source ${src}` : ''}${usual ? '. Your usual portion' : ''}`}
      accessibilityHint="Opens the item to adjust, swap or remove it"
      onPress={onPress}
      haptic="light"
      scaleTo={0.985}
      style={styles.row}
    >
      <ItemNumber n={n} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={2} style={type.rowTitle}>
          {item.name}
          {item.localName ? <Text style={{ fontFamily: t.font.family.regular, color: INK.muted }}> ({item.localName})</Text> : null}
        </Text>
        <Text numberOfLines={1} style={[type.meta, { color: INK.body }]}>
          {portion}
        </Text>
        <Text numberOfLines={1} style={type.meta}>
          {n100 ? (src ?? 'Food database') : 'Not in the food database yet · tap to pick'}
          {usual ? ' · Your usual portion' : ''}
          {item.savedEntryId ? ' · Saved' : ''}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        {n100 ? (
          <Text style={type.number}>
            {n100.kcal}
            <Text style={type.meta}> kcal</Text>
          </Text>
        ) : (
          <Icon name="alert" size={18} color={t.colors.warning} />
        )}
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/** A quiet action row at the end of the list ("Add an item", "Didn't finish?"). */
export function ActionRow({ icon, tone, title, body, onPress, busy }: { icon: IconName; tone?: 'calm' | 'action'; title: string; body?: string; onPress: () => void; busy?: boolean }) {
  const type = useVaultType();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={[title, body].filter(Boolean).join('. ')} onPress={onPress} disabled={busy} haptic="light" scaleTo={0.985} style={styles.row}>
      <Well icon={icon} tone={tone} size={36} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={type.rowTitle}>{title}</Text>
        {body ? <Text style={type.meta}>{body}</Text> : null}
      </View>
      {busy ? <ActivityIndicator color={ACCENT.ink} /> : <Icon name="chevronRight" size={16} color={INK.faint} />}
    </PressableScale>
  );
}

// ---------------------------------------------------------------- the item detail

/** A grams slider with the likely range drawn on the track, and −/+ for fine steps. */
export function PortionSlider({ value, min, max, step, band, onChange, label }: { value: number; min: number; max: number; step: number; band: { low: number; high: number } | null; onChange: (v: number) => void; label: string }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const fromX = (x: number) => clamp(min + (x / Math.max(1, width)) * (max - min));
  const pct = (v: number) => Math.min(1, Math.max(0, (v - min) / (max - min)));
  const gesture = Gesture.Simultaneous(
    Gesture.Pan()
      .runOnJS(true)
      .minDistance(0)
      .activeOffsetX([-4, 4])
      .onBegin((e) => onChange(fromX(e.x)))
      .onUpdate((e) => onChange(fromX(e.x))),
    Gesture.Tap()
      .runOnJS(true)
      .onEnd((e) => onChange(fromX(e.x))),
  );
  const btn = (icon: 'minus' | 'plus', delta: number, a11y: string) => (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={() => onChange(clamp(value + delta))}
      disabled={delta < 0 ? value <= min : value >= max}
      haptic="light"
      scaleTo={0.88}
      style={[styles.step, { opacity: (delta < 0 ? value <= min : value >= max) ? 0.4 : 1 }]}
    >
      <Icon name={icon} size={18} color={INK.title} strokeWidth={2.4} />
    </PressableScale>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      {btn('minus', -step, `Less ${label}`)}
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ min, max, now: value, text: `${value} grams` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => onChange(clamp(value + (e.nativeEvent.actionName === 'increment' ? step : -step)))}
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          style={{ flex: 1, height: 44, justifyContent: 'center' }}
        >
          <View pointerEvents="none" style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
            {band ? <View style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct(band.low) * 100}%`, width: `${(pct(band.high) - pct(band.low)) * 100}%`, backgroundColor: 'rgba(185,171,255,0.42)' }} /> : null}
          </View>
          <View pointerEvents="none" style={[styles.thumb, { left: `${pct(value) * 100}%`, borderColor: ACCENT.ink, ...t.elevation.card }]} />
        </View>
      </GestureDetector>
      {btn('plus', step, `More ${label}`)}
    </View>
  );
}

function fmt(v: number | null, unit: string, digits = 1) {
  if (v == null) return '—';
  const r = digits ? Math.round(v * 10) / 10 : Math.round(v);
  return `${r.toLocaleString()} ${unit}`;
}

/** A small nutrition table for the chosen amount: every number with its unit; unknown values show a dash. */
function NutritionTable({ item }: { item: ReviewItem }) {
  const t = useTheme();
  const n = itemNutrients(item);
  if (!n) return null;
  const rows: [string, string][] = [
    ['Energy', `${n.kcal.toLocaleString()} kcal`],
    ['Protein', fmt(n.proteinG, 'g')],
    ['Carbs', fmt(n.carbsG, 'g')],
    ['Fat', fmt(n.fatG, 'g')],
    ['Fibre', fmt(n.fiberG, 'g')],
    ['Sugar', fmt(n.sugarG, 'g')],
    ['Sodium', fmt(n.sodiumMg, 'mg', 0)],
  ];
  return (
    <View>
      {rows.map(([label, value], i) => (
        <View key={label}>
          {i ? <Hairline /> : null}
          <View style={styles.tableRow} accessible accessibilityLabel={`${label}: ${value === '—' ? 'not known' : value}`}>
            <Text style={{ flex: 1, fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 20, color: INK.body }}>{label}</Text>
            <Text style={{ fontFamily: t.font.family.metric, fontSize: 15, lineHeight: 20, color: value === '—' ? INK.faint : INK.title, fontVariant: ['tabular-nums'] }}>{value}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** A bottom sheet over the review. Gestures inside a Modal need their own root on Android. */
export function ReviewSheet({ visible, onClose, title, children, footer }: { visible: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
        <View style={[styles.sheetWrap, { paddingBottom: insets.bottom + 10 }]} pointerEvents="box-none">
          <GlassCard radius={32} style={{ maxHeight: '88%', paddingTop: 10 }}>
            <View style={styles.grabber} />
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 6, paddingBottom: 6, gap: 10 }}>
              <Text accessibilityRole="header" numberOfLines={2} style={{ flex: 1, fontFamily: t.font.family.semibold, fontSize: 19, lineHeight: 25, color: INK.title }}>
                {title}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={styles.close}>
                <Icon name="close" size={20} color={INK.muted} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 22 }} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
            {footer ? <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}>{footer}</View> : null}
          </GlassCard>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

/**
 * The item detail: the amount (slider over the likely range), how it was
 * judged, a small nutrition table, where the numbers come from, "Is it one of
 * these?" to swap, and Remove.
 */
export function ItemDetail({
  n,
  item,
  visible,
  onClose,
  onChange,
  onSearch,
  onRemove,
}: {
  n: number;
  item: ReviewItem | null;
  visible: boolean;
  onClose: () => void;
  onChange: (patch: Partial<ReviewItem>) => void;
  onSearch: () => void;
  onRemove: () => void;
}) {
  const t = useTheme();
  const type = useVaultType();
  if (!item) return null;
  const bounds = sliderBounds(item);
  const words = householdWords(item);
  const range = gramsRange(item);
  const src = dataSourceLabel(itemSource(item));
  const s = item.server;
  const options = [s?.match ?? null, ...(s?.alternatives ?? []), item.food].filter((f, i, arr): f is NonNullable<typeof f> => !!f && arr.findIndex((x) => x?.id === f.id) === i).slice(0, 5);
  const unsure = !!s && !!item.food && s.match?.id === item.food.id && s.matchScore < 0.5;
  return (
    <ReviewSheet visible={visible} onClose={onClose} title={`${n}. ${item.name}${item.localName ? ` (${item.localName})` : ''}`}>
      <View style={{ gap: 12 }}>
        <View style={{ gap: 2 }}>
          <Text style={{ fontFamily: t.font.family.metric, fontSize: 22, lineHeight: 28, color: INK.title }}>
            {words ? `${words} · ` : ''}
            {Math.round(item.grams)} g
          </Text>
          <Text style={type.meta}>{range ? `Likely ${range.low}–${range.high} g` : item.edited ? 'Amount set by you' : 'Amount as estimated'}</Text>
        </View>
        <PortionSlider
          label="amount in grams"
          value={Math.round(item.grams)}
          min={bounds.min}
          max={bounds.max}
          step={bounds.step}
          band={bounds.band}
          onChange={(g) => onChange({ grams: g, edited: true })}
        />
        {s?.portionBasis && !item.edited ? <Text style={type.meta}>How we judged it: {s.portionBasis}</Text> : null}
        {!item.edited && s?.personalDefault ? <Tag icon="refresh" label="Your usual portion" /> : null}
      </View>

      {item.food ? (
        <View style={{ gap: 8 }}>
          <SectionLabel title="Nutrition" right={`for ${Math.round(item.grams)} g`} />
          <NutritionTable item={item} />
          <Text style={type.meta}>
            {item.food.name}
            {src ? ` · ${src}` : ''}
          </Text>
        </View>
      ) : (
        <Text style={[type.body, { color: INK.body }]}>This food isn’t in the database yet, so it can’t be counted. Pick the closest one below.</Text>
      )}

      <View style={{ gap: 10 }}>
        <SectionLabel title={item.food ? 'Is it one of these?' : 'Pick the food'} />
        {unsure ? <Text style={type.meta}>We’re not sure about this match. Check it here.</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {options.map((f) => (
            <Chip key={f.id} label={f.name} selected={item.food?.id === f.id} onPress={() => onChange({ food: f })} />
          ))}
          <Chip label="Search foods" accessibilityHint="Find a different food in the database" onPress={onSearch} />
        </View>
      </View>

      <PressableScale accessibilityRole="button" accessibilityLabel={`Remove ${item.name} from this meal`} onPress={onRemove} haptic="light" style={styles.remove}>
        <Icon name="trash" size={17} color={t.colors.danger} />
        <Text style={{ fontFamily: t.font.family.medium, fontSize: 15, lineHeight: 20, color: t.colors.danger }}>Remove from this meal</Text>
      </PressableScale>
    </ReviewSheet>
  );
}

// ---------------------------------------------------------------- (4) questions

/** Up to three taps that refine the numbers (no new AI call). */
export function QuestionChips({ questions, answers, pending, onAnswer }: { questions: FoodQuestion[]; answers: Record<string, string>; pending: boolean; onAnswer: (id: string, option: string) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: 22 }}>
      {questions.map((q) => {
        const chosen = answers[q.id] ?? q.defaultOptionId;
        return (
          <View key={q.id} style={{ gap: 10 }} accessibilityRole="radiogroup" accessibilityLabel={q.text}>
            <Text style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 22, color: INK.title }}>{q.text}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {q.options.map((o) => (
                <Chip key={o.id} label={o.label} selected={chosen === o.id} disabled={pending} onPress={() => chosen !== o.id && onAnswer(q.id, o.id)} />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------- (6) how we worked this out

const KNOWN_LICENCE: Record<string, { licence: string; url: string }> = {
  'USDA FoodData Central': { licence: 'Public domain (CC0 1.0)', url: 'https://fdc.nal.usda.gov/' },
  'Open Food Facts': { licence: 'Open Database License (ODbL)', url: 'https://world.openfoodfacts.org/' },
};

/** The method line and the data sources with their licences, quietly at the end. */
export function HowWeWorked({ method, sources, itemSources }: { method: string; sources: FoodSourceRef[]; itemSources: string[] }) {
  const t = useTheme();
  const type = useVaultType();
  const list: FoodSourceRef[] = sources.length
    ? sources
    : itemSources.map((name) => ({ name, licence: KNOWN_LICENCE[name]?.licence ?? '', url: KNOWN_LICENCE[name]?.url ?? '' }));
  return (
    <View style={{ gap: 12 }}>
      <SectionLabel title="How we worked this out" />
      {/* The short version first; the full method follows, quieter. */}
      <Text style={[type.body, { color: INK.body }]}>The AI names the foods and judges portions. Every nutrient comes from these databases, never from the AI.</Text>
      <Text style={[type.meta, { lineHeight: 19 }]}>{method}</Text>
      {list.length ? (
        <View>
          {list.map((r, i) => (
            <View key={`${r.name}-${i}`}>
              {i ? <Hairline /> : null}
              <PressableScale
                accessibilityRole={r.url ? 'link' : 'text'}
                accessibilityLabel={`${r.name}${r.licence ? `, ${r.licence}` : ''}`}
                disabled={!r.url}
                onPress={() => void WebBrowser.openBrowserAsync(r.url).catch(() => undefined)}
                style={{ minHeight: 48, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: t.font.family.medium, fontSize: 15, lineHeight: 20, color: INK.body }}>{r.name}</Text>
                  {r.licence ? <Text style={type.meta}>{r.licence}</Text> : null}
                </View>
                {r.url ? <Icon name="arrowUpRight" size={15} color={INK.faint} /> : null}
              </PressableScale>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  num: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  numOnPhoto: { width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(14,15,18,0.72)' },
  photo: { height: 260, borderRadius: 28, overflow: 'hidden', backgroundColor: '#1C1E23' },
  markers: { position: 'absolute', left: 12, right: 12, bottom: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  marker: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingLeft: 4, paddingRight: 10, borderRadius: 16, backgroundColor: 'rgba(14,15,18,0.66)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  side: { position: 'absolute', top: 12, right: 12, width: 64, height: 64, borderRadius: 16, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.7)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 },
  step: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  thumb: { position: 'absolute', marginLeft: -13, width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF', borderWidth: 6 },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 38, paddingVertical: 6 },
  remove: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, alignSelf: 'flex-start' },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,7,10,0.55)' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
