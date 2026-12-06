import { LIFE_STORY_MIN_SECTIONS, LIFE_STORY_PROMPTS, type LifeStory, type LifeStoryMilestone, type LifeStoryPromptKey, type LifeStoryState } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import type { ImagePickerAsset } from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import * as Network from 'expo-network';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { NeuButton } from '@/components/frost/Matte';
import { DetailsStep, DoneView, HistoryStep, IntroStep, PhotosStep, PromptStep, StepHeader, WordsReview, type Choice, type SaveState, type ShapeView } from '@/components/real-stories/Composer';
import { firstName } from '@/components/real-stories/Parts';
import { StoryArticle } from '@/components/real-stories/StoryArticle';
import { Enter, ErrorState, InlineMessage, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { answeredKeys, draftFromStory, draftToInput, emptyDraft, hasContent, HELPED_MAX, MILESTONES_MAX, PHOTOS_MAX, previewStory, type Draft, type DraftPhoto } from '@/features/life-stories/draft';
import { useComposerFiles } from '@/features/life-stories/files';
import { lifeStoryKeys, useCreateLifeStory, useLifeStory, useLifeStoryCandidates, useMyLifeStory, useSaveLifeStory, useShapeLifeStory, useSubmitLifeStory } from '@/features/life-stories/queries';
import { useMeData, useToday } from '@/features/me/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { pickPhoto, uploadPhoto } from '@/lib/media';
import { useTheme } from '@/theme';

const STEPS = 6;
/** The prompt pager's last page: your words, and "Help me shape this". */
const REVIEW = LIFE_STORY_PROMPTS.length;
/** Never pre-ticked: anything about body or weight (the server sends none, but be sure). */
const BODY_WORDS = /weight|kg\b|lbs?\b|body fat|bmi|waist|size \d/i;

/** The stored photos a draft points at (cover and story photos that finished uploading). */
const draftKeys = (d: Draft) => [d.cover?.key, ...d.photos.map((p) => p.key)].filter((k): k is string => !!k);

/** What the finished screen says, by the state the server gave back. */
function doneCopy(s: LifeStory, edited: boolean): { title: string; body: string; note?: string } {
  if (s.state === 'in_review') {
    if (s.visibility !== 'everyone') return { title: 'With our team for a quick read', body: "Some of what you wrote needs a quick read by our team before it's shared. It usually takes up to 2 days, and we'll let you know." };
    return { title: edited ? 'Changes sent for review' : 'Sent for review', body: "Our team reads every story before it appears in Explore. It usually takes up to 2 days, and we'll let you know.", note: 'You can still edit or delete it any time from Your story.' };
  }
  if (s.state === 'published') {
    if (s.visibility === 'only_me') return { title: edited ? 'Changes saved' : 'Saved for you', body: 'Only you can see your story. You can choose who reads it any time.' };
    return { title: edited ? 'Changes saved' : 'Your story is published', body: 'Your followers can read it on your profile now.', note: 'Want it in Explore too? Choose Everyone, and our team will read it first.' };
  }
  if (s.state === 'needs_changes') return { title: 'Saved', body: 'One change is still needed before it is published. Open Your story to see the note.' };
  return { title: 'Saved', body: 'Your story is saved as a draft. Nothing is published until you say so.' };
}

/**
 * Write (or edit) your real story: six steps, saved as you go. A new story
 * becomes a server draft on its first real words (POST, then PATCH). A
 * published or in-review story is edited here and saved only when you send
 * the changes, so half-finished edits never go live.
 */
export default function WriteLifeStory() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const me = useMeData();
  const { timeZone } = useToday();
  const params = useLocalSearchParams<{ id?: string }>();
  const paramId = params.id ? String(params.id) : null;

  const existing = useLifeStory(paramId ?? '');
  const mineQ = useMyLifeStory(!paramId);
  const candidates = useLifeStoryCandidates();
  const net = Network.useNetworkState();
  const online = net.isConnected !== false && net.isInternetReachable !== false;
  const create = useCreateLifeStory();
  const saveMut = useSaveLifeStory();
  const submit = useSubmitLifeStory();
  const shaper = useShapeLifeStory();
  const qc = useQueryClient();
  // Explore's "Your story" row and your profile catch up once you close the composer.
  useEffect(() => () => void qc.invalidateQueries({ queryKey: lifeStoryKeys.home }), [qc]);

  const source = paramId ? (existing.data ?? null) : (mineQ.data ?? null);
  const sourceLoading = paramId ? existing.isLoading : mineQ.isLoading;
  const sourceFailed = paramId ? existing.isError && !existing.data : false;
  const ready = !sourceLoading && !sourceFailed && (!source || !candidates.isLoading);

  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [version, setVersion] = useState(0);
  const [savedVersion, setSavedVersion] = useState(0);
  const [save, setSave] = useState<SaveState>('idle');
  const [failure, setFailure] = useState<{ v: number; offline: boolean } | null>(null);
  const [storyId, setStoryId] = useState<string | null>(paramId);
  const [loadedFrom, setLoadedFrom] = useState<string | null>(null);
  const [startState, setStartState] = useState<LifeStoryState | null>(null);
  const [preticked, setPreticked] = useState(false);
  const [step, setStep] = useState(1);
  const [promptIdx, setPromptIdx] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [shape, setShape] = useState<ShapeView | null>(null);
  const [aiBase, setAiBase] = useState(false);
  const [shapeError, setShapeError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<LifeStory | null>(null);
  const [leaving, setLeaving] = useState(false);

  const scroll = useRef<ScrollViewInstance>(null);
  const idRef = useRef<string | null>(paramId);
  const busy = useRef(false);
  const queued = useRef<{ d: Draft; v: number } | null>(null);
  const assets = useRef(new Map<string, ImagePickerAsset>());
  // Storage tidying: photos removed or replaced are deleted once nothing saved points at them.
  const files = useComposerFiles(me.id);
  /** Uploads still wanted (a photo removed while uploading is dropped when it lands). */
  const wanted = useRef(new Set<string>());
  const coverUpload = useRef<string | null>(null);
  const latest = useRef(draft);
  const alive = useRef(true);
  useEffect(() => {
    latest.current = draft;
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Load the story being edited (or your existing one) once.
  if (ready && loadedFrom === null) {
    if (source) {
      setLoadedFrom(source.id);
      setStoryId(source.id);
      setStartState(source.state);
      setDraft(draftFromStory(source, candidates.data));
      setStep(3);
      setPromptIdx(REVIEW);
    } else {
      setLoadedFrom('new');
    }
  }
  // A new story starts with your milestones ticked (none about body or weight) and the things you finished.
  const found = candidates.data;
  if (loadedFrom === 'new' && found && !preticked) {
    setPreticked(true);
    setDraft((d) => ({
      ...d,
      milestoneKeys: found.milestones
        .filter((m) => !BODY_WORDS.test(`${m.title} ${m.detail ?? ''}`))
        .slice(0, MILESTONES_MAX)
        .map((m) => m.key),
      helpedKeys: found.helped
        .filter((h) => h.finished)
        .slice(0, HELPED_MAX)
        .map((h) => h.key),
    }));
  }

  // The photos the server holds when the composer opens: removing one deletes it only after a save leaves it out.
  const seedFiles = useEffectEvent(() => files.seed(loadedFrom && loadedFrom !== 'new' ? source : null));
  useEffect(() => {
    if (loadedFrom !== null) seedFiles();
  }, [loadedFrom]);

  /** Published and in-review stories are saved only when you send the changes. */
  const edited = startState === 'published' || startState === 'in_review';
  const autosave = !edited;
  const dirty = version !== savedVersion;
  const answered = answeredKeys(draft);
  const name = firstName(me.displayName);

  const edit = (fn: (d: Draft) => Draft) => {
    setDraft(fn);
    setVersion((v) => v + 1);
  };
  const set = (patch: Partial<Draft>) => {
    edit((d) => ({ ...d, ...patch }));
    if (errors.title || errors.summary) setErrors({});
  };

  /** Save the draft: POST the first time, PATCH after. One at a time; the latest waits its turn. */
  const persist = async (d: Draft, v: number): Promise<LifeStory | null> => {
    if (busy.current) {
      queued.current = { d, v };
      return null;
    }
    busy.current = true;
    setSave('saving');
    const input = draftToInput(d);
    files.sending(input);
    try {
      const id = idRef.current ?? storyId;
      const story = id ? await saveMut.mutateAsync({ id, input }) : await create.mutateAsync(input);
      files.saved(input, draftKeys(latest.current));
      if (story?.id) {
        idRef.current = story.id;
        setStoryId(story.id);
      }
      setSavedVersion((sv) => Math.max(sv, v));
      setFailure(null);
      setSave('saved');
      return story ?? null;
    } catch (e) {
      files.failed();
      setFailure({ v, offline: e instanceof ApiError && e.isNetwork });
      setSave(e instanceof ApiError && e.isNetwork ? 'offline' : 'error');
      return null;
    } finally {
      busy.current = false;
      const next = queued.current;
      queued.current = null;
      // Once you've left, nothing more is saved.
      if (next && alive.current) void persist(next.d, next.v);
    }
  };

  // Autosave a moment after you stop typing; when offline, wait and try again once you're back.
  const retrying = !!failure && failure.v === version;
  const shouldAutosave = autosave && dirty && online && loadedFrom !== null && !done && !submitting && hasContent(draft) && !(retrying && !failure?.offline);
  const autosaveNow = useEffectEvent(() => {
    void persist(draft, version);
  });
  useEffect(() => {
    if (!shouldAutosave) return;
    const timer = setTimeout(() => autosaveNow(), retrying ? 8000 : 1200);
    return () => clearTimeout(timer);
  }, [shouldAutosave, version, retrying, failure]);

  // Leaving with changes that aren't saved yet asks first.
  usePreventRemove(dirty && hasContent(draft) && !done && !leaving, ({ repeat }) => {
    const leave = () => {
      setLeaving(true);
      repeat();
    };
    if (autosave && online) {
      Alert.alert("Your latest changes aren't saved yet", 'Save them before you go?', [
        { text: 'Keep writing', style: 'cancel' },
        { text: 'Leave without saving', style: 'destructive', onPress: leave },
        { text: 'Save and leave', onPress: () => void persist(draft, version).then((s) => (s ? leave() : Alert.alert("Couldn't save", 'Check your connection and try again.'))) },
      ]);
      return;
    }
    Alert.alert(
      autosave ? "Your latest changes aren't saved yet" : 'Leave without saving?',
      autosave ? "You're offline, so they'll be lost if you leave now." : 'Your changes to this story will be lost.',
      [
        { text: 'Keep writing', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: leave },
      ],
    );
  });

  // ---------------------------------------------------------------- photos

  const upload = (id: string, asset: ImagePickerAsset, cover: boolean) => {
    wanted.current.add(id);
    uploadPhoto(asset, 'life_story', me.id).then(
      (key) => {
        // Removed or replaced while it uploaded, or you've left: the file isn't needed.
        const keep = wanted.current.has(id) && alive.current;
        wanted.current.delete(id);
        files.uploaded(key, keep);
        if (!keep) return;
        edit((d) =>
          cover
            ? d.cover?.uri === asset.uri
              ? { ...d, cover: { key, uri: asset.uri, status: 'ready' } }
              : d
            : { ...d, photos: d.photos.map((p) => (p.id === id ? { ...p, key, status: 'ready' as const } : p)) },
        );
      },
      () => {
        wanted.current.delete(id);
        if (!alive.current) return;
        setDraft((d) =>
          cover
            ? d.cover?.uri === asset.uri
              ? { ...d, cover: { ...d.cover, status: 'failed' } }
              : d
            : { ...d, photos: d.photos.map((p) => (p.id === id ? { ...p, status: 'failed' as const } : p)) },
        );
      },
    );
  };

  /** The cover is replaced or removed: its file goes once nothing saved points at it. */
  const releaseCover = () => {
    if (coverUpload.current) wanted.current.delete(coverUpload.current);
    coverUpload.current = null;
    files.release(latest.current.cover?.key);
  };

  const removeCover = () => {
    releaseCover();
    set({ cover: null });
  };

  const removePhoto = (id: string) => {
    const p = draft.photos.find((x) => x.id === id);
    wanted.current.delete(id);
    files.release(p?.key);
    edit((d) => ({ ...d, photos: d.photos.filter((x) => x.id !== id) }));
  };

  const chooseCover = (from: 'library' | 'camera') => {
    void (async () => {
      try {
        const picked = await pickPhoto('life_story', from);
        const asset = picked?.[0];
        if (!asset) return;
        releaseCover();
        const id = `cover-${randomUUID()}`;
        coverUpload.current = id;
        assets.current.set('cover', asset);
        setDraft((d) => ({ ...d, cover: { key: null, uri: asset.uri, status: 'uploading' } }));
        upload(id, asset, true);
      } catch (e) {
        Alert.alert('Photo not available', errorMessage(e));
      }
    })();
  };

  const addPhotos = (from: 'library' | 'camera') => {
    void (async () => {
      try {
        const picked = await pickPhoto('life_story', from, from === 'library');
        if (!picked?.length) return;
        const room = Math.max(0, PHOTOS_MAX - draft.photos.length);
        const added: DraftPhoto[] = picked.slice(0, room).map((a) => {
          const id = randomUUID();
          assets.current.set(id, a);
          return { id, key: null, uri: a.uri, caption: '', alt: '', beforeAfter: false, section: answered[0] ?? null, status: 'uploading' };
        });
        setDraft((d) => ({ ...d, photos: [...d.photos, ...added].slice(0, PHOTOS_MAX) }));
        added.forEach((p) => upload(p.id, assets.current.get(p.id)!, false));
      } catch (e) {
        Alert.alert('Photo not available', errorMessage(e));
      }
    })();
  };

  const retryPhoto = (id: string) => {
    const asset = assets.current.get(id);
    if (!asset) return;
    setDraft((d) => ({ ...d, photos: d.photos.map((p) => (p.id === id ? { ...p, status: 'uploading' } : p)) }));
    upload(id, asset, false);
  };

  // ---------------------------------------------------------------- milestones and helped

  const toggleMilestone = (m: LifeStoryMilestone) =>
    edit((d) => ({ ...d, milestoneKeys: d.milestoneKeys.includes(m.key) ? d.milestoneKeys.filter((k) => k !== m.key) : [...d.milestoneKeys, m.key].slice(0, MILESTONES_MAX) }));
  const toggleHelped = (key: string) => edit((d) => ({ ...d, helpedKeys: d.helpedKeys.includes(key) ? d.helpedKeys.filter((k) => k !== key) : [...d.helpedKeys, key].slice(0, HELPED_MAX) }));

  // ---------------------------------------------------------------- "Help me shape this"

  const runShape = () => {
    setShapeError(null);
    const sections = answered.map((k) => ({ promptKey: k, body: draft.answers[k].trim().slice(0, 4000) }));
    if (!sections.length) return;
    const original = { title: draft.title, summary: draft.summary, sections: Object.fromEntries(answered.map((k) => [k, draft.answers[k]])) as Partial<Record<LifeStoryPromptKey, string>> };
    shaper.mutate(
      { title: draft.title.trim().slice(0, 120), sections },
      {
        onSuccess: (result) => {
          setAiBase(draft.aiEdited);
          setShape({ result, original, choices: {} });
        },
        onError: (e) => setShapeError(e instanceof ApiError && (e.status === 503 || e.code === 'ai_unavailable') ? "Writing help isn't available right now." : errorMessage(e)),
      },
    );
  };

  const choose = (item: string, c: Choice) => {
    if (!shape) return;
    const choices = { ...shape.choices, [item]: c };
    setShape({ ...shape, choices });
    const used = Object.values(choices).some((x) => x === 'theirs');
    const pick = (theirs: string, mine: string) => (c === 'theirs' ? theirs : mine);
    edit((d) => {
      const next: Draft = { ...d, aiEdited: aiBase || used };
      if (item === 'title') next.title = pick(shape.result.title, shape.original.title).slice(0, 120);
      else if (item === 'summary') next.summary = pick(shape.result.summary, shape.original.summary).slice(0, 240);
      else {
        const k = item as LifeStoryPromptKey;
        const s = shape.result.sections.find((x) => x.promptKey === k);
        if (s) next.answers = { ...d.answers, [k]: pick(s.body, shape.original.sections[k] ?? d.answers[k]).slice(0, 4000) };
      }
      return next;
    });
  };

  // ---------------------------------------------------------------- moving through the steps

  const toTop = () => scroll.current?.scrollTo({ y: 0, animated: false });
  const goStep = (s: number, prompt?: number) => {
    setStep(s);
    if (prompt !== undefined) setPromptIdx(prompt);
    setSubmitError(null);
    toTop();
  };

  const problems = (): string | null => {
    if (answered.length < LIFE_STORY_MIN_SECTIONS) return `Answer at least ${LIFE_STORY_MIN_SECTIONS} questions first.`;
    if (!draft.title.trim() || !draft.summary.trim()) return 'Add a title and a summary in Details.';
    if (draft.photos.some((p) => p.status === 'uploading') || draft.cover?.status === 'uploading') return 'Wait for your photos to finish uploading.';
    if (draft.photos.some((p) => p.status === 'failed') || draft.cover?.status === 'failed') return "Retry or remove the photos that didn't upload.";
    return null;
  };

  const finish = async () => {
    const problem = problems();
    if (problem) {
      setSubmitError(problem);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    const input = draftToInput(draft);
    let saved = false;
    try {
      const id = idRef.current ?? storyId;
      files.sending(input);
      let story = id ? await saveMut.mutateAsync({ id, input }) : await create.mutateAsync(input);
      saved = true;
      files.saved(input, draftKeys(latest.current));
      idRef.current = story.id;
      setStoryId(story.id);
      setSavedVersion(version);
      setFailure(null);
      if (!edited) story = await submit.mutateAsync(story.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setDone(story);
      toTop();
    } catch (e) {
      if (!saved) files.failed();
      setSubmitError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const next = () => {
    if (step === 1) return goStep(2);
    if (step === 2) return goStep(3, answered.length ? REVIEW : 0);
    if (step === 3) {
      if (promptIdx < REVIEW) {
        setPromptIdx(promptIdx + 1);
        toTop();
        return;
      }
      return goStep(4);
    }
    if (step === 4) return goStep(5);
    if (step === 5) {
      const e: Record<string, string> = {};
      if (!draft.title.trim()) e.title = 'Give your story a title.';
      if (!draft.summary.trim()) e.summary = 'Add one or two sentences for the list.';
      setErrors(e);
      if (Object.keys(e).length) return;
      return goStep(6);
    }
    void finish();
  };

  const back = () => {
    if (step === 1) return router.back();
    if (step === 3) {
      if (promptIdx > 0) {
        setPromptIdx(promptIdx - 1);
        toTop();
        return;
      }
      return goStep(2);
    }
    if (step === 4) return goStep(3, REVIEW);
    goStep(step - 1);
  };

  // ---------------------------------------------------------------- what the screen shows

  const current = step === 3 && promptIdx < REVIEW ? LIFE_STORY_PROMPTS[promptIdx]! : null;
  const sendLabel = edited ? (draft.visibility === 'everyone' && startState === 'published' ? 'Send changes for review' : 'Save changes') : draft.visibility === 'everyone' ? 'Send for review' : 'Publish';
  const primary = (() => {
    if (step === 1) return { label: source ? 'Continue' : 'Start', icon: 'arrowRight' as const };
    if (current) return { label: draft.answers[current.key].trim() ? 'Next' : 'Skip', icon: 'arrowRight' as const };
    if (step === 3) return { label: 'Next', icon: 'arrowRight' as const, disabled: answered.length < LIFE_STORY_MIN_SECTIONS };
    if (step === 5) return { label: 'Preview', icon: 'eye' as const };
    if (step === 6) return { label: submitting ? (edited ? 'Saving…' : 'Sending…') : sendLabel, icon: 'send' as const, disabled: submitting || save === 'saving' };
    return { label: 'Next', icon: 'arrowRight' as const };
  })();

  const preview = step === 6 && !done && ready;
  const shownSave: SaveState = autosave && dirty && !online && hasContent(draft) ? 'offline' : save;

  const content = () => {
    if (sourceFailed) return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} title="Couldn't open your story" />;
    if (!ready)
      return (
        <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Opening your story" style={{ gap: 16 }}>
          <Skeleton width="35%" height={14} />
          <Skeleton height={4} radius={2} />
          <Skeleton width="80%" height={30} style={{ marginTop: 12 }} />
          <Skeleton height={16} />
          <Skeleton width="70%" height={16} />
        </SkeletonOut>
      );
    if (done) {
      const copy = doneCopy(done, edited);
      return (
        <Enter>
          <DoneView title={copy.title} body={copy.body} note={copy.note} />
        </Enter>
      );
    }
    if (preview) {
      return (
        <View>
          <StoryArticle story={previewStory(draft, { author: me, birthYear: me.health?.birthYear, candidates: candidates.data, saved: source })} timeZone={timeZone} preview />
          <View style={{ paddingHorizontal: 20, gap: 12, marginTop: 28, maxWidth: 680, alignSelf: 'center', width: '100%' }}>
            <Text style={{ fontSize: 14, lineHeight: 20, color: INK.muted }}>
              {draft.visibility === 'everyone' ? 'Our team reads every story before it appears in Explore, usually within 2 days.' : draft.visibility === 'followers' ? 'Your followers will be able to read it on your profile.' : 'Only you will be able to see it.'}
            </Text>
            {submitError ? <InlineMessage text={submitError} /> : null}
          </View>
        </View>
      );
    }
    return (
      <>
        <Enter>
          <StepHeader step={step} of={STEPS} save={shownSave} autosave={autosave} onRetry={() => void persist(draft, version)} />
        </Enter>
        {step === 1 ? (
          <Enter key="intro" index={1}>
            <IntroStep />
          </Enter>
        ) : null}
        {step === 2 ? (
          <Enter key="history" index={1}>
            <HistoryStep
              q={candidates}
              name={name}
              milestoneKeys={draft.milestoneKeys}
              helpedKeys={draft.helpedKeys}
              onToggleMilestone={toggleMilestone}
              onToggleHelped={toggleHelped}
              maxMilestones={MILESTONES_MAX}
              maxHelped={HELPED_MAX}
            />
          </Enter>
        ) : null}
        {/* The question step stays still: its writing box takes the keyboard straight away. */}
        {current ? (
          <PromptStep key={current.key} index={promptIdx} value={draft.answers[current.key]} onChange={(v) => edit((d) => ({ ...d, answers: { ...d.answers, [current.key]: v } }))} answered={answered.length} min={LIFE_STORY_MIN_SECTIONS} />
        ) : null}
        {step === 3 && !current ? (
          <Enter key="review" index={1}>
            <WordsReview
              draft={draft}
              min={LIFE_STORY_MIN_SECTIONS}
              onEdit={(i) => {
                setPromptIdx(i);
                toTop();
              }}
              shape={shape}
              shaping={shaper.isPending}
              shapeError={shapeError}
              onShape={runShape}
              onChoose={choose}
            />
          </Enter>
        ) : null}
        {step === 4 ? (
          <Enter key="photos" index={1}>
            <PhotosStep
              draft={draft}
              onCover={chooseCover}
              onRemoveCover={removeCover}
              onAdd={addPhotos}
              onPhoto={(id, patch) => edit((d) => ({ ...d, photos: d.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) }))}
              onRemove={removePhoto}
              onRetry={retryPhoto}
            />
          </Enter>
        ) : null}
        {step === 5 ? (
          <Enter key="details" index={1}>
            <DetailsStep draft={draft} errors={errors} set={set} canShowAge={!!me.health?.birthYear} />
          </Enter>
        ) : null}
        {submitError && step !== 6 ? <InlineMessage text={submitError} /> : null}
      </>
    );
  };

  const footer = !ready ? null : done ? (
    <View style={{ gap: 10 }}>
      <NeuButton label="See your story" icon="arrowRight" iconAfter wellIcon height={54} onPress={() => router.replace('/real-stories/mine')} />
      <NeuButton label="Done" height={50} onPress={() => router.back()} />
    </View>
  ) : (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {step > 1 ? <NeuButton round={54} icon="chevronLeft" accessibilityLabel={step === 3 && promptIdx > 0 && promptIdx < REVIEW ? 'Previous question' : 'Back'} onPress={back} disabled={submitting} /> : null}
      <NeuButton label={primary.label} icon={primary.icon} iconAfter wellIcon height={54} disabled={!!primary.disabled} onPress={next} style={{ flex: 1 }} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <Canvas scene="base" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          ref={scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={preview ? { paddingBottom: 24 } : { paddingTop: insets.top + 72, paddingHorizontal: 20, paddingBottom: 32, gap: 28 }}
        >
          {content()}
        </ScrollView>
        {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: insets.bottom + 12 }}>{footer}</View> : null}
      </KeyboardAvoidingView>
      <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0.97), canvasFade('base', 0.82), canvasFade('base', 0)]} locations={[0, 0.55, 1]} style={[styles.fade, { height: insets.top + 96 }]} />
      <View style={[styles.header, { top: insets.top + 10 }]}>
        {done ? <View style={{ width: 44 }} /> : <LiquidButton size={44} icon="close" accessibilityLabel="Close" onPress={() => router.back()} />}
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          <LiquidGlass radius={22} style={styles.pill}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              {preview ? `Preview · step ${STEPS} of ${STEPS}` : done ? 'Your story' : edited ? 'Edit your story' : 'Your story'}
            </Text>
          </LiquidGlass>
        </View>
        <View style={{ width: 44 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', top: 0, left: 0, right: 0 },
  header: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18 },
});
