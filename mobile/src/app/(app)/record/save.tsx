import { processTrack } from '@fitcraft/geo';
import { createActivitySchema, GPS_SPORTS, localDateOf, type Sport, type Visibility } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Platform, View } from 'react-native';

import { INK, Section, StatGrid, type Stat } from '@/components/activity/Parts';
import { EffortPicker } from '@/components/EffortPicker';
import { CardChip, CardHeader, CardWell } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, GlassCard, NeuButton, TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { ElevationProfile } from '@/components/map/ElevationProfile';
import { StreetMap } from '@/components/map/StreetMap';
import { AnimatedIcon } from '@/components/motion';
import { Hairline, MetricRow, QuietAction, RecordPage, type Metric } from '@/components/record/Parts';
import { RoutePhotoCard } from '@/components/record/RoutePhotoCard';
import { CompareList, SplitsChart } from '@/components/record/SaveParts';
import { deleteRoutePhoto, postRoutePhoto } from '@/components/route-photo/actions';
import { hasDrawableRoute } from '@/components/route-photo/model';
import { SportPicker } from '@/components/SportPicker';
import { VisibilityPicker } from '@/components/VisibilityPicker';
import { EmptyState, InlineMessage, PressableScale, Text, TextField, ToggleRow } from '@/components/ui';
import { useCreateActivity, useMyActivities } from '@/features/activities/queries';
import { useMeData, usePrivacyZones, useUnits } from '@/features/me/queries';
import { useProfileInsights } from '@/features/profile/insights';
import { discardRecording, resumeRecording, stopLocationSource } from '@/features/record/engine';
import { activeElapsedMs, recordingDb, sessionDistance, toTrackPoints, type RecordingRow } from '@/features/record/recordingDb';
import { elevationSamples, reviewSession, sessionEnergy } from '@/features/record/review';
import { photoBasis, staleReason, useRoutePhotoDraft } from '@/features/record/routePhotoDraft';
import { useOutboxItem } from '@/features/record/useOutbox';
import { followRoute } from '@/features/routes/follow';
import { useSaveRoute } from '@/features/routes/queries';
import { errorMessage } from '@/lib/api';
import { defaultActivityTitle, distanceUnit, distanceValue, formatDateTime, formatDistance, formatDuration, formatElevation, formatPace, formatPaceOrSpeed, formatSpeed, splitLengthM, sportLabel, usesSpeed } from '@/lib/format';
import { zodFieldErrors } from '@/lib/forms';
import { outbox, type OutboxRoutePhoto, type OutboxState } from '@/lib/outbox';
import { qk } from '@/lib/queryClient';
import { SPORT_ICON } from '@/lib/sports';
import { supabase } from '@/lib/supabase';
import { hourIn, isoWithOffset } from '@/lib/time';
import { useTheme } from '@/theme';

/** An upload that didn't go through the phone's outbox (the web preview posts straight away). */
interface DirectUpload {
  state: OutboxState;
  serverId: string | null;
  lastError: string | null;
  retry: () => void;
  /** The route photo made before saving, posted straight after (the web preview has no outbox). */
  routePhoto?: OutboxRoutePhoto | null;
}

/** Yes or no before something that can't be undone in place (the web preview has no native dialog). */
function ask(title: string, body: string, yes: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${title}\n\n${body}`)) onYes();
    return;
  }
  Alert.alert(title, body, [
    { text: 'Cancel', style: 'cancel' },
    { text: yes, style: 'destructive', onPress: onYes },
  ]);
}

/** A row you tap as a unit: a tinted icon well, a title and one quiet line. */
function ActionRow({ icon, tone, title, line, onPress, motion, motionActive }: { icon: IconName; tone?: Tone; title: string; line: string; onPress: () => void; motion?: 'success' | 'upload'; motionActive?: boolean }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={`${title}. ${line}`} onPress={onPress} haptic="light" scaleTo={0.985} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 }}>
      <CardWell key={motion ?? icon} icon={icon} tone={tone} size={46} motion={motion} motionActive={motionActive} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>{title}</Text>
        <Text style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.meta }}>{line}</Text>
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/**
 * After Save: the upload (from the phone's outbox), then what to do with the
 * activity once FitCraft has it: open it, make a photo with the route, or
 * post it to the feed.
 */
function UploadStatus({
  id,
  title,
  line,
  routeName = null,
  direct,
  withPhoto = false,
}: {
  id: string;
  title: string;
  /** "6.12 km · 32:55" */
  line: string;
  /** Also save the route under this name once the activity is uploaded. */
  routeName?: string | null;
  direct?: DirectUpload;
  /** A route photo made before saving goes up with it. */
  withPhoto?: boolean;
}) {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const item = useOutboxItem(direct ? undefined : id);
  const { mutateAsync: saveRoute } = useSaveRoute();
  const routeAsked = useRef(false);
  const [route, setRoute] = useState<'saving' | 'saved' | 'failed' | null>(null);

  const state: OutboxState = direct?.state ?? item?.state ?? 'pending';
  const serverId = direct?.serverId ?? item?.serverId ?? null;
  const lastError = direct?.lastError ?? item?.lastError ?? null;
  const attempts = item?.attempts ?? 0;

  useEffect(() => {
    if (state !== 'done' || !serverId || !routeName || routeAsked.current) return;
    // The route is saved from the uploaded activity (privacy-trimmed by the server); if that fails it can be saved from the activity page.
    routeAsked.current = true;
    setRoute('saving');
    void saveRoute({ name: routeName.slice(0, 60), source: 'activity', activityId: serverId })
      .then(() => setRoute('saved'))
      .catch(() => setRoute('failed'));
  }, [state, serverId, routeName, saveRoute]);

  const retry = () => (direct ? direct.retry() : outbox.retry(id));

  // The route photo: it waits for the activity, then posts (and retries) on its own.
  const photo = direct ? (direct.routePhoto ?? null) : (item?.routePhoto ?? null);
  const photoState = photo?.state ?? (withPhoto ? 'waiting' : null);
  useEffect(() => {
    if (photoState === 'done') void qc.invalidateQueries({ queryKey: qk.feed });
  }, [photoState, qc]);

  if (state === 'done' && serverId) {
    return (
      <RecordPage
        title="Saved"
        gap={34}
        footer={
          <View style={{ gap: 4 }}>
            <NeuButton label="View activity" icon="arrowRight" wellIcon height={56} onPress={() => router.replace(`/activity/${serverId}`)} />
            <QuietAction label="Done" onPress={() => router.replace('/record')} />
          </View>
        }
      >
        <View style={{ alignItems: 'center', gap: 12, paddingTop: 28, paddingHorizontal: 8 }} accessibilityLiveRegion="polite">
          <View style={{ width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft, borderWidth: 1, borderColor: TONE.reward.wash }}>
            <AnimatedIcon preset="success" size={40} color={TONE.reward.ink} accessibilityLabel="Saved" />
          </View>
          <Text accessibilityRole="header" style={{ fontSize: 26, lineHeight: 32, fontFamily: t.font.family.semibold, color: INK.title, textAlign: 'center' }}>
            {title} is saved
          </Text>
          <Text style={{ fontSize: 16, lineHeight: 23, fontFamily: t.font.family.regular, color: INK.body, textAlign: 'center' }}>{line}</Text>
          {route ? (
            <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: route === 'failed' ? t.colors.warning : INK.muted, textAlign: 'center' }}>
              {route === 'saving' ? 'Saving the route to your routes…' : route === 'saved' ? 'Route saved. Follow it again from Record.' : "Couldn't save the route. You can save it from the activity page."}
            </Text>
          ) : null}
        </View>
        <Section title="Share it">
          <View accessibilityLiveRegion="polite">
            {photoState === 'done' ? (
              <ActionRow
                icon="check"
                tone="reward"
                motion="success"
                title="Photo posted"
                line="It's on your feed with this activity"
                onPress={() => (photo?.postId ? router.push(`/post/${photo.postId}`) : router.replace(`/activity/${serverId}`))}
              />
            ) : photoState === 'gave_up' ? (
              <ActionRow
                icon="image"
                title="Photo not posted yet"
                line="It's kept on this phone. Open it to post it."
                onPress={() => router.push({ pathname: '/activity/route-photo', params: { id: serverId } })}
              />
            ) : photoState ? (
              <ActionRow
                icon="upload"
                tone="action"
                motion="upload"
                motionActive
                title="Posting your photo…"
                line={photo && photo.attempts > 0 ? 'No luck yet. Trying again in a moment.' : 'It goes to your feed with this activity'}
                onPress={() => router.replace(`/activity/${serverId}`)}
              />
            ) : (
              <ActionRow icon="camera" tone="move" title="Photo with your route" line="Your route and stats over a photo, ready to share" onPress={() => router.push({ pathname: '/activity/route-photo', params: { id: serverId } })} />
            )}
            {/* A posted photo already links the activity; a second post would repeat it. */}
            {photoState && photoState !== 'gave_up' ? null : (
              <>
                <Hairline inset={60} />
                <ActionRow
                  icon="feed"
                  tone="action"
                  title="Post to feed"
                  line="Followers see it with your map and a note"
                  onPress={() => router.push({ pathname: '/post/compose', params: { linkedType: 'activity', linkedId: serverId, linkedTitle: title, type: 'activity' } })}
                />
              </>
            )}
          </View>
        </Section>
      </RecordPage>
    );
  }

  const failed = state === 'failed';
  return (
    <RecordPage
      title={failed ? 'Upload failed' : 'Saving'}
      footer={
        <View style={{ gap: 4 }}>
          {failed || attempts > 0 ? <NeuButton label={failed ? 'Try again' : 'Retry now'} icon="refresh" wellIcon height={54} onPress={retry} /> : null}
          <QuietAction label="Done, keep uploading in the background" onPress={() => router.replace('/')} />
        </View>
      }
    >
      <View style={{ alignItems: 'center', gap: 14, paddingTop: 56, paddingHorizontal: 8 }} accessibilityLiveRegion="polite">
        {failed ? <Icon name="alert" size={40} color={t.colors.danger} /> : <AnimatedIcon preset="upload" active size={44} color={TONE.action.ink} accessibilityLabel="Uploading" />}
        <Text accessibilityRole="header" style={{ fontSize: 26, lineHeight: 32, fontFamily: t.font.family.semibold, color: INK.title, textAlign: 'center' }}>
          {failed ? 'Upload failed' : 'Saved on this phone, uploading…'}
        </Text>
        <Text style={{ fontSize: 16, lineHeight: 23, fontFamily: t.font.family.regular, color: INK.body, textAlign: 'center' }}>
          {failed
            ? (lastError ?? 'The server rejected this activity.')
            : attempts
              ? `No connection yet. We'll keep retrying automatically${lastError ? ` (${lastError})` : ''}.`
              : 'Your activity is safe on this phone. Sharing opens here as soon as FitCraft confirms it.'}
          {withPhoto && !failed ? ' Your photo posts with it.' : ''}
        </Text>
      </View>
    </RecordPage>
  );
}

/** What was just recorded without GPS: the sport, its headline number, and the numbers that go with it. */
function SummaryHero({ sport, lead, metrics, note }: { sport: Sport; lead: { label: string; value: string; unit?: string }; metrics: Metric[]; note: string }) {
  const t = useTheme();
  return (
    <GlassCard level="hero" radius={32} tone="move" style={{ padding: 22, gap: 22 }}>
      <CardHeader icon={SPORT_ICON[sport]} tone="move" title={sportLabel(sport)} size="lg" header />
      <View accessible accessibilityLabel={`${lead.label} ${lead.value}${lead.unit ? ` ${lead.unit}` : ''}`} style={{ gap: 2 }}>
        <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.muted }}>{lead.label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, fontFamily: t.font.family.dot, fontSize: 60, lineHeight: 68, color: INK.title, fontVariant: ['tabular-nums'] }}>
            {lead.value}
          </Text>
          {lead.unit ? <Text style={{ fontSize: 18, lineHeight: 24, fontFamily: t.font.family.medium, color: INK.muted }}>{lead.unit}</Text> : null}
        </View>
      </View>
      <MetricRow items={metrics} />
      <Text style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted }}>{note}</Text>
    </GlassCard>
  );
}

/** One primary Save, with going back to the session and discarding kept quiet beneath it. */
function SaveFooter({ label, disabled, busy, onSave, onResume, onDiscard }: { label: string; disabled: boolean; busy?: boolean; onSave: () => void; onResume: () => void; onDiscard: () => void }) {
  return (
    <View style={{ gap: 4 }}>
      <NeuButton label={busy ? 'Saving…' : label} icon="check" wellIcon height={56} disabled={disabled || busy} onPress={onSave} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <QuietAction label="Resume" onPress={onResume} />
        <QuietAction label="Discard" danger onPress={onDiscard} />
      </View>
    </View>
  );
}

/** "5.2 km" split into the number and its unit. */
function parts(formatted: string): { value: string; unit?: string } {
  const [value, unit] = formatted.split(' ');
  return { value: value ?? '—', unit };
}

/** Saving a live workout without GPS: time, machine distance, heart rate and sets. */
function SaveIndoor({ row }: { row: RecordingRow }) {
  const router = useRouter();
  const units = useUnits();
  const hr = useMemo(() => recordingDb.loadHeartRate(row.id), [row.id]);
  const sets = useMemo(() => recordingDb.loadSets(row.id), [row.id]);
  const distance = useMemo(() => sessionDistance(row.id), [row.id]);
  const [elapsed] = useState(() => Math.max(1, Math.round(activeElapsedMs(row) / 1000)));
  const [title, setTitle] = useState(() => defaultActivityTitle(row.sport, hourIn(new Date(row.started_at), row.time_zone)));
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('followers');
  const [effort, setEffort] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [savedId, setSavedId] = useState<string | null>(null);
  if (savedId) return <UploadStatus id={savedId} title={title.trim() || sportLabel(row.sport)} line={`${sportLabel(row.sport)} · ${formatDuration(elapsed)}`} />;

  // A heart-rate or machine signal makes it device-measured; otherwise it is a timed workout.
  const measured = hr.length > 0 || distance > 0;
  const avgHr = hr.length ? Math.round(hr.reduce((a, h) => a + h.bpm, 0) / hr.length) : null;
  const tooShort = elapsed < 60;
  const volume = sets.reduce((v, s) => v + (s.reps ?? 0) * (s.weight_kg ?? 0), 0);

  const save = async () => {
    const deviceName = recordingDb.deviceName(row.id);
    const input = {
      idempotencyKey: row.id,
      sport: row.sport,
      source: measured ? ('ble_device' as const) : ('timer' as const),
      externalId: measured ? row.id : undefined,
      title: title.trim() || undefined,
      description: description.trim() || undefined,
      startedAt: isoWithOffset(new Date(row.started_at)),
      timeZone: row.time_zone,
      visibility,
      perceivedEffort: effort ?? undefined,
      elapsedSeconds: elapsed,
      distanceMeters: distance > 0 ? Math.round(distance) : undefined,
      heartRate: hr.length ? hr.map((h) => ({ t: h.t, bpm: h.bpm })) : undefined,
      sets: sets.length ? sets.map((s) => ({ exercise: s.exercise, setNo: s.set_no, reps: s.reps ?? undefined, weightKg: s.weight_kg ?? undefined })) : undefined,
      device: deviceName ? { name: deviceName } : undefined,
    };
    const parsed = createActivitySchema.safeParse(input);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    const { data: auth } = await supabase.auth.getSession();
    recordingDb.finish(row.id, () => outbox.enqueueActivity(parsed.data, `${title.trim() || sportLabel(row.sport)} · ${formatDuration(elapsed)}`, auth.session?.user.id ?? null));
    setSavedId(row.id);
    void outbox.process();
  };

  // The numbers this workout has; nothing shows as a bare dash.
  const metrics: Metric[] = [
    distance > 0 ? { label: 'Distance', ...parts(formatDistance(distance, units)) } : sets.length ? { label: 'Sets', value: String(sets.length) } : null,
    volume > 0 ? { label: 'Volume', value: Math.round(volume).toLocaleString(), unit: 'kg' } : null,
    avgHr ? { label: 'Avg heart rate', value: String(avgHr), unit: 'bpm' } : null,
  ].filter((m): m is Metric => !!m);

  return (
    <RecordPage
      title="Save workout"
      keyboard
      gap={28}
      footer={
        <SaveFooter
          label="Save workout"
          disabled={tooShort}
          onSave={() => void save()}
          onResume={() => {
            recordingDb.resume(row.id);
            router.replace('/record/indoor');
          }}
          onDiscard={() =>
            Alert.alert('Discard this workout?', 'It will be deleted from this phone. This cannot be undone.', [
              { text: 'Keep', style: 'cancel' },
              { text: 'Discard', style: 'destructive', onPress: () => void discardRecording(row.id).then(() => router.replace('/record')) },
            ])
          }
        />
      }
    >
      <SummaryHero
        sport={row.sport}
        lead={{ label: 'Time', value: formatDuration(elapsed) }}
        metrics={metrics}
        note={measured ? 'Device-measured: earns full $ProFit, and BurnCredits from your heart-rate energy.' : 'Timed only, with no sensor: earns $ProFit at a reduced rate and no BurnCredits.'}
      />
      {tooShort ? <InlineMessage tone="warning" text="Workouts under a minute can't be saved. Resume, or discard." /> : null}
      <Section title="Name and notes">
        <TextField label="Title" value={title} onChangeText={setTitle} maxLength={120} error={errors.title} />
        <TextField label="Description (optional)" value={description} onChangeText={setDescription} maxLength={2000} multiline error={errors.description} />
      </Section>
      <Section title="How it felt">
        <EffortPicker value={effort} onChange={setEffort} />
      </Section>
      <Section title="Who can see it">
        <VisibilityPicker value={visibility} onChange={setVisibility} />
      </Section>
    </RecordPage>
  );
}

/** A sentence in place of a number nobody has yet ("Add your weight…"). */
function Note({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta }}>{children}</Text>;
}

/**
 * The review before saving a GPS recording, in reading order: the route and
 * its three key numbers; the details; splits; elevation; how it compares with
 * your records and your last session; then the name, sport, effort and who
 * sees it. Everything is worked out on the phone from the same GPS track the
 * server recalculates on upload.
 */
export default function SaveRecording() {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const me = useMeData();
  const [row] = useState(() => recordingDb.getActive());
  const points = useMemo(() => (row ? recordingDb.loadPoints(row.id) : []), [row]);
  const heart = useMemo(() => (row ? recordingDb.loadHeartRate(row.id) : []), [row]);
  const track = useMemo(() => toTrackPoints(points, heart), [points, heart]);
  const [sport, setSport] = useState<Sport>(() => row?.sport ?? 'run');
  // The map and numbers trim the start and finish inside your privacy zones, as everyone else will see them.
  const zones = usePrivacyZones().data;
  const summary = useMemo(
    () => (row && track.length >= 2 ? processTrack(track, { sport, splitLengthM: splitLengthM(units), privacyZones: (zones ?? []).map((z) => ({ lat: z.lat, lng: z.lng, radiusM: z.radiusM })) }) : null),
    [row, track, sport, units, zones],
  );
  const elevation = useMemo(() => elevationSamples(points), [points]);
  const energy = useMemo(() => (summary ? sessionEnergy({ sport, summary, weightKg: me.health.weightKg, birthYear: me.health.birthYear, sex: me.health.sex }) : null), [summary, sport, me.health]);

  // Your history, to compare against: the latest sessions and your all-time records.
  const activities = useMyActivities();
  const insights = useProfileInsights(me.id, !!summary);
  const month = useMemo(() => (row ? localDateOf(new Date(row.started_at), row.time_zone).slice(0, 7) : ''), [row]);
  const review = useMemo(() => {
    if (!summary || !activities.data || insights.isLoading) return null;
    const history = activities.data.pages.flatMap((p) => p.items).filter((a) => a.isMine && a.id !== row?.id);
    const oldest = history[history.length - 1];
    const complete = !activities.hasNextPage || (!!oldest && oldest.localDate < `${month}-01`);
    return reviewSession({ sport, summary, units, month, history, complete, records: insights.data?.records ?? null });
  }, [summary, activities.data, activities.hasNextPage, insights.isLoading, insights.data, sport, units, month, row?.id]);

  const [title, setTitle] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('followers');
  const [hideMap, setHideMap] = useState(false);
  const [asRoute, setAsRoute] = useState(false);
  const [effort, setEffort] = useState<number | null>(null);
  const [picker, setPicker] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [savedId, setSavedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const create = useCreateActivity();
  const [direct, setDirect] = useState<Omit<DirectUpload, 'retry'> | null>(null);

  const shownTitle = title ?? (row ? defaultActivityTitle(sport, hourIn(new Date(row.started_at), row.time_zone)) : '');
  const line = summary ? `${formatDistance(summary.distanceM, units)} · ${formatDuration(summary.movingSeconds)}` : sportLabel(sport);

  // A photo with the route, made before saving: it posts with the activity once the activity is uploaded.
  const recordingId = row?.id ?? '';
  const attached = useRoutePhotoDraft((s) => s.attached[recordingId]) ?? null;
  useEffect(() => {
    if (recordingId) useRoutePhotoDraft.getState().hydrate(recordingId);
  }, [recordingId]);
  const routeDrawable = useMemo(() => hasDrawableRoute(summary?.polyline), [summary?.polyline]);
  const photoTitle = shownTitle.trim() || sportLabel(sport);
  const stale = attached && summary ? staleReason(attached.basis, photoBasis({ title: photoTitle, sport, distanceM: summary.distanceM, movingSeconds: summary.movingSeconds })) : null;
  /** What Save hands on: the photo, its words and who sees it (as the activity). */
  const photoForPost = useRef<{ uri: string; caption: string; visibility: Visibility } | null>(null);
  const [savedWithPhoto, setSavedWithPhoto] = useState(false);

  if (row?.kind === 'indoor') return <SaveIndoor row={row} />;

  const openPhoto = () => {
    if (!row || !summary) return;
    useRoutePhotoDraft.getState().open({
      recordingId: row.id,
      sport,
      title: photoTitle,
      startedAt: new Date(points[0]?.t ?? row.started_at).toISOString(),
      timeZone: row.time_zone,
      distanceM: summary.distanceM,
      movingSeconds: summary.movingSeconds,
      elapsedSeconds: summary.elapsedSeconds,
      avgSpeedMps: summary.avgSpeedMps > 0 ? summary.avgSpeedMps : null,
      maxSpeedMps: summary.maxSpeedMps > 0 ? summary.maxSpeedMps : null,
      elevationGainM: summary.elevationGainM,
      kcal: energy?.kcal ?? null,
      avgHr: summary.avgHr,
      polyline: summary.polyline || null,
      hideMap,
    });
    router.push({ pathname: '/activity/route-photo', params: { draft: '1' } });
  };

  // Hide map keeps the route private, so a photo that draws it can't stay attached.
  const changeHideMap = (on: boolean) => {
    if (on && attached?.showsRoute && row) {
      ask('Hide the map and remove the photo?', 'Your photo shows the route. With Hide map on, the route stays private, so the photo comes off.', 'Hide map', () => {
        useRoutePhotoDraft.getState().remove(row.id);
        setHideMap(true);
      });
      return;
    }
    setHideMap(on);
  };

  if (!row) {
    return (
      <FrostPage title="Save activity" fallback="/record">
        <EmptyState icon="info" title="No recording to save" body="It was saved or discarded already." action={{ label: 'Back to Record', onPress: () => router.replace('/record') }} />
      </FrostPage>
    );
  }

  const input = () =>
    createActivitySchema.safeParse({
      idempotencyKey: row.id,
      sport,
      source: 'recorded' as const,
      title: shownTitle.trim() || undefined,
      description: description.trim() || undefined,
      startedAt: isoWithOffset(new Date(points[0]?.t ?? row.started_at)),
      timeZone: row.time_zone,
      visibility,
      hideMap,
      perceivedEffort: effort ?? undefined,
      points: track,
      device: recordingDb.deviceName(row.id) ? { name: recordingDb.deviceName(row.id)! } : undefined,
    });

  // The web preview has no outbox on the device: it posts straight away and keeps the recording until that works.
  const postDirect = (data: Parameters<typeof create.mutateAsync>[0]) => {
    setDirect({ state: 'pending', serverId: null, lastError: null });
    create
      .mutateAsync(data)
      .then((a) => {
        recordingDb.finish(row.id, () => undefined);
        const photo = photoForPost.current;
        setDirect({ state: 'done', serverId: a.id, lastError: null, routePhoto: photo ? { state: 'pending', attempts: 0, postId: null } : null });
        if (photo) {
          photoForPost.current = null;
          postRoutePhoto({ ...photo, activityId: a.id, userId: me.id })
            .then((p) => setDirect((d) => (d ? { ...d, routePhoto: { state: 'done', attempts: 1, postId: p.id } } : d)))
            .catch(() => setDirect((d) => (d ? { ...d, routePhoto: { state: 'gave_up', attempts: 1, postId: null } } : d)));
        }
      })
      .catch((e: unknown) => setDirect({ state: 'failed', serverId: null, lastError: errorMessage(e) }));
  };

  const save = async () => {
    const parsed = input();
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setBusy(true);
    await stopLocationSource();
    followRoute(null);
    // The photo posts with the same visibility as the activity, its title as the words.
    const photo = attached && !(hideMap && attached.showsRoute) ? { uri: attached.uri, caption: attached.caption ?? photoTitle, visibility } : null;
    photoForPost.current = photo;
    setSavedWithPhoto(!!photo);
    // From here the upload owns the photo; one that can't go (Hide map went on after a route photo was attached) is deleted.
    const handOver = () => {
      if (!attached) return;
      useRoutePhotoDraft.getState().handOver(row.id);
      if (!photo) deleteRoutePhoto(attached.uri);
    };
    if (Platform.OS === 'web') {
      handOver();
      setSavedId(row.id);
      postDirect(parsed.data);
      return;
    }
    const { data: auth } = await supabase.auth.getSession();
    const owner = auth.session?.user.id ?? null;
    // One transaction: the upload (and its photo) are queued and the recording cleared together,
    // so a crash can never lose the track or queue it twice.
    recordingDb.finish(row.id, () => {
      outbox.enqueueActivity(parsed.data, `${shownTitle.trim() || sportLabel(sport)} · ${summary ? formatDistance(summary.distanceM, units) : ''}`, owner);
      if (photo) outbox.attachRoutePhoto(row.id, photo, owner);
    });
    handOver();
    setSavedId(row.id);
    void outbox.process();
  };

  if (savedId) {
    const parsed = Platform.OS === 'web' ? input() : null;
    const withPhoto = savedWithPhoto;
    return (
      <UploadStatus
        id={savedId}
        title={shownTitle.trim() || sportLabel(sport)}
        line={line}
        routeName={asRoute ? shownTitle.trim() || sportLabel(sport) : null}
        direct={direct ? { ...direct, retry: () => parsed?.success && postDirect(parsed.data) } : undefined}
        withPhoto={withPhoto}
      />
    );
  }

  const tooShort = points.length < 2;
  const speedy = usesSpeed(sport);
  const avg = summary ? parts(formatPaceOrSpeed(sport, summary.avgSpeedMps, units)) : { value: '—' };
  const stopped = summary ? Math.max(0, summary.elapsedSeconds - summary.movingSeconds) : 0;
  const unitM = splitLengthM(units);
  const fullSplits = summary ? summary.splits.filter((s) => s.distanceM >= unitM * 0.9 && s.paceSecPerKm > 0) : [];
  const fastest = fullSplits.length ? fullSplits.reduce((a, b) => (b.paceSecPerKm < a.paceSecPerKm ? b : a)) : null;
  const climbed = summary && (summary.elevationGainM >= 1 || summary.elevationLossM >= 1);

  // The details: every number here adds to the three above; none is shown as a bare zero.
  const details: Stat[] = summary
    ? [
        { label: 'Elapsed time', value: formatDuration(summary.elapsedSeconds), icon: 'clock' },
        ...(stopped >= 30 ? [{ label: 'Stopped', value: formatDuration(stopped), icon: 'pause' as IconName }] : []),
        ...(speedy
          ? summary.maxSpeedMps > 0
            ? [{ label: 'Max speed', ...parts(formatSpeed(summary.maxSpeedMps, units)), icon: 'zap' as IconName }]
            : []
          : fastest
            ? [{ label: 'Fastest split', ...parts(formatPace(fastest.paceSecPerKm, units)), icon: 'zap' as IconName }]
            : []),
        ...(climbed
          ? [
              { label: 'Elevation gain', ...parts(formatElevation(summary.elevationGainM, units)), icon: 'mountains' as IconName },
              { label: 'Elevation loss', ...parts(formatElevation(summary.elevationLossM, units)), icon: 'mountains' as IconName },
            ]
          : []),
        ...(energy?.kcal ? [{ label: 'Energy (estimate)', value: `≈${energy.kcal.toLocaleString()}`, unit: 'kcal', icon: 'flame' as IconName }] : []),
        ...(summary.avgHr ? [{ label: 'Avg heart rate', value: String(Math.round(summary.avgHr)), unit: 'bpm', icon: 'heart' as IconName }] : []),
        ...(summary.maxHr ? [{ label: 'Max heart rate', value: String(Math.round(summary.maxHr)), unit: 'bpm', icon: 'heartbeat' as IconName }] : []),
      ]
    : [];

  // A problem with a field this page doesn't show still says what it is.
  const other = Object.entries(errors).find(([k]) => !['title', 'description', 'points', 'sport'].includes(k))?.[1] ?? null;
  const when = formatDateTime(new Date(points[0]?.t ?? row.started_at).toISOString(), row.time_zone);

  return (
    <RecordPage
      title="Save activity"
      keyboard
      gap={34}
      footer={
        <SaveFooter
          label="Save activity"
          disabled={tooShort}
          busy={busy}
          onSave={() => void save().finally(() => setBusy(false))}
          onResume={() => {
            void resumeRecording(row.id).then(() => router.replace('/record/live'));
          }}
          onDiscard={() =>
            Alert.alert('Discard this recording?', 'The GPS track will be deleted from this phone. This cannot be undone.', [
              { text: 'Keep', style: 'cancel' },
              {
                text: 'Discard',
                style: 'destructive',
                onPress: () =>
                  void discardRecording(row.id).then(() => {
                    useRoutePhotoDraft.getState().remove(row.id);
                    router.replace('/record');
                  }),
              },
            ])
          }
        />
      }
    >
      {/* 1. The route and its three key numbers. */}
      <GlassCard level="hero" radius={30} tone="move">
        {summary?.polyline ? (
          <View style={{ height: 250, borderTopLeftRadius: 30, borderTopRightRadius: 30, overflow: 'hidden' }}>
            <StreetMap bare polyline={summary.polyline} height={250} padding={26} accessibilityLabel={`Map of this ${sportLabel(sport).toLowerCase()}`} creditsPosition={{ right: 10, bottom: 10 }} />
            {hideMap ? (
              <View pointerEvents="none" style={{ position: 'absolute', top: 12, left: 12 }}>
                <CardChip label="Only you see this map" icon="eyeOff" />
              </View>
            ) : null}
          </View>
        ) : null}
        <View style={{ padding: 20, gap: 18 }}>
          <CardHeader icon={SPORT_ICON[sport]} tone="move" title={shownTitle || sportLabel(sport)} meta={`${sportLabel(sport)} · ${when}`} size="lg" header />
          <View accessible accessibilityLabel={`Distance ${summary ? distanceValue(summary.distanceM, units) : 'not measured'} ${distanceUnit(units)}`} style={{ gap: 0 }}>
            <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.muted }}>Distance</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, fontFamily: t.font.family.dot, fontSize: 58, lineHeight: 66, color: INK.title, fontVariant: ['tabular-nums'] }}>
                {summary ? distanceValue(summary.distanceM, units) : '—'}
              </Text>
              <Text style={{ fontSize: 18, lineHeight: 24, fontFamily: t.font.family.medium, color: INK.muted }}>{distanceUnit(units)}</Text>
            </View>
          </View>
          <MetricRow
            items={[
              { label: 'Moving time', value: summary ? formatDuration(summary.movingSeconds) : '—' },
              { label: speedy ? 'Avg speed' : 'Avg pace', ...avg },
            ]}
          />
          {summary?.polyline && zones?.length ? <Note>Starts and finishes inside your privacy zones are hidden from the map.</Note> : null}
        </View>
      </GlassCard>

      {tooShort ? <InlineMessage tone="warning" text="Not enough GPS points were recorded to save a route. Resume recording, or discard and log the activity by hand." /> : null}

      {/* 1b. The one highlighted card: a photo with the route, made now and posted with the activity. */}
      {summary && (attached || (routeDrawable && !hideMap)) ? (
        <RoutePhotoCard polyline={summary.polyline || null} distance={{ value: distanceValue(summary.distanceM, units), unit: distanceUnit(units) }} photo={attached} stale={stale} visibility={visibility} onCreate={openPhoto} onRemove={() => useRoutePhotoDraft.getState().remove(row.id)} />
      ) : null}

      {/* 2. Details. */}
      {details.length ? (
        <Section title="Details">
          <GlassCard radius={26} style={{ padding: 20, gap: 16 }}>
            <StatGrid items={details} columns={2} size={24} rowGap={20} />
            {energy && energy.kcal == null && summary && summary.movingSeconds > 60 ? <Note>Add your weight in your profile to see the energy this used.</Note> : null}
          </GlassCard>
        </Section>
      ) : null}

      {/* 3. Splits. */}
      {summary && summary.splits.length >= 2 ? (
        <Section title="Splits">
          <SplitsChart splits={summary.splits} units={units} sport={sport} />
        </Section>
      ) : null}

      {/* 4. Elevation, from the phone's altitude. */}
      {elevation ? (
        <Section title="Elevation">
          <View style={{ gap: 10 }}>
            <ElevationProfile coords={elevation.coords} elevation={elevation.elevation} units={units} height={110} compact />
            <Note>
              {`From ${formatElevation(Math.min(...elevation.elevation), units)} at the lowest to ${formatElevation(Math.max(...elevation.elevation), units)} at the highest, measured by your phone. Drag across to read a point.`}
            </Note>
          </View>
        </Section>
      ) : null}

      {/* 5. How it compares. */}
      {summary ? (
        <Section title="How it compares">
          <CompareList
            review={review}
            sport={sport}
            units={units}
            loading={activities.isLoading || insights.isLoading}
            failed={activities.isError}
            retry={<QuietAction label="Try again" onPress={() => void activities.refetch()} />}
          />
        </Section>
      ) : null}

      {/* 6. Name, sport, effort and who sees it. */}
      <Section title="Name and notes">
        <TextField label="Title" value={shownTitle} onChangeText={setTitle} maxLength={120} error={errors.title} />
        <TextField label="Description (optional)" value={description} onChangeText={setDescription} maxLength={2000} multiline error={errors.description} placeholder="How did it go?" />
      </Section>

      <Section title="Sport">
        <View>
          <Hairline />
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Sport: ${sportLabel(sport)}. Change`}
            haptic="selection"
            scaleTo={0.985}
            onPress={() => setPicker(true)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 10 }}
          >
            <CardWell icon={SPORT_ICON[sport]} tone="move" size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>{sportLabel(sport)}</Text>
              <Text style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.meta }}>Pace, splits and records follow the sport</Text>
            </View>
            <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: ACCENT.ink }}>Change</Text>
          </PressableScale>
          <Hairline />
        </View>
        <SportPicker visible={picker} value={sport} onChange={setSport} onClose={() => setPicker(false)} only={(s) => GPS_SPORTS.includes(s)} title="What was it?" />
      </Section>

      <Section title="How it felt">
        <EffortPicker value={effort} onChange={setEffort} />
      </Section>

      <Section title="Who can see it">
        <VisibilityPicker value={visibility} onChange={setVisibility} />
        <ToggleRow label="Hide map" description="Others see your stats but not your route." value={hideMap} onChange={changeHideMap} />
        {tooShort ? null : <ToggleRow label="Save as a route" description="Follow it again from Record. Only you see your saved routes." value={asRoute} onChange={setAsRoute} />}
      </Section>
      {errors.points ? <InlineMessage text={`GPS track: ${errors.points}`} /> : null}
      {errors.sport ? <InlineMessage text={`Sport: ${errors.sport}`} /> : null}
      {other ? <InlineMessage text={`Couldn't save yet: ${other}`} /> : null}
    </RecordPage>
  );
}
