import { createFoodEntrySchema, MEALS, type CreateFoodEntryInput, type Food, type Meal, type PreciseFoodEstimate } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FoodPickSheet } from '@/components/food-photo/FoodPickSheet';
import { ActionRow, HowWeWorked, ItemDetail, ItemRow, itemSource, PhotoSummary, QuestionChips, TotalsHero } from '@/components/food-photo/Review';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton, NeuSegment } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { ActionMenu, Button, EmptyState, Enter, InlineMessage, PressableScale, Text } from '@/components/ui';
import { Hairline, useVaultType } from '@/components/vault/VaultUi';
import { useToday } from '@/features/me/queries';
import { MEAL_LABELS } from '@/features/track/draftStore';
import { compressMealPhoto, pickMealPhoto, type PickSource } from '@/features/track/photo';
import {
  dataSourceLabel,
  entryAmount,
  estimateExtras,
  failureKind,
  foodPhotoKeys,
  isMissingEndpoint,
  itemExtras,
  itemNutrients,
  mealTotals,
  mergeEstimate,
  useMealAnswers,
  useMealLeftovers,
  updateReview,
  usePreciseDraft,
  type ReviewItem,
} from '@/features/track/precise';
import { useCreateFoodEntry } from '@/features/track/queries';
import { errorMessage } from '@/lib/api';
import { useKeyedIdempotency } from '@/lib/idempotency';
import { useTheme } from '@/theme';

/** "Dal tadka" → "dal tadka" in a sentence; acronyms ("BLT") stay as they are. */
const inSentence = (s: string) => (s.length > 1 && s[1] === s[1]!.toLowerCase() ? s[0]!.toLowerCase() + s.slice(1) : s);

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function failureText(e: unknown): string {
  switch (failureKind(e)) {
    case 'offline':
      return "You're offline. Try again when you're back online.";
    case 'quota':
      return "You've used today's photo estimates. They reset tomorrow.";
    case 'ai_off':
    case 'failed':
      return "That couldn't be worked out right now. Your estimate is unchanged.";
    default:
      return errorMessage(e);
  }
}

/**
 * Check the meal before it reaches the diary, in a fixed order: the photo and
 * a one-line summary; the totals; the items (tap one for its detail); the
 * questions; Save; and, quietly, how the numbers were worked out.
 */
export default function ReviewMeal() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ date?: string }>();
  const { today } = useToday();
  const draft = usePreciseDraft();
  const create = useCreateFoodEntry();
  const answersM = useMealAnswers();
  const leftoversM = useMealLeftovers();
  const keys = useKeyedIdempotency();

  // The review lives in the draft store, so stepping away (to eat, then snap the leftovers) keeps every edit.
  const current = draft.review?.current ?? null;
  const items = useMemo(() => draft.review?.items ?? [], [draft.review]);
  const meal: Meal = draft.review?.meal ?? draft.meal ?? 'lunch';
  const setItems = (fn: (prev: ReviewItem[]) => ReviewItem[]) => updateReview((r) => ({ items: fn(r.items) }));
  const setCurrent = (e: PreciseFoodEstimate) => updateReview(() => ({ current: e }));
  const setMeal = (m: Meal) => updateReview(() => ({ meal: m }));
  const [leaving, setLeaving] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [pick, setPick] = useState<{ mode: 'swap' | 'add'; key: string; query: string } | null>(null);
  const [lastRemoved, setLastRemoved] = useState<string | null>(null);
  const [pendingAnswers, setPendingAnswers] = useState<Record<string, string> | null>(null);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [leftMenu, setLeftMenu] = useState(false);
  const [leftover, setLeftover] = useState<{ before: ReviewItem[]; beforeEstimate: PreciseFoodEstimate; share: number } | null>(null);
  const [leftError, setLeftError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});

  const visible = useMemo(() => items.filter((i) => !i.removed), [items]);
  const sum = useMemo(() => mealTotals(items), [items]);
  const date = draft.date ?? params.date ?? today;

  if (!current) {
    // After Save or Discard the screen closes; show the plain canvas, not "nothing to check".
    if (leaving) return <FrostPage title="Check your meal" hideBack>{null}</FrostPage>;
    return (
      <FrostPage title="Check your meal" fallback="/track">
        <EmptyState
          icon="camera"
          title="Nothing to check"
          body="Photograph a meal and its estimate appears here for you to check before saving."
          action={{ label: 'Snap your plate', onPress: () => router.replace({ pathname: '/track/photo', params: { date } }) }}
          secondaryAction={{ label: 'Back to food and water', onPress: () => router.replace('/track') }}
        />
      </FrostPage>
    );
  }

  const estimateId = current.estimateId;
  const extras = estimateExtras(current);
  const changed = meal !== draft.meal || items.some((i) => i.removed || i.index == null || (!!i.server?.match && i.food?.id !== i.server.match.id));
  const summary = !changed && extras.summary ? extras.summary : `${MEAL_LABELS[meal]}: ${joinNames(visible.map((i) => inSentence(i.name)))}`;
  const open = items.find((i) => i.key === openKey) ?? null;
  const openN = open ? visible.indexOf(open) + 1 : 0;
  const toSave = visible.filter((i) => !i.savedEntryId);
  const savedCount = visible.length - toSave.length;
  const uncounted = toSave.filter((i) => !itemNutrients(i));
  const allSetByYou = visible.length > 0 && visible.every((i) => i.edited || i.index == null);
  const itemSources = [...new Set(visible.map((i) => dataSourceLabel(itemSource(i))).filter((s): s is string => !!s))];
  const answers = pendingAnswers ?? current.answers;

  const update = (key: string, patch: Partial<ReviewItem>) =>
    setItems((list) =>
      list.map((i) => {
        if (i.key !== key) return i;
        const next = { ...i, ...patch };
        // A different food takes its own name; going back to the AI's match restores what it saw.
        if (patch.food && patch.food.id !== i.food?.id) {
          const back = i.server?.match?.id === patch.food.id;
          next.name = back ? i.server!.name : patch.food.name;
          next.localName = back ? (i.server!.localName && i.server!.localName.toLowerCase() !== i.server!.name.toLowerCase() ? i.server!.localName : null) : null;
        }
        return next;
      }),
    );

  const remove = (key: string) => {
    update(key, { removed: true });
    setOpenKey(null);
    setLastRemoved(key);
  };

  const onPicked = (food: Food) => {
    if (!pick) return;
    if (pick.mode === 'swap') update(pick.key, { food });
    else {
      const def = food.measures.find((m) => m.isDefault) ?? food.measures[0];
      const grams = Math.max(1, Math.round(def?.grams ?? 100));
      setItems((list) => [...list, { key: `added-${food.id}-${list.length}`, index: null, name: food.name, localName: null, food, grams, edited: true, removed: false, server: null }]);
    }
    setPick(null);
  };

  const answer = (qid: string, option: string) => {
    const next = { ...current.answers, ...(pendingAnswers ?? {}), [qid]: option };
    setPendingAnswers(next);
    setAnswerError(null);
    answersM.mutate(
      { estimateId, answers: next },
      {
        onSuccess: (e) => {
          setItems((prev) => mergeEstimate(prev, e, 'answers'));
          setCurrent(e);
          setPendingAnswers(null);
        },
        onError: (e) => {
          setPendingAnswers(null);
          setAnswerError(isMissingEndpoint(e) ? 'These questions can’t be applied yet. Adjust the amounts in each item instead.' : failureText(e));
        },
      },
    );
  };

  const snapLeftovers = async (source: PickSource) => {
    setLeftError(null);
    try {
      // Let the choice menu finish closing before the camera or gallery opens over it.
      await new Promise((r) => setTimeout(r, 350));
      const asset = await pickMealPhoto(source);
      if (!asset) return;
      const photo = await compressMealPhoto({ uri: asset.uri, width: asset.width, height: asset.height });
      const before = items;
      const beforeEstimate = current;
      const beforeKcal = sum.kcal;
      leftoversM.mutate(
        { estimateId, image: { base64: photo.base64, mediaType: photo.mediaType } },
        {
          onSuccess: (e) => {
            const merged = mergeEstimate(before, e, 'leftovers');
            setItems(() => merged);
            setCurrent(e);
            setLeftover({ before, beforeEstimate, share: beforeKcal > 0 ? mealTotals(merged).kcal / beforeKcal : 1 });
          },
          onError: (e) => setLeftError(isMissingEndpoint(e) ? 'Leftover photos aren’t available yet. Lower the amounts in each item instead.' : failureText(e)),
        },
      );
    } catch (e) {
      setLeftError(errorMessage(e));
    }
  };

  const undoLeftovers = () => {
    if (!leftover) return;
    setItems(() => leftover.before);
    setCurrent(leftover.beforeEstimate);
    setLeftover(null);
  };

  const save = async () => {
    if (uncounted.length || !toSave.length) return;
    setSaving(true);
    const errors: Record<string, string> = {};
    for (const it of toSave) {
      const n = itemNutrients(it)!;
      const fromAi = it.index != null;
      const household = it.server ? itemExtras(it.server).household : null;
      const amount = entryAmount(it.food, it.grams, household?.unit ?? it.server?.estUnit);
      const input: CreateFoodEntryInput = {
        idempotencyKey: keys.get(it.key),
        localDate: date,
        meal,
        foodId: it.food?.id,
        customName: it.food ? undefined : it.name.slice(0, 120),
        quantity: amount.quantity,
        measureId: amount.measureId,
        unit: amount.unit.slice(0, 30),
        grams: Math.round(it.grams * 10) / 10,
        nutrients: { kcal: n.kcal, proteinG: n.proteinG, carbsG: n.carbsG, fatG: n.fatG, fiberG: n.fiberG },
        source: fromAi ? (draft.photoUri ? 'photo_ai' : 'text_ai') : 'search',
        isEstimate: fromAi,
        // Only items the AI found carry the estimate, so the member's usual portions learn from what they confirmed.
        aiEstimateId: fromAi ? estimateId : undefined,
        note: fromAi && it.food && it.name !== it.food.name ? `Seen as: ${it.name}`.slice(0, 500) : undefined,
      };
      const parsed = createFoodEntrySchema.safeParse(input);
      if (!parsed.success) {
        errors[it.key] = parsed.error.issues[0]?.message ?? 'This item needs a check';
        continue;
      }
      try {
        const entry = await create.mutateAsync(parsed.data);
        setItems((list) => list.map((x) => (x.key === it.key ? { ...x, savedEntryId: entry.id } : x)));
      } catch (e) {
        errors[it.key] = errorMessage(e);
      }
    }
    setSaveErrors(errors);
    setSaving(false);
    if (!Object.keys(errors).length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: foodPhotoKeys.usualMeals });
      setLeaving(true);
      router.dismissTo('/track');
      draft.clear();
    }
  };

  const discard = () => {
    setLeaving(true);
    router.dismissTo('/track');
    draft.clear();
  };

  const retake = () => router.replace({ pathname: '/track/photo', params: { date, meal } });
  const removedItem = lastRemoved ? items.find((i) => i.key === lastRemoved && i.removed) : null;
  const tip = !current.photoCheck.ok ? (current.photoCheck.tip ?? 'The photo was hard to read, so the numbers are rougher than usual.') : null;
  const failedNames = Object.keys(saveErrors)
    .map((k) => items.find((i) => i.key === k)?.name)
    .filter(Boolean);

  return (
    <FrostPage title="Check your meal" fallback="/track" contentStyle={{ gap: 34 }}>
      {/* (1) The photo and the one-line summary. */}
      <Enter>
        <View style={{ gap: 14 }}>
          <PhotoSummary photoUri={draft.photoUri} sideUri={draft.sideUri} summary={summary} items={visible.filter((i) => i.index != null).map((i) => ({ n: visible.indexOf(i) + 1, name: i.name }))} />
          {tip ? (
            <View style={{ gap: 10 }}>
              <InlineMessage tone="warning" text={tip} />
              {draft.photoUri ? <NeuButton label="Retake the photo" icon="camera" onPress={retake} /> : null}
            </View>
          ) : null}
        </View>
      </Enter>

      {/* (2) The totals. */}
      <Enter index={1}>
        <TotalsHero sum={sum} confidence={current.confidence} allSetByYou={allSetByYou} />
      </Enter>

      {/* (3) The items. */}
      <Enter index={2}>
        <View style={{ gap: 4 }}>
          <SectionLabel title="On your plate" right={visible.length ? 'Tap an item to adjust' : undefined} style={{ marginHorizontal: 2 }} />
          <View>
            {visible.map((it, i) => (
              <View key={it.key}>
                {i ? <Hairline inset={42} /> : null}
                <ItemRow n={i + 1} item={it} onPress={() => setOpenKey(it.key)} />
                {saveErrors[it.key] ? <InlineMessage text={`Not saved: ${saveErrors[it.key]}`} /> : null}
              </View>
            ))}
            {!visible.length ? <Text style={[type.body, { paddingVertical: 12 }]}>Nothing left on this plate. Add an item, or discard this estimate.</Text> : null}
            <Hairline inset={visible.length ? 42 : 0} />
            <ActionRow icon="plus" tone="action" title="Add an item" body="Something the photo missed" onPress={() => setPick({ mode: 'add', key: 'add', query: '' })} />
            {!draft.legacy && draft.photoUri ? (
              <>
                <Hairline inset={42} />
                <ActionRow
                  icon="camera"
                  tone="calm"
                  title={leftoversM.isPending ? 'Comparing with your first photo…' : "Didn't finish it?"}
                  body={leftoversM.isPending ? undefined : 'Snap what’s left and only what you ate is counted'}
                  busy={leftoversM.isPending}
                  onPress={() => (Platform.OS === 'web' ? void snapLeftovers('library') : setLeftMenu(true))}
                />
              </>
            ) : null}
          </View>
          {removedItem ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
              <Text style={[type.meta, { flex: 1 }]}>Removed {removedItem.name}</Text>
              <PressableScale accessibilityRole="button" accessibilityLabel={`Undo removing ${removedItem.name}`} haptic="light" hitSlop={10} onPress={() => {
                  update(removedItem.key, { removed: false });
                  setLastRemoved(null);
                }} style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={type.link}>Undo</Text>
              </PressableScale>
            </View>
          ) : null}
          {leftover ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
              <Text style={[type.meta, { flex: 1, color: INK.body }]}>Leftovers counted · you ate about {Math.round(Math.min(1, leftover.share) * 100)}%</Text>
              <PressableScale accessibilityRole="button" accessibilityLabel="Undo the leftovers change" haptic="light" hitSlop={10} onPress={undoLeftovers} style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={type.link}>Undo</Text>
              </PressableScale>
            </View>
          ) : null}
          {leftError ? <InlineMessage tone="warning" text={leftError} /> : null}
        </View>
      </Enter>

      {/* (4) The questions. */}
      {current.questions.length || draft.notes.length ? (
        <Enter index={3}>
          <View style={{ gap: 14 }}>
            <SectionLabel title="Quick questions" right={answersM.isPending ? 'Updating…' : undefined} style={{ marginHorizontal: 2 }} />
            {current.questions.length ? <QuestionChips questions={current.questions} answers={answers} pending={answersM.isPending} onAnswer={answer} /> : null}
            {draft.notes.length ? (
              <View style={{ gap: 6 }}>
                {draft.notes.map((q) => (
                  <Text key={q} style={type.body}>
                    {q}
                  </Text>
                ))}
                <Text style={type.meta}>Adjust the items above to match your answers.</Text>
              </View>
            ) : null}
            {answerError ? <InlineMessage tone="warning" text={answerError} /> : null}
          </View>
        </Enter>
      ) : null}

      {/* (5) Save. */}
      <View style={{ gap: 14 }}>
        <View style={{ gap: 10 }}>
          <Text style={[type.label, { color: INK.muted }]}>Save to</Text>
          <NeuSegment accessibilityLabel="Meal" options={MEALS.map((m) => ({ key: m, label: MEAL_LABELS[m] }))} value={meal} onChange={setMeal} />
        </View>
        {uncounted.length ? (
          <InlineMessage tone="warning" text={uncounted.length === 1 ? `Pick a food for ${uncounted[0]!.name}, or remove it, to save.` : 'Pick a food for each item marked with a warning, or remove it, to save.'} />
        ) : null}
        {failedNames.length ? <InlineMessage text={`${savedCount} saved. ${joinNames(failedNames as string[])} ${failedNames.length === 1 ? "wasn't" : "weren't"} saved. Tap Save to try again.`} /> : null}
        <Button
          label={saving ? 'Saving…' : toSave.length ? `Save ${toSave.length} ${toSave.length === 1 ? 'item' : 'items'} · ${sum.kcal.toLocaleString()} kcal` : 'Nothing to save'}
          size="lg"
          disabled={!toSave.length || uncounted.length > 0}
          loading={saving}
          onPress={() => void save()}
        />
        <Button label="Discard this estimate" variant="ghost" disabled={saving} onPress={discard} />
      </View>

      {/* (6) How we worked this out. */}
      <HowWeWorked method={current.method} sources={extras.sources} itemSources={itemSources} />

      <ItemDetail
        n={openN}
        item={open}
        visible={!!open}
        onClose={() => setOpenKey(null)}
        onChange={(patch) => open && update(open.key, patch)}
        onSearch={() => {
          if (!open) return;
          const next = { mode: 'swap' as const, key: open.key, query: open.name };
          setOpenKey(null);
          setTimeout(() => setPick(next), 350);
        }}
        onRemove={() => open && remove(open.key)}
      />
      {pick ? (
        <FoodPickSheet
          key={`${pick.mode}-${pick.key}`}
          visible
          title={pick.mode === 'add' ? 'Add an item' : 'Swap the food'}
          initialQuery={pick.query}
          onClose={() => setPick(null)}
          onPick={onPicked}
        />
      ) : null}
      <ActionMenu
        visible={leftMenu}
        onClose={() => setLeftMenu(false)}
        title="Photo of what's left"
        actions={[
          { label: 'Take a photo', icon: 'camera', onPress: () => void snapLeftovers('camera') },
          { label: 'Choose from gallery', icon: 'image', onPress: () => void snapLeftovers('library') },
        ]}
      />
      <View style={{ height: t.space[2] }} />
    </FrostPage>
  );
}
