import { REEL_MAX_SECONDS, type Activity, type CreateReelInput, type Reel, type ReelTopic, type Visibility } from '@fitcraft/shared';
import { useEventListener } from 'expo';
import { Image } from 'expo-image';
import { useIsFocused, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { BigNumber, INK, ProgressLine } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { CoverPicker, coverTimes } from '@/components/reels/CoverPicker';
import { CaptionField, FormCheckToggle, TopicPicker, VisibilityChoice } from '@/components/reels/Fields';
import { ActivitySheet, NextStepSheet, STEP_KIND, useSuggestedActivity, type PickedStep } from '@/components/reels/Pickers';
import { Recorder } from '@/components/reels/Recorder';
import { initialTrim, Trimmer } from '@/components/reels/Trimmer';
import { Enter, InlineMessage, PressableScale, Text, ToggleRow } from '@/components/ui';
import { NavRow, OpenList, Well } from '@/components/vault/VaultUi';
import { useMeData, useToday, useUnits } from '@/features/me/queries';
import { clearDraft, draftsSupported, guidelinesSeen, markGuidelinesSeen, readDraft, saveDraft, type ReelDraft } from '@/features/reels/draft';
import { activityLine, firstName, reelLength } from '@/features/reels/format';
import { keepInTrim, seekTo } from '@/features/reels/playback';
import { useCreateReel, useReel } from '@/features/reels/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { canMakePosters, checkReelVideo, makePoster, pickVideo, removeStoredFiles, uploadPoster, uploadVideo, VideoRejected, type ReelVideoFile, type StoredFile } from '@/lib/media';

type Step = 'guidelines' | 'start' | 'record' | 'preview' | 'details' | 'posting' | 'done';

const GUIDELINES: { icon: IconName; text: string }[] = [
  { icon: 'run', text: 'Show real movement: your training, your form, your progress.' },
  { icon: 'shield', text: 'No medical claims. Share what you did, not cures or promises.' },
  { icon: 'users', text: 'Ask before filming other people.' },
  { icon: 'music', text: 'Original sound only for now: no music you don’t own.' },
  { icon: 'user', text: 'FitCraft is for adults. Reels are by and of people 18 and over.' },
];

interface Linked {
  id: string;
  title: string;
  line: string;
}

interface Trim {
  start: number;
  end: number;
}

/** Whether a trim cuts anything from the file. */
const cuts = (t: Trim, duration: number) => t.start > 0.05 || t.end < duration - 0.05;

/** The server's refusals, in plain words. */
function refusalText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'experts_only') return 'Only verified FitCraft experts can post form checks.';
    if (e.code === 'invalid_trim' || e.code === 'reel_too_long') return 'Reels keep 1 to 60 seconds. Go back to Trim and cover and choose a shorter part.';
  }
  return errorMessage(e);
}

/** A large choice on the first step: Record or Choose a video. */
function Choice({ icon, title, body, onPress }: { icon: IconName; title: string; body: string; onPress: () => void }) {
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={`${title}. ${body}`} onPress={onPress} haptic="light" scaleTo={0.985} style={styles.choice}>
      <Well icon={icon} tone="move" size={52} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontFamily: font.family.semibold, fontSize: 18, lineHeight: 23, color: INK.title }}>{title}</Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>{body}</Text>
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/** "Form check for Maya's reel": the reel a verified expert is answering, with its poster. */
function ReplyingTo({ reel }: { reel: Reel | undefined }) {
  const title = reel ? `Form check for ${firstName(reel.author.displayName)}'s reel` : 'Form check for this reel';
  return (
    <View style={styles.replying} accessible accessibilityLabel={`${title}${reel?.caption ? `: ${reel.caption}` : ''}`}>
      <View style={styles.replyThumb}>{reel?.video.posterUrl ? <Image source={{ uri: reel.video.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /> : null}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.title }}>{title}</Text>
        {reel?.caption ? (
          <Text numberOfLines={2} style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>
            {reel.caption}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Create a reel: record (or choose) a video, trim it to the part you want (up
 * to 60 seconds) and pick a cover, add the details (caption, topics, the
 * activity behind it, one next step, who can see it), then post with a
 * progress bar and Cancel. Closing halfway offers to keep a draft on this
 * phone. With `?replyTo=` a verified expert answers a reel that asked for a
 * form check.
 */
export default function NewReel() {
  const router = useRouter();
  const focused = useIsFocused();
  const params = useLocalSearchParams<{ activityId?: string; replyTo?: string }>();
  const activityId = params.activityId;
  const replyTo = params.replyTo || null;
  const me = useMeData();
  const units = useUnits();
  const { today } = useToday();
  const create = useCreateReel();
  const suggested = useSuggestedActivity(activityId);
  const original = useReel(replyTo ?? '', { enabled: !!replyTo });
  const { width } = useWindowDimensions();
  const inner = Math.min(width, 600) - 40;

  const [draft, setDraft] = useState<ReelDraft | null>(() => {
    const d = readDraft();
    return d && (d.replyTo ?? null) === replyTo ? d : null;
  });
  const [step, setStep] = useState<Step>(() => (guidelinesSeen() ? 'start' : 'guidelines'));
  const [video, setVideo] = useState<ReelVideoFile | null>(null);
  const [trim, setTrim] = useState<Trim>({ start: 0, end: 1 });
  const [scrubbing, setScrubbing] = useState(false);
  const [coverAt, setCoverAt] = useState(0.5);
  const [caption, setCaption] = useState('');
  const [topics, setTopics] = useState<ReelTopic[]>([]);
  const [visibility, setVisibility] = useState<Visibility>('everyone');
  const [picked, setPicked] = useState<Linked | null>(null);
  const [unlinked, setUnlinked] = useState(false);
  const [nextStep, setNextStep] = useState<PickedStep | null>(null);
  const [showStats, setShowStats] = useState(true);
  const [allowComments, setAllowComments] = useState(true);
  const [askFormCheck, setAskFormCheck] = useState(false);
  const [sheet, setSheet] = useState<'activity' | 'step' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [photosBlocked, setPhotosBlocked] = useState(false);
  const [share, setShare] = useState(0);
  const [postError, setPostError] = useState<string | null>(null);
  const [created, setCreated] = useState<Reel | null>(null);
  const [leaving, setLeaving] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const videoRef = useRef<ReelVideoFile | null>(null);
  const trimRef = useRef<Trim>(trim);
  useEffect(() => {
    videoRef.current = video;
    trimRef.current = trim;
  }, [video, trim]);

  const replyName = original.data ? firstName(original.data.author.displayName) : null;

  const toLinked = (a: Activity): Linked => ({ id: a.id, title: a.title, line: activityLine(a, units, today) });
  // Opened from an activity: it is linked straight away. Otherwise your latest session is offered.
  const linked: Linked | null = picked ?? (activityId && !unlinked && suggested ? toLinked(suggested) : null);
  const suggestion = !linked && !activityId && !unlinked && suggested ? toLinked(suggested) : null;

  // The preview plays the part you keep, on a loop; it reads the real length and size once loaded.
  const player = useVideoPlayer(video?.uri ?? null, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.1;
  });
  useEffect(() => {
    if (step === 'preview' && focused && video && !scrubbing) player.play();
    else player.pause();
  }, [step, focused, video, player, scrubbing]);
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (!scrubbing) keepInTrim(player, currentTime, trimRef.current);
  });
  useEventListener(player, 'sourceLoad', ({ duration, availableVideoTracks }) => {
    const v = videoRef.current;
    if (!v) return;
    const size = availableVideoTracks[0]?.size;
    const length = duration > 0 ? duration : v.durationSeconds;
    try {
      setVideo(checkReelVideo({ ...v, durationSeconds: length, ...(size && size.width > 0 && size.height > 0 ? { width: size.width, height: size.height } : null) }));
      // The picker didn't know the length (some Android galleries), or the trim reaches past it: start the trim again.
      let t = trimRef.current;
      if (Math.abs(length - v.durationSeconds) > 0.5 || t.end > length + 0.05) {
        t = initialTrim(length);
        trimRef.current = t;
        setTrim(t);
        setCoverAt(coverTimes(t.start, t.end)[1] ?? 0.5);
      }
      if (t.start > 0.05) seekTo(player, t.start);
    } catch (e) {
      setVideo(null);
      setStep('start');
      setError(e instanceof Error ? e.message : 'This video can’t be used.');
    }
  });

  const accept = (v: ReelVideoFile) => {
    const t = initialTrim(v.durationSeconds);
    setVideo(v);
    setTrim(t);
    setCoverAt(coverTimes(t.start, t.end)[1] ?? 0.5);
    setError(null);
    setStep('preview');
  };

  const choose = () => {
    setError(null);
    setPhotosBlocked(false);
    void (async () => {
      try {
        const v = await pickVideo();
        if (v) accept(v);
        else if (step === 'record') setStep('start');
      } catch (e) {
        if (e instanceof VideoRejected) setError(e.message);
        else if (/permission|denied|access/i.test(errorMessage(e))) setPhotosBlocked(true);
        else setError(errorMessage(e));
        setStep('start');
      }
    })();
  };

  const changeTrim = (start: number, end: number) => {
    // The loop reads the trim straight away, before the next render.
    trimRef.current = { start, end };
    setTrim({ start, end });
    setScrubbing(false);
    if (coverAt < start || coverAt > end) setCoverAt(coverTimes(start, end)[1] ?? start);
    seekTo(player, start);
  };
  const scrub = (t: number) => {
    if (!scrubbing) setScrubbing(true);
    seekTo(player, t);
  };

  const restore = (d: ReelDraft) => {
    setVideo(d.video);
    setTrim(d.trim ?? initialTrim(d.video.durationSeconds));
    setCoverAt(d.coverAt);
    setCaption(d.caption);
    setTopics(d.topics);
    setVisibility(d.visibility);
    setPicked(d.activityId ? { id: d.activityId, title: d.activityTitle ?? 'Your activity', line: d.activityTitle ?? 'Your activity' } : null);
    setUnlinked(!d.activityId);
    setNextStep(d.nextStep);
    setShowStats(d.showStats);
    setAllowComments(d.allowComments);
    setAskFormCheck(!!d.askFormCheck);
    setStep('details');
  };

  const keepDraft = () => {
    if (!video) return;
    saveDraft({ video, trim, coverAt, caption, topics, visibility, activityId: linked?.id ?? null, activityTitle: linked?.title ?? null, nextStep, showStats, allowComments, askFormCheck, replyTo });
  };

  const post = () => {
    if (!video) return;
    const ac = new AbortController();
    abort.current = ac;
    setPostError(null);
    setShare(0);
    setStep('posting');
    // What reached Storage, so a failed post leaves nothing behind.
    const uploaded: StoredFile[] = [];
    void (async () => {
      try {
        const poster = canMakePosters ? await makePoster(video.uri, coverAt) : null;
        setShare(0.04);
        const videoKey = await uploadVideo(video, me.id, { onProgress: (s) => setShare(0.04 + s * 0.88), signal: ac.signal });
        uploaded.push({ bucket: 'reels', key: videoKey });
        const posterKey = poster ? await uploadPoster(poster, me.id).catch(() => undefined) : undefined;
        if (posterKey) uploaded.push({ bucket: 'media', key: posterKey });
        if (ac.signal.aborted) {
          void removeStoredFiles(uploaded, me.id);
          return;
        }
        setShare(0.95);
        const fileLength = video.durationSeconds >= 1 ? video.durationSeconds : Math.max(1, player.duration || 1);
        const trimmed = cuts(trim, fileLength) || fileLength > REEL_MAX_SECONDS + 1;
        const input: CreateReelInput = {
          videoKey,
          posterKey,
          // The file's own length; the trim says which part plays.
          durationSeconds: Math.min(3600, Math.max(1, Math.round(fileLength * 10) / 10)),
          width: Math.round(video.width),
          height: Math.round(video.height),
          caption: caption.trim(),
          topics,
          visibility,
          activityId: linked?.id,
          showStats: !!linked && showStats,
          allowComments,
          nextStep: nextStep ? { type: nextStep.type, id: nextStep.id } : undefined,
          ...(trimmed ? { trimStart: Math.round(trim.start * 10) / 10, trimEnd: Math.round(Math.min(trim.end, fileLength) * 10) / 10 } : null),
          askFormCheck: !replyTo && askFormCheck,
          ...(replyTo ? { replyTo } : null),
        };
        let reel: Reel;
        try {
          reel = await create.mutateAsync(input);
        } catch (e) {
          // The server said no: the uploaded files would never be used. (A lost connection
          // may still have posted it, so those files stay.)
          if (e instanceof ApiError && e.status > 0) void removeStoredFiles(uploaded, me.id);
          throw e;
        }
        setShare(1);
        clearDraft();
        setDraft(null);
        setCreated(reel);
        setStep('done');
      } catch (e) {
        if (ac.signal.aborted || (e instanceof Error && e.name === 'AbortError')) {
          void removeStoredFiles(uploaded, me.id);
          return;
        }
        setPostError(refusalText(e));
      }
    })();
  };

  const cancelPosting = () => {
    abort.current?.abort();
    setStep('details');
    setPostError(null);
  };

  // Closing halfway: keep a draft on this phone, discard it, or stay. Closing while posting stops it.
  const guarded = !leaving && Platform.OS !== 'web' && ((!!video && (step === 'preview' || step === 'details')) || (step === 'posting' && !postError));
  usePreventRemove(guarded, ({ repeat }) => {
    const go = () => {
      setLeaving(true);
      repeat();
    };
    if (step === 'posting') {
      Alert.alert('Stop posting?', 'Your reel hasn’t been posted yet.', [
        { text: 'Keep posting', style: 'cancel' },
        {
          text: 'Stop',
          style: 'destructive',
          onPress: () => {
            abort.current?.abort();
            go();
          },
        },
      ]);
      return;
    }
    Alert.alert('Keep as draft?', 'Your video and details stay on this phone, so you can finish later.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          clearDraft();
          go();
        },
      },
      ...(draftsSupported
        ? [
            {
              text: 'Keep draft',
              onPress: () => {
                keepDraft();
                go();
              },
            },
          ]
        : []),
    ]);
  });

  // ---------------------------------------------------------------- record (full screen)

  if (step === 'record') {
    return <Recorder onDone={accept} onChoose={choose} onClose={() => setStep('start')} />;
  }

  // ---------------------------------------------------------------- guidelines

  if (step === 'guidelines') {
    return (
      <FrostPage
        title="Reel guidelines"
        backIcon="close"
        fallback="/explore"
        contentStyle={{ gap: 24 }}
        footer={
          <NeuButton
            label="Got it"
            icon="check"
            wellIcon
            height={56}
            onPress={() => {
              markGuidelinesSeen();
              setStep('start');
            }}
          />
        }
      >
        <Enter style={{ gap: 8, paddingHorizontal: 2 }}>
          <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.3, color: INK.title }}>
            Before your first reel
          </Text>
          <Text style={{ fontFamily: font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>Reels help people start moving. Keep them real and kind.</Text>
        </Enter>
        <Enter index={1}>
          {GUIDELINES.map((g, i) => (
            <View key={g.text} style={[styles.ruleRow, i ? styles.hairline : null]}>
              <Icon name={g.icon} size={20} color={INK.muted} />
              <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 16, lineHeight: 23, color: INK.body }}>{g.text}</Text>
            </View>
          ))}
        </Enter>
      </FrostPage>
    );
  }

  // ---------------------------------------------------------------- start

  if (step === 'start' || !video) {
    return (
      <FrostPage title={replyTo ? 'Form check' : 'New reel'} titleIcon="reel" backIcon="close" fallback="/explore" contentStyle={{ gap: 28 }}>
        <Enter style={{ gap: 8, paddingHorizontal: 2 }}>
          <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.3, color: INK.title }}>
            {replyTo ? 'Reply with a form check' : 'Share a short video'}
          </Text>
          <Text style={{ fontFamily: font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>
            {replyTo ? `Show ${replyName ?? 'them'} what to keep and what to change. Up to 60 seconds.` : 'Up to 60 seconds of real movement. No filters.'}
          </Text>
        </Enter>

        {replyTo ? <ReplyingTo reel={original.data} /> : null}
        {replyTo && original.isError ? <InlineMessage tone="warning" text="That reel couldn’t be loaded. You can still record your form check." /> : null}

        {linked ? (
          <View style={styles.linkedLine}>
            <Icon name="move" size={16} color={TONE.move.ink} />
            <Text numberOfLines={1} style={{ flex: 1, fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>
              With your {linked.line}
            </Text>
          </View>
        ) : null}

        <Enter index={1} style={{ gap: 12 }}>
          <Choice icon="video" title="Record" body={Platform.OS === 'web' ? 'Recording works in the FitCraft app' : 'Up to 60 seconds, in FitCraft'} onPress={() => setStep('record')} />
          <Choice icon="galleryAdd" title="Choose a video" body="From your gallery, up to 50 MB. You can trim it to a minute." onPress={choose} />
        </Enter>

        {photosBlocked ? (
          <View style={{ gap: 10 }}>
            <InlineMessage tone="warning" text="Photo access is off for FitCraft. Allow it in your phone settings to choose a video, or record one here." />
            <NeuButton label="Open settings" icon="settings" onPress={() => void Linking.openSettings()} />
          </View>
        ) : null}
        {error ? <InlineMessage tone="warning" text={error} /> : null}

        {draft ? (
          <Enter index={2} style={{ gap: 6 }}>
            <SectionLabel title="Your draft" style={{ marginHorizontal: 2 }} />
            <OpenList>
              <NavRow icon="edit" title="Continue your draft" body={`Saved ${formatRelative(draft.savedAt).toLowerCase()}`} onPress={() => restore(draft)} />
              <NavRow
                icon="trash"
                title="Discard draft"
                onPress={() => {
                  clearDraft();
                  setDraft(null);
                }}
              />
            </OpenList>
          </Enter>
        ) : null}

        <PressableScale accessibilityRole="link" accessibilityLabel="Read the reel guidelines" onPress={() => setStep('guidelines')} style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: 2 }}>
          <Text style={{ fontFamily: font.family.medium, fontSize: 15, lineHeight: 20, color: TONE.action.ink }}>Reel guidelines</Text>
        </PressableScale>
      </FrostPage>
    );
  }

  // ---------------------------------------------------------------- trim and cover

  if (step === 'preview') {
    const frameW = Math.min(inner, 260);
    const kept = Math.max(1, Math.round(trim.end - trim.start));
    return (
      <FrostPage
        title="Trim and cover"
        backIcon="close"
        fallback="/explore"
        contentStyle={{ gap: 32 }}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NeuButton label={video.source === 'camera' ? 'Retake' : 'Choose another'} icon={video.source === 'camera' ? 'refresh' : 'galleryAdd'} style={{ flex: 1 }} onPress={() => (video.source === 'camera' ? setStep('record') : choose())} />
            <NeuButton label="Next" icon="arrowRight" wellIcon height={50} style={{ flex: 1 }} onPress={() => setStep('details')} />
          </View>
        }
      >
        <View style={[styles.preview, { width: frameW, height: Math.round((frameW * 16) / 9) }]}>
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} surfaceType="textureView" accessibilityLabel={`Your video, the ${kept} seconds you keep, playing on a loop`} />
        </View>
        <Trimmer uri={video.uri} duration={video.durationSeconds} start={trim.start} end={trim.end} width={inner} onChange={changeTrim} onScrub={scrub} />
        <CoverPicker uri={video.uri} start={trim.start} end={trim.end} value={coverAt} onChange={setCoverAt} width={inner} />
      </FrostPage>
    );
  }

  // ---------------------------------------------------------------- posting

  if (step === 'posting') {
    const pct = Math.round(share * 100);
    return (
      <FrostPage title="Posting" hideBack contentStyle={{ flexGrow: 1, justifyContent: 'center', gap: 24 }}>
        {postError ? (
          <View style={{ gap: 16 }}>
            <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 22, lineHeight: 28, color: INK.title }}>
              {replyTo ? 'Your form check wasn’t posted' : 'Your reel wasn’t posted'}
            </Text>
            <InlineMessage text={postError} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <NeuButton label="Back" style={{ flex: 1 }} onPress={() => (setPostError(null), setStep('details'))} />
              <NeuButton label="Try again" icon="refresh" wellIcon height={50} style={{ flex: 1 }} onPress={post} />
            </View>
          </View>
        ) : (
          <View style={{ gap: 18 }} accessible accessibilityRole="progressbar" accessibilityLabel={`Posting your reel, ${pct}%`} accessibilityValue={{ min: 0, max: 100, now: pct }}>
            <BigNumber value={String(pct)} unit="%" size={56} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {/* Uploading: the arrow floats up and back until the reel is posted. */}
              <AnimatedIcon preset="upload" active size={20} color={TONE.action.ink} />
              <Text style={{ flexShrink: 1, fontFamily: font.family.medium, fontSize: 17, lineHeight: 23, color: INK.title }}>Posting your reel · {pct}%</Text>
            </View>
            <ProgressLine share={share} height={6} />
            <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>Keep FitCraft open until it finishes.</Text>
            <NeuButton label="Cancel" onPress={cancelPosting} style={{ alignSelf: 'flex-start' }} />
          </View>
        )}
      </FrostPage>
    );
  }

  // ---------------------------------------------------------------- done

  if (step === 'done' && created) {
    const body = replyTo
      ? `${replyName ?? 'They'} will get a notification, and it shows under Form checks on their reel.`
      : created.visibility === 'everyone'
        ? created.exploreState === 'pending'
          ? 'Followers can see it now. It joins Explore after a quick check. Only you see how many cheered.'
          : created.exploreState === 'held'
            ? 'Followers can see it now. It isn’t shown in Explore; you can see why on the reel.'
            : 'It can appear in Explore for people who move like you. Only you see how many cheered.'
        : created.visibility === 'followers'
          ? 'Your followers can watch it now.'
          : 'Only you can see it. You can change that any time.';
    return (
      <FrostPage
        title="Posted"
        hideBack
        contentStyle={{ flexGrow: 1, justifyContent: 'center', gap: 20 }}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NeuButton label="Done" style={{ flex: 1 }} onPress={() => (router.canGoBack() ? router.back() : router.replace('/explore'))} />
            <NeuButton label="View" icon="play" wellIcon height={50} style={{ flex: 1 }} onPress={() => router.replace(`/reels/${created.id}`)} />
          </View>
        }
      >
        <Enter>
          {/* Posted: the tick draws itself once (still with Reduce Motion). */}
          <View style={{ width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft }}>
            <AnimatedIcon preset="success" size={28} color={TONE.reward.ink} accessibilityLabel="Posted" />
          </View>
        </Enter>
        <Enter index={1}>
          <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.4, color: INK.title }}>
            {replyTo ? 'Your form check is live' : 'Your reel is live'}
          </Text>
        </Enter>
        <Enter index={2}>
          <Text style={{ fontFamily: font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>{body}</Text>
        </Enter>
      </FrostPage>
    );
  }

  // ---------------------------------------------------------------- details

  const trimmedNow = cuts(trim, video.durationSeconds);
  return (
    <FrostPage
      title="Details"
      backIcon="close"
      fallback="/explore"
      keyboard
      contentStyle={{ gap: 32 }}
      footer={<NeuButton label={replyTo ? 'Post form check' : 'Post reel'} icon="send" wellIcon height={56} onPress={post} />}
    >
      <PressableScale accessibilityRole="button" accessibilityLabel="Back to trim and cover" onPress={() => setStep('preview')} style={styles.backRow}>
        <Icon name="chevronLeft" size={16} color={INK.muted} />
        <Text style={{ fontFamily: font.family.medium, fontSize: 15, lineHeight: 20, color: INK.muted }}>
          Trim and cover{trimmedNow ? ` · ${reelLength(trim.end - trim.start)}` : ''}
        </Text>
      </PressableScale>

      {replyTo ? <ReplyingTo reel={original.data} /> : null}

      <CaptionField value={caption} onChange={setCaption} placeholder={replyTo ? `What should ${replyName ?? 'they'} keep, and what should change?` : undefined} />
      <TopicPicker value={topics} onChange={setTopics} />

      <View style={{ gap: 6 }}>
        <SectionLabel title="Link an activity" style={{ marginHorizontal: 2 }} />
        {linked ? (
          <View>
            <NavRow icon="move" tone="move" title={linked.title} body={linked.line.split(' · ').slice(1).join(' · ')} value="Change" onPress={() => setSheet('activity')} />
          </View>
        ) : suggestion ? (
          <OpenList>
            <NavRow icon="move" title={suggestion.line} body="Your latest session · tap to link it" value="Link" onPress={() => setPicked(suggestion)} />
            <NavRow icon="list" title="Choose another session" onPress={() => setSheet('activity')} />
          </OpenList>
        ) : (
          <View>
            <NavRow icon="move" title="Link an activity" body="Show its checked stats on your reel" onPress={() => setSheet('activity')} />
          </View>
        )}
        {linked ? <ToggleRow label="Show my stats" description="Sport, distance and time. Never a map or a place." value={showStats} onChange={setShowStats} /> : null}
      </View>

      <View style={{ gap: 6 }}>
        <SectionLabel title="Add a next step" style={{ marginHorizontal: 2 }} />
        <View>
          {nextStep ? (
            <NavRow icon={STEP_KIND[nextStep.type].icon} tone="action" title={nextStep.title} body={nextStep.kindLabel} value="Change" onPress={() => setSheet('step')} />
          ) : (
            <NavRow icon="plus" title="Add a next step" body="A challenge, club, course or routine to try" onPress={() => setSheet('step')} />
          )}
        </View>
      </View>

      <VisibilityChoice value={visibility} onChange={setVisibility} />
      <View>
        <ToggleRow label="Allow comments" value={allowComments} onChange={setAllowComments} />
        {replyTo ? null : <FormCheckToggle value={askFormCheck} onChange={setAskFormCheck} />}
      </View>
      {create.isError ? <InlineMessage text={refusalText(create.error)} /> : null}

      {sheet === 'activity' ? (
        <ActivitySheet
          value={linked?.id ?? null}
          onPick={(a) => {
            setPicked(a ? toLinked(a) : null);
            setUnlinked(!a);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'step' ? <NextStepSheet value={nextStep} onPick={setNextStep} onClose={() => setSheet(null)} /> : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  choice: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 84, paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.06)' },
  ruleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingVertical: 16 },
  hairline: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  linkedLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -12, paddingHorizontal: 2 },
  preview: { alignSelf: 'center', borderRadius: 28, overflow: 'hidden', backgroundColor: '#0E0F12', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start', marginBottom: -16 },
  replying: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 4, paddingHorizontal: 2 },
  replyThumb: { width: 48, height: 64, borderRadius: 12, overflow: 'hidden', backgroundColor: '#16171B', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
});
