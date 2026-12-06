import type { Activity, Units } from '@fitcraft/shared';
import { useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, PanResponder, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { keepRoutePhoto, pickFromGallery, preparePhoto, saveToPhotos, sharePhoto, writePhoto, type BackgroundPhoto } from '@/components/route-photo/actions';
import { ChoiceTrack, ControlRow, Notice, type Choice, type NoticeSpec } from '@/components/route-photo/Controls';
import { NO_ROUTE_TEXT, PHOTO_H, PHOTO_W, PLACES, TEMPLATES, activityPhotoInput, photoContent, templatesFor, type OverlayPlace, type PhotoInput, type TemplateKey } from '@/components/route-photo/model';
import { PostSheet } from '@/components/route-photo/PostSheet';
import { RouteCamera } from '@/components/route-photo/RouteCamera';
import { Studio } from '@/components/route-photo/Studio';
import type { Exporter } from '@/components/route-photo/types';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useActivity } from '@/features/activities/queries';
import { usePrivacyZones, useUnits } from '@/features/me/queries';
import { draftPhotoInput, photoBasis, useRoutePhotoDraft, type RoutePhotoDraft } from '@/features/record/routePhotoDraft';
import { errorMessage } from '@/lib/api';
import { outbox, type KeptRoutePhoto } from '@/lib/outbox';
import { useTheme } from '@/theme';
import { font } from '@fitcraft/ui-tokens';

const TITLE = 'Photo with route';
const INK = { hi: '#F4F8FC', body: '#C8D3E0', muted: '#A9B6C6' };
const web = Platform.OS === 'web';

type Source = 'camera' | 'gallery' | 'none';
type Busy = 'save' | 'share' | 'post' | 'use' | null;

/**
 * Where the photo comes from: an uploaded activity (post it from here), or
 * the recording on the save screen (`?draft=1`), whose photo goes back to
 * that screen and is posted with the activity when it is saved.
 */
type Mode = { kind: 'activity'; activity: Activity } | { kind: 'draft'; draft: RoutePhotoDraft };

/** How wide the preview can be so the photo and its controls fit on one screen (smaller phones scroll). */
function usePreviewWidth(extra: number) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Page header (72), footer (~72), three control rows with gaps (~180) and the page's gaps.
  const room = height - insets.top - insets.bottom - 72 - 76 - 182 - extra;
  const fit = Math.floor(room / (PHOTO_H / PHOTO_W));
  return Math.max(Math.min(width - 40, 260), Math.min(width - 40, fit, 460));
}

/**
 * Photo with route: your photo (camera or gallery) or a dark card, with the
 * route and your numbers drawn on top, saved as a 1080 x 1350 picture to
 * share, save or post. Owner only.
 */
export default function RoutePhotoScreen() {
  const { draft } = useLocalSearchParams<{ draft?: string }>();
  return draft === '1' ? <DraftScreen /> : <ActivityScreen />;
}

/** Before saving: the recording the save screen handed over. */
function DraftScreen() {
  const router = useRouter();
  const units = useUnits();
  const draft = useRoutePhotoDraft((s) => s.draft);
  const input = useMemo(() => (draft ? draftPhotoInput(draft) : null), [draft]);
  if (!draft || !input) {
    return (
      <FrostPage scene="activity" title={TITLE} backIcon="close" fallback="/record">
        <Stack.Screen options={{ headerShown: false }} />
        <EmptyState icon="image" title="Nothing to make a photo from" body="Open the activity you're saving, then choose Create photo." action={{ label: 'Go back', onPress: () => (router.canGoBack() ? router.back() : router.replace('/record')) }} />
      </FrostPage>
    );
  }
  return <Creator input={input} mode={{ kind: 'draft', draft }} units={units} />;
}

function ActivityScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const q = useActivity(id ?? '');
  const units = useUnits();
  const back = () => (router.canGoBack() ? router.back() : router.replace(id ? `/activity/${id}` : '/you'));
  const input = useMemo(() => (q.data ? activityPhotoInput(q.data) : null), [q.data]);

  if (!id || q.isLoading || q.isError || !q.data || !input) {
    return (
      <FrostPage scene="activity" title={TITLE} backIcon="close" fallback={id ? `/activity/${id}` : '/you'}>
        <Stack.Screen options={{ headerShown: false }} />
        {!id ? (
          <EmptyState icon="image" title="No activity chosen" body="Open one of your activities, then choose Photo with route." action={{ label: 'Go back', onPress: back }} />
        ) : q.isLoading ? (
          <SkeletonOut style={{ gap: 16 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
            <Skeleton height={440} radius={24} />
            <Skeleton height={44} radius={22} />
            <Skeleton height={44} radius={22} />
            <Skeleton height={44} radius={22} />
          </SkeletonOut>
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load this activity" />
        )}
      </FrostPage>
    );
  }

  if (!q.data.isMine) {
    return (
      <FrostPage scene="activity" title={TITLE} backIcon="close" fallback={`/activity/${id}`}>
        <Stack.Screen options={{ headerShown: false }} />
        <EmptyState icon="lock" title="Only the athlete can make this photo" body="Route photos are made from your own activities. Open one of yours to make one." action={{ label: 'Go back', onPress: back }} />
      </FrostPage>
    );
  }

  return <Creator input={input} mode={{ kind: 'activity', activity: q.data }} units={units} />;
}

function Creator({ input, mode, units }: { input: PhotoInput; mode: Mode; units: Units }) {
  const t = useTheme();
  const router = useRouter();
  const reduce = useReducedMotion();
  const { width: screenW } = useWindowDimensions();
  const zones = usePrivacyZones();
  const [camPerm, requestCam] = useCameraPermissions();
  const draft = mode.kind === 'draft' ? mode.draft : null;
  const a = mode.kind === 'activity' ? mode.activity : null;
  // Change, from the save screen: the same photo and look as last time.
  const [earlier] = useState(() => (draft ? (useRoutePhotoDraft.getState().studio[draft.recordingId] ?? null) : null));

  const content = useMemo(() => photoContent(input, units), [input, units]);
  const templates = useMemo(() => templatesFor(content), [content]);
  const [template, setTemplate] = useState<TemplateKey>(() => (earlier && templates.some((x) => x.key === earlier.template) ? earlier.template : templates[0]!.key));
  // Centred on the dark card, at the foot of a photo, until the member chooses.
  const [place, setPlace] = useState<OverlayPlace>(earlier?.place ?? 'middle');
  const placeChosen = useRef(earlier?.placeChosen ?? false);
  const [photo, setPhoto] = useState<BackgroundPhoto | null>(earlier?.photo ?? null);
  const [source, setSource] = useState<Source>(earlier?.photo ? earlier.source : 'none');
  const [preparing, setPreparing] = useState(false);
  const [ready, setReady] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<NoticeSpec | null>(null);
  const [posting, setPosting] = useState<string | null>(null);
  const exporterRef = useRef<Exporter | null>(null);
  const exported = useRef<{ key: string; uri: string } | null>(null);
  const noticeId = useRef(0);
  // A photo made before saving that couldn't be posted then: offer it here.
  const [kept, setKept] = useState<KeptRoutePhoto | null>(() => (a ? outbox.keptRoutePhoto(a.id) : null));
  const [postingKept, setPostingKept] = useState(false);

  // The draft footer has a second row (Use with this activity, then Save and Share).
  const previewW = usePreviewWidth((content.noRoute ? 44 : 0) + (draft ? 64 : 0));
  const narrow = screenW < 360;

  // Remember the choices, so Change on the save screen reopens on them.
  const recordingId = draft?.recordingId ?? null;
  useEffect(() => {
    if (recordingId) useRoutePhotoDraft.getState().remember(recordingId, { photo, source, template, place, placeChosen: placeChosen.current });
  }, [recordingId, photo, source, template, place]);

  const say = useCallback((n: Omit<NoticeSpec, 'id'>) => setNotice({ ...n, id: ++noticeId.current }), []);
  // Good news clears itself; anything that needs a decision stays until dismissed.
  useEffect(() => {
    if (notice?.tone !== 'success' || notice.action) return;
    const timer = setTimeout(() => setNotice((n) => (n?.id === notice.id ? null : n)), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  // ------------------------------------------------------------ background

  const applyPhoto = async (picked: BackgroundPhoto, from: Source) => {
    setPreparing(true);
    try {
      const prepared = await preparePhoto(picked);
      setPhoto(prepared);
      if (!placeChosen.current) setPlace('bottom');
      setSource(from);
      setNotice(null);
    } catch {
      say({ tone: 'warning', text: "Couldn't open that photo. Try another one." });
    } finally {
      setPreparing(false);
    }
  };

  const settings = { label: 'Open Settings', onPress: () => void Linking.openSettings() };

  const openGallery = async () => {
    setCameraOpen(false);
    try {
      const res = await pickFromGallery();
      if (res.kind === 'photo') await applyPhoto(res.photo, 'gallery');
      else if (res.kind === 'blocked') say({ tone: 'warning', text: 'Photo access is off for FitCraft. Allow it in Settings to choose a photo.', action: settings });
    } catch (e) {
      say({ tone: 'warning', text: errorMessage(e) });
    }
  };

  const openCamera = async () => {
    if (camPerm?.granted) {
      setCameraOpen(true);
      return;
    }
    if (!camPerm || camPerm.canAskAgain) {
      const r = await requestCam();
      if (r.granted) {
        setCameraOpen(true);
        return;
      }
      if (r.canAskAgain) {
        say({ tone: 'info', text: 'To take a photo here, FitCraft needs the camera. You can also choose one from your gallery.' });
        return;
      }
    }
    say({ tone: 'warning', text: 'Camera access is off for FitCraft. Turn it on in Settings, or choose a photo from your gallery.', action: settings });
  };

  const chooseSource = (s: Source) => {
    void Haptics.selectionAsync().catch(() => undefined);
    if (s === 'camera') void openCamera();
    else if (s === 'gallery') void openGallery();
    else {
      setPhoto(null);
      setSource('none');
      if (!placeChosen.current) setPlace('middle');
    }
  };

  // ------------------------------------------------------------ templates and swiping

  const shift = useSharedValue(0);
  const fade = useSharedValue(1);
  const previewStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shift.get() }], opacity: fade.get() }));

  const step = useCallback(
    (dir: 1 | -1) => {
      const i = templates.findIndex((x) => x.key === template);
      const next = templates[i + dir];
      if (!next) {
        shift.set(reduce ? 0 : withSpring(0, { damping: 18, stiffness: 260 }));
        return;
      }
      void Haptics.selectionAsync().catch(() => undefined);
      setTemplate(next.key);
      if (reduce) {
        shift.set(0);
        return;
      }
      // The new look slides in from the side it came from.
      shift.set(dir * 28);
      shift.set(withSpring(0, { damping: 20, stiffness: 240 }));
      fade.set(0.55);
      fade.set(withTiming(1, { duration: 220 }));
    },
    [templates, template, reduce, shift, fade],
  );

  const pan = useMemo(
    () =>
      PanResponder.create({
        // Only clear sideways swipes; up and down still scroll the page.
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
        onPanResponderMove: (_e, g) => {
          if (!reduce) shift.set(g.dx * 0.28);
        },
        onPanResponderRelease: (_e, g) => {
          if (g.dx < -48 || g.vx < -0.5) step(1);
          else if (g.dx > 48 || g.vx > 0.5) step(-1);
          else shift.set(reduce ? 0 : withSpring(0, { damping: 18, stiffness: 260 }));
        },
        onPanResponderTerminate: () => shift.set(reduce ? 0 : withSpring(0)),
      }),
    [step, reduce, shift],
  );

  const pickTemplate = (k: TemplateKey) => {
    if (k === template) return;
    const dir = templates.findIndex((x) => x.key === k) > templates.findIndex((x) => x.key === template) ? 1 : -1;
    void Haptics.selectionAsync().catch(() => undefined);
    setTemplate(k);
    if (!reduce) {
      shift.set(dir * 20);
      shift.set(withSpring(0, { damping: 20, stiffness: 240 }));
      fade.set(0.6);
      fade.set(withTiming(1, { duration: 200 }));
    }
  };

  // ------------------------------------------------------------ export and actions

  const exportKey = `${photo?.uri ?? 'card'}|${template}|${place}|${units}`;
  const ensureExport = async (): Promise<string> => {
    if (exported.current?.key === exportKey) return exported.current.uri;
    const draw = exporterRef.current;
    if (!draw) throw new Error('The photo is still loading. Try again in a moment.');
    const bytes = await draw();
    if (!bytes) throw new Error("Couldn't make the photo. Please try again.");
    const uri = await writePhoto(bytes);
    exported.current = { key: exportKey, uri };
    return uri;
  };

  const run = async (what: Exclude<Busy, null>, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      say({ tone: 'warning', text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run('save', async () => {
      const uri = await ensureExport();
      let result: Awaited<ReturnType<typeof saveToPhotos>>;
      try {
        result = await saveToPhotos(uri);
      } catch {
        say({ tone: 'warning', text: "Couldn't save to your photos here. Use Share and choose Save image instead.", action: { label: 'Share', onPress: () => void share() } });
        return;
      }
      if (result === 'saved') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        say({ tone: 'success', text: 'Saved to your photos' });
      } else if (result === 'downloaded') say({ tone: 'success', text: 'Downloaded as a picture' });
      else if (result === 'denied') say({ tone: 'info', text: 'To save, allow FitCraft to add photos. You can also use Share and choose Save image.' });
      else say({ tone: 'warning', text: 'FitCraft can’t add photos to your library. Allow it in Settings, or use Share.', action: settings });
    });

  const share = () =>
    run('share', async () => {
      const uri = await ensureExport();
      const result = await sharePhoto(uri);
      if (result === 'downloaded') say({ tone: 'success', text: 'Downloaded as a picture' });
      else if (result === 'unavailable') say({ tone: 'info', text: 'Sharing isn’t available on this device. Save it to your photos instead.' });
    });

  const post = () =>
    run('post', async () => {
      const uri = await ensureExport();
      setPosting(uri);
    });

  /** Before saving: keep the photo on the phone and hand it back to the save screen, which posts it with the activity. */
  const attachToActivity = () =>
    run('use', async () => {
      if (!draft) return;
      const uri = await ensureExport();
      const keptUri = await keepRoutePhoto(uri, draft.recordingId);
      useRoutePhotoDraft.getState().attach(draft.recordingId, {
        uri: keptUri,
        showsRoute: !!TEMPLATES.find((x) => x.key === template)?.needsRoute && content.route.length > 1,
        basis: photoBasis(draft, template),
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if (router.canGoBack()) router.back();
      else router.replace('/record/save');
    });

  // ------------------------------------------------------------ layout

  const zoneCount = zones.data?.length ?? 0;
  const sources: Choice<Source>[] = [
    ...(web ? [] : [{ key: 'camera' as const, label: 'Camera', hint: 'Take a photo now' }]),
    { key: 'gallery', label: 'Gallery', hint: 'Choose a photo from your gallery' },
    { key: 'none', label: 'No photo', hint: 'Your route on a dark card' },
  ];
  const describe = `${TEMPLATES.find((x) => x.key === template)?.label ?? 'Route photo'}${photo ? ' on your photo' : ' on a dark card'}, ${content.stats.map((s) => `${s.label} ${s.value} ${s.unit}`.trim()).join(', ')}`;

  const saveButton = (
    <NeuButton
      label={busy === 'save' && !narrow ? 'Saving…' : 'Save'}
      icon={narrow ? undefined : 'galleryAdd'}
      accessibilityLabel={web ? 'Download the photo' : 'Save to your photos'}
      disabled={!ready || !!busy}
      style={{ flex: 1 }}
      onPress={() => void save()}
    />
  );
  const shareButton = (
    <NeuButton label={busy === 'share' && !narrow ? 'Opening…' : 'Share'} icon={narrow ? undefined : 'share'} accessibilityLabel="Share the photo" disabled={!ready || !!busy} style={{ flex: 1 }} onPress={() => void share()} />
  );

  const footer = draft ? (
    <View style={{ gap: 10 }}>
      {notice ? <Notice notice={notice} onClose={() => setNotice(null)} /> : null}
      <NeuButton
        label={busy === 'use' ? 'Adding the photo…' : 'Use with this activity'}
        icon="check"
        wellIcon
        height={54}
        accessibilityHint="Goes back to the save screen. The photo posts with this activity when you save."
        disabled={!ready || !!busy}
        onPress={() => void attachToActivity()}
      />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {saveButton}
        {shareButton}
      </View>
    </View>
  ) : (
    <View>
      {notice ? <Notice notice={notice} onClose={() => setNotice(null)} /> : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {saveButton}
        <NeuButton
          label={busy === 'post' && !narrow ? 'Preparing…' : 'Post'}
          icon={narrow ? undefined : 'feed'}
          accessibilityLabel="Post to your feed"
          disabled={!ready || !!busy}
          style={{ flex: 1 }}
          onPress={() => void post()}
        />
        <NeuButton
          label={busy === 'share' && !narrow ? 'Opening…' : 'Share'}
          icon={narrow ? undefined : 'share'}
          wellIcon={!narrow}
          accessibilityLabel="Share the photo"
          disabled={!ready || !!busy}
          style={{ flex: narrow ? 1 : 1.15 }}
          onPress={() => void share()}
        />
      </View>
    </View>
  );

  return (
    <FrostPage scene="activity" title={TITLE} titleIcon="image" backIcon="close" fallback={a ? `/activity/${a.id}` : '/record/save'} footer={footer} contentStyle={{ gap: 14, paddingBottom: 28 }}>
      <Stack.Screen options={{ headerShown: false }} />

      {kept && a ? (
        <Notice
          notice={{ id: -1, tone: 'info', text: "The photo you made before saving wasn't posted. It's still on this phone.", action: { label: 'Post it', onPress: () => setPostingKept(true) } }}
          onClose={() => setKept(null)}
        />
      ) : null}

      <Enter>
        <View style={{ alignItems: 'center' }}>
          <Animated.View {...pan.panHandlers} style={[styles.frame, { width: previewW, height: previewW * (PHOTO_H / PHOTO_W) }, previewStyle]} accessibilityHint="Swipe left or right for another look">
            <Studio
              width={previewW}
              photoUri={photo?.uri ?? null}
              template={template}
              place={place}
              route={content.route}
              stats={content.stats}
              title={content.title}
              subtitle={content.subtitle}
              exporterRef={exporterRef}
              onReady={setReady}
              onPhotoError={() => {
                setPhoto(null);
                setSource('none');
                say({ tone: 'warning', text: "Couldn't open that photo. Try another one." });
              }}
              accessibilityLabel={describe}
            />
            {!ready || preparing ? (
              <View style={[StyleSheet.absoluteFill, styles.loading]} accessibilityLabel={preparing ? 'Getting your photo ready' : 'Drawing your route'}>
                <ActivityIndicator color={INK.hi} />
                <Text style={{ fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: INK.body }}>{preparing ? 'Getting your photo ready' : 'Drawing your route'}</Text>
              </View>
            ) : null}
          </Animated.View>
        </View>
      </Enter>

      {content.noRoute ? (
        <View style={styles.note}>
          <Icon name={content.noRoute === 'hidden' ? 'eyeOff' : 'info'} size={17} color={INK.muted} />
          <Text style={styles.noteText}>{NO_ROUTE_TEXT[draft && content.noRoute === 'hidden' ? 'draftHidden' : content.noRoute]}</Text>
        </View>
      ) : null}

      <Enter index={1} style={{ gap: 12 }}>
        <ControlRow label="Photo">
          <ChoiceTrack accessibilityLabel="Background" options={sources} value={source} onPress={chooseSource} />
        </ControlRow>
        <ControlRow label="Look">
          <ChoiceTrack accessibilityLabel="Look" scroll={templates.length > 2} options={templates.map((x) => ({ key: x.key, label: x.label, hint: x.hint }))} value={template} onPress={pickTemplate} />
        </ControlRow>
        <ControlRow label="Position">
          <ChoiceTrack
            accessibilityLabel="Where the numbers sit"
            options={PLACES}
            value={place}
            onPress={(k) => {
              placeChosen.current = true;
              setPlace(k);
            }}
          />
        </ControlRow>
      </Enter>

      {!content.noRoute ? (
        <Enter index={2}>
          <View style={[styles.note, { marginTop: 6 }]}>
            <Icon name="shield" size={17} color={INK.muted} />
            {zoneCount > 0 ? (
              <Text style={styles.noteText}>The route is the one others see: where it starts and ends inside your privacy zones stays hidden.</Text>
            ) : (
              <Text style={styles.noteText}>
                This shows the whole route, start and finish included.{' '}
                <Text accessibilityRole="link" onPress={() => router.push('/settings/privacy-zones')} style={[styles.noteText, { color: '#8DBBFF', fontFamily: t.font.family.medium }]}>
                  Add a privacy zone
                </Text>{' '}
                to hide them on future activities.
              </Text>
            )}
          </View>
        </Enter>
      ) : null}

      {!web ? (
        <RouteCamera
          visible={cameraOpen}
          onClose={() => setCameraOpen(false)}
          onGallery={() => void openGallery()}
          onShot={(p) => {
            setCameraOpen(false);
            void applyPhoto(p, 'camera');
          }}
        />
      ) : null}

      {a ? (
        <PostSheet
          visible={!!posting}
          imageUri={posting}
          activity={a}
          onClose={() => setPosting(null)}
          onPosted={(postId) => {
            setPosting(null);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
            say({ tone: 'success', text: 'Posted to your feed', action: { label: 'View', onPress: () => router.push(`/post/${postId}`) } });
          }}
        />
      ) : null}
      {a && kept ? (
        <PostSheet
          visible={postingKept}
          imageUri={kept.uri}
          activity={a}
          initialCaption={kept.caption}
          onClose={() => setPostingKept(false)}
          onPosted={(postId) => {
            outbox.settleRoutePhoto(kept.outboxId, postId);
            setPostingKept(false);
            setKept(null);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
            say({ tone: 'success', text: 'Posted to your feed', action: { label: 'View', onPress: () => router.push(`/post/${postId}`) } });
          }}
        />
      ) : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: '#121822' },
  loading: { alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: 'rgba(12,16,22,0.72)' },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 4 },
  noteText: { flex: 1, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted },
});
