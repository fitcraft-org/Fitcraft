import type { Activity, Visibility } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInRight } from 'react-native-reanimated';

import { StatGrid, type Stat } from '@/components/activity/Parts';
import { CARD_HAIRLINE, CardWell } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton, TONE, WELL, type Tone } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { activitySourceLabel, FLAG_LABEL, TRUST_LABEL } from '@/components/Provenance';
import { EarningCard } from '@/components/vault/EarningCard';
import { ReportSheet } from '@/components/ReportSheet';
import { SendSheet } from '@/components/share/Sheets';
import { ActivityMapExtras } from '@/components/map/ActivityMapExtras';
import { StreetMap } from '@/components/map/StreetMap';
import { ActivityChart } from '@/components/viz/ActivityChart';
import { VisibilityPicker, visibilityLabel } from '@/components/VisibilityPicker';
import { ActionMenu, Avatar, Button, Enter, ErrorState, InlineMessage, PressableScale, Sheet, Skeleton, SkeletonOut, Text, TextField, ToggleRow } from '@/components/ui';
import { useActivity, useActivityStreams, useDeleteActivity, useUpdateActivity } from '@/features/activities/queries';
import { useUnits } from '@/features/me/queries';
import { useDetailLevel } from '@/features/profile/detail';
import { errorMessage } from '@/lib/api';
import { distanceUnit, distanceValue, formatDateTime, formatDuration, formatElevation, formatKcal, formatPace, formatPaceOrSpeed, formatSpeed, humanize, sportLabel, usesSpeed } from '@/lib/format';
import { SPORT_ICON } from '@/lib/sports';
import { useTheme } from '@/theme';
import { font } from '@fitcraft/ui-tokens';

const KCAL_METHOD: Record<string, string> = {
  heart_rate: 'from your heart rate',
  met_speed: 'from your speed',
  met: 'from the kind of activity',
};

const INK = { hi: '#F4F8FC', body: '#C8D3E0', muted: '#A9B6C6', subtle: '#7D8A9C' };

function bestEffortLabel(m: number): string {
  if (Math.abs(m - 1609.344) < 1) return '1 mile';
  if (Math.abs(m - 21097.5) < 1) return 'Half marathon';
  if (Math.abs(m - 42195) < 1) return 'Marathon';
  return m >= 1000 ? `${m / 1000} km` : `${m} m`;
}

/** "5:39 /km" → ["5:39", "/km"], so the unit can sit smaller beside the number. */
function splitUnit(s: string): [string, string] {
  const i = s.indexOf(' ');
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)];
}

function EditSheet({ activity, visible, onClose }: { activity: Activity; visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const update = useUpdateActivity(activity.id);
  const [title, setTitle] = useState(activity.title);
  const [description, setDescription] = useState(activity.description ?? '');
  const [visibility, setVisibility] = useState<Visibility>(activity.visibility);
  const [hideMap, setHideMap] = useState(activity.hideMap);
  return (
    <Sheet visible={visible} onClose={onClose} title="Edit activity">
      <View style={{ gap: t.space[3] }}>
        <TextField label="Title" value={title} onChangeText={setTitle} maxLength={120} />
        <TextField label="Description" value={description} onChangeText={setDescription} maxLength={2000} multiline />
        <VisibilityPicker value={visibility} onChange={setVisibility} />
        {activity.source === 'recorded' ? <ToggleRow label="Hide map" value={hideMap} onChange={setHideMap} /> : null}
        {update.isError ? <InlineMessage text={errorMessage(update.error)} /> : null}
        <Button
          label="Save"
          loading={update.isPending}
          onPress={() =>
            update.mutate(
              { title: title.trim() || undefined, description: description.trim(), visibility, hideMap: activity.source === 'recorded' ? hideMap : undefined },
              { onSuccess: onClose },
            )
          }
        />
      </View>
    </Sheet>
  );
}

/** A small neutral chip for where the activity came from and who can see it. */
function Chip({ label, icon, dashed, iconColor }: { label: string; icon?: IconName; dashed?: boolean; /** Colours the mark only; the words stay neutral. */ iconColor?: string }) {
  const t = useTheme();
  return (
    <View
      style={[
        styles.chip,
        dashed
          ? { borderStyle: 'dashed', borderColor: 'rgba(195,208,224,0.45)', backgroundColor: 'rgba(195,208,224,0.06)' }
          : { borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.045)' },
      ]}
    >
      {icon ? <Icon name={icon} size={14} color={iconColor ?? (dashed ? INK.body : INK.hi)} /> : null}
      <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: t.font.family.medium, fontSize: 13, lineHeight: 17, color: INK.body }}>
        {label}
      </Text>
    </View>
  );
}

/** One headline number, read in one order everywhere: the number, its unit, then a label that says what it is (with a small mark in the metric's tone). */
function Hero({ label, value, unit, size, icon, tone }: { label: string; value: string; unit?: string; size: number; icon: IconName; tone: Tone }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 0, gap: size > 40 ? 2 : 4 }} accessible accessibilityLabel={`${label} ${value} ${unit ?? ''}`}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, fontFamily: t.font.family.dot, fontSize: size, lineHeight: size * 1.12, letterSpacing: size > 40 ? -2 : -0.8, color: INK.hi, fontVariant: ['tabular-nums'] }}>
          {value}
        </Text>
        {unit ? <Text style={{ fontFamily: t.font.family.label, fontSize: size > 40 ? 16 : 14, lineHeight: 19, color: INK.muted }}>{unit}</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name={icon} size={15} color={TONE[tone].ink} />
        <Text numberOfLines={1} style={styles.label}>
          {label}
        </Text>
      </View>
    </View>
  );
}

/** A quiet way to share: an icon, what it does, and a chevron. The main share is the button above these rows. */
function ShareRow({ icon, label, hint, first, onPress }: { icon: IconName; label: string; hint?: string; first?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} onPress={onPress} haptic="light" scaleTo={0.985} style={[styles.shareRow, first ? null : styles.hairline]}>
      <CardWell icon={icon} size={42} />
      <Text numberOfLines={1} style={{ flex: 1, fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>
        {label}
      </Text>
      <Icon name="chevronRight" size={16} color={INK.subtle} />
    </PressableScale>
  );
}

export default function ActivityDetail() {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const simple = useDetailLevel() === 'simple';
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useActivity(id);
  const streams = useActivityStreams(id, q.data?.source === 'recorded');
  const [at, setAt] = useState<number | null>(null);
  const del = useDeleteActivity();
  const [menu, setMenu] = useState(false);
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);

  if (q.isLoading || q.isError || !q.data) {
    return (
      <FrostPage scene="activity" title="Activity" fallback="/you">
        {q.isLoading ? (
          <SkeletonOut style={{ gap: 20 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this activity">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Skeleton width={44} height={44} radius={22} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="45%" height={18} />
                <Skeleton width="30%" height={14} />
              </View>
            </View>
            <Skeleton width="75%" height={32} />
            <Skeleton height={190} radius={32} />
            <Skeleton height={280} radius={28} />
          </SkeletonOut>
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load this activity" />
        )}
      </FrostPage>
    );
  }

  const a = q.data;
  const gps = a.source === 'recorded';
  const speedSport = usesSpeed(a.sport);
  const time = formatDuration(a.movingSeconds || a.elapsedSeconds);
  const [paceNum, paceUnit] = splitUnit(a.avgSpeedMps ? formatPaceOrSpeed(a.sport, a.avgSpeedMps, units) : '—');
  const passed = a.isMine && a.proof.flags.length === 0 && a.proof.rewardEligible;

  type Tile = { label: string; value: string; icon: IconName; simple?: boolean };
  const tiles = ([
    a.movingSeconds && a.elapsedSeconds - a.movingSeconds > 30 ? { label: 'Start to finish', value: formatDuration(a.elapsedSeconds), icon: 'timer' } : null,
    a.maxSpeedMps && speedSport ? { label: 'Top speed', value: formatSpeed(a.maxSpeedMps, units), icon: 'zap' } : null,
    a.elevationGainM != null ? { label: 'Climbed', value: formatElevation(a.elevationGainM, units), icon: 'mountains', simple: true } : null,
    a.avgHr ? { label: 'Avg heart rate', value: `${a.avgHr} bpm`, icon: 'heartbeat', simple: true } : null,
    a.maxHr ? { label: 'Max heart rate', value: `${a.maxHr} bpm`, icon: 'heart' } : null,
    a.perceivedEffort ? { label: 'Effort', value: `${a.perceivedEffort} of 10`, icon: 'flame', simple: true } : null,
  ] as (Tile | null)[]).filter((x): x is Tile => x !== null && (!simple || !!x.simple));
  const details: Stat[] = [
    // Estimates carry "≈": an estimate is never shown as a measurement.
    ...(a.kcalEstimate != null ? [{ value: `${a.kcalMethod === 'device' ? '' : '≈'}${Math.round(a.kcalEstimate).toLocaleString()}`, unit: 'kcal', label: 'Energy', icon: 'zap' as const, tone: 'move' as const }] : []),
    ...tiles.map((s) => {
      const [value, unit] = splitUnit(s.value);
      return { value, unit, label: s.label, icon: s.icon, tone: 'move' as const };
    }),
  ];
  // The trust chip says "checks passed" once; when the source chip already says GPS it is not repeated.
  const passedLabel = gps && a.proof.trust === 'gps' ? 'Checks passed' : `${TRUST_LABEL[a.proof.trust]} · checks passed`;

  const paces = a.splits.map((x) => (x.movingSeconds > 0 ? x.distanceM / x.movingSeconds : 0));
  const fastest = Math.max(...paces, 0.0001);
  const bestIndex = paces.indexOf(fastest);

  return (
    <FrostPage
      scene="activity"
      title={sportLabel(a.sport)}
      titleIcon={SPORT_ICON[a.sport]}
      fallback="/you"
      onRefresh={() => q.refetch()}
      right={<LiquidButton size={44} icon="more" accessibilityLabel="Activity options" onPress={() => setMenu(true)} />}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${a.owner.displayName}, view profile`}
        onPress={() => router.push(`/users/${a.owner.handle}`)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 2, minHeight: 48 }}
      >
        <Avatar name={a.owner.displayName} url={a.owner.avatarUrl} ring={a.isMine} size={44} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontFamily: t.font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.hi }}>{a.owner.displayName}</Text>
          <Text style={{ fontFamily: t.font.family.meta, fontSize: 13.5, lineHeight: 18, color: INK.muted }}>{formatDateTime(a.startedAt, a.timeZone)}</Text>
        </View>
      </Pressable>

      <View style={{ gap: 12, paddingHorizontal: 2 }}>
        <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.8, color: INK.hi }}>
          {a.title}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Chip label={activitySourceLabel(a.source)} icon={gps ? 'navigation' : a.source === 'manual' ? 'edit' : 'watch'} />
          {a.verification === 'accepted' ? <Chip label="Verified" icon="shield" /> : null}
          {a.isMine ? <Chip label={visibilityLabel(a.visibility)} icon={a.visibility === 'only_me' ? 'lock' : a.visibility === 'everyone' ? 'globe' : 'users'} /> : null}
          {a.proof.device ? <Chip label={a.proof.device.name} icon="watch" /> : null}
          {passed ? <Chip label={passedLabel} icon="check" iconColor={TONE.reward.ink} /> : null}
        </View>
        {a.isMine && a.proof.flags.length
          ? a.proof.flags.map((f) => <Chip key={f} label={FLAG_LABEL[f] ?? f} icon="alert" iconColor={t.colors.warning} />)
          : null}
        {a.description ? <Text style={{ fontFamily: t.font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>{a.description}</Text> : null}
      </View>

      <Enter>
        <GlassCard radius={32} tone="move" level="hero" style={styles.heroCard}>
          {/* One big number (distance, or time when there is none), the rest beneath it. */}
          {a.distanceM > 0 ? (
            <Hero label="Distance" value={distanceValue(a.distanceM, units)} unit={distanceUnit(units)} size={58} icon="navigation" tone="action" />
          ) : (
            <Hero label="Moving time" value={time} size={58} icon="clock" tone="move" />
          )}
          {a.distanceM > 0 || a.avgSpeedMps ? (
            <View style={styles.heroRow}>
              {a.distanceM > 0 ? <Hero label="Moving time" value={time} size={30} icon="clock" tone="move" /> : null}
              {a.distanceM > 0 && a.avgSpeedMps ? <View style={styles.heroRule} /> : null}
              {a.avgSpeedMps ? <Hero label={speedSport ? 'Avg speed' : 'Avg pace'} value={paceNum} unit={paceUnit} size={30} icon={speedSport ? 'zap' : 'timer'} tone="move" /> : null}
            </View>
          ) : null}
        </GlassCard>
      </Enter>

      {a.isMine ? <EarningCard activityId={a.id} /> : null}

      {gps ? (
        <Enter index={1}>
          <View style={styles.mapFrame}>
            <StreetMap polyline={a.polyline} height={280} at={at} accessibilityLabel={`Route map of ${a.title}`} emptyText={a.isMine ? 'Map hidden' : 'Map hidden by the athlete'} />
          </View>
        </Enter>
      ) : null}

      {!simple && streams.data && streams.data.t.length > 2 ? (
        <Enter index={1}>
          <GlassCard radius={28} blur={false} style={{ padding: 18 }}>
            <ActivityChart streams={streams.data} units={units} speedSport={speedSport} onScrub={setAt} />
          </GlassCard>
        </Enter>
      ) : null}

      {/* Maps: elevation from terrain when the recording had none, 3D replay, save as a route. */}
      {gps && a.polyline ? (
        <ActivityMapExtras activity={a} units={units} terrainProfile={!simple && !streams.isLoading && (streams.data?.alt.filter((v) => v != null).length ?? 0) <= 10} onScrub={setAt} />
      ) : null}

      {details.length ? (
        <>
          <SectionLabel title="The details" style={{ marginTop: 14, paddingHorizontal: 2 }} />
          <GlassCard radius={28} blur={false} style={{ paddingVertical: 20, paddingHorizontal: 22, gap: 18 }}>
            <StatGrid items={details} columns={2} size={22} />
            {a.kcalEstimate != null ? (
              <View style={{ gap: 10, paddingTop: 16, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
                <View style={{ flexDirection: 'row' }}>
                  {a.kcalMethod === 'device' ? (
                    <Chip label="Energy was measured" icon="watch" />
                  ) : (
                    <Chip dashed label="Energy is an estimate" icon="info" />
                  )}
                </View>
                <Text style={styles.note}>
                  {a.kcalMethod === 'device'
                    ? `Active energy as ${a.proof.device?.name ?? 'your device'} reported it.`
                    : `Worked out ${a.kcalMethod ? (KCAL_METHOD[a.kcalMethod] ?? humanize(a.kcalMethod)) : 'from a standard formula'}, not measured. ${formatKcal(a.kcalEstimate)} is a guide, not a target.`}
                </Text>
              </View>
            ) : null}
          </GlassCard>
        </>
      ) : null}

      {a.splits.length ? (
        <View style={{ marginTop: 14, paddingHorizontal: 2, gap: 4 }}>
          <SectionLabel title="Splits" style={{ marginBottom: 6 }} />
          <View style={[styles.splitRow, { minHeight: 26 }]}>
            <Text style={[styles.splitHead, { width: 24 }]}>{units === 'imperial' ? 'mi' : 'km'}</Text>
            <Text style={[styles.splitHead, { flex: 1, paddingLeft: 10 }]}>{speedSport ? 'Speed' : 'Pace'}</Text>
            <Text style={[styles.splitHead, { width: 52, textAlign: 'right' }]}>Climb</Text>
            <Text style={[styles.splitHead, { width: 40, textAlign: 'right' }]}>Heart</Text>
          </View>
          {a.splits.map((sp, i) => {
            const ratio = Math.max(0.16, paces[i]! / fastest);
            const label = speedSport ? formatSpeed(sp.distanceM / Math.max(1, sp.movingSeconds), units) : formatPace(sp.paceSecPerKm, units);
            const best = i === bestIndex && a.splits.length > 1;
            return (
              <View
                key={sp.index}
                accessible
                accessibilityLabel={`Split ${sp.index}: ${label}, elevation ${formatElevation(sp.elevationDeltaM, units)}${sp.avgHr ? `, ${sp.avgHr} bpm` : ''}${best ? ', fastest split' : ''}`}
                style={styles.splitRow}
              >
                <Text style={{ width: 24, fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted, fontVariant: ['tabular-nums'] }}>{sp.index}</Text>
                <View style={styles.track}>
                  <Animated.View entering={FadeInRight.delay(i * 50).springify().damping(18)} style={{ width: `${ratio * 100}%`, height: '100%' }}>
                    {best ? (
                      <View style={[styles.fill, { backgroundColor: TONE.move.ink }]}>
                        <Text numberOfLines={1} style={[styles.splitText, { color: '#06121F', fontFamily: t.font.family.semibold }]}>
                          {label}
                        </Text>
                      </View>
                    ) : (
                      <View style={[styles.fill, { backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' }]}>
                        <Text numberOfLines={1} style={[styles.splitText, { color: INK.hi, fontFamily: t.font.family.medium }]}>
                          {label}
                        </Text>
                      </View>
                    )}
                  </Animated.View>
                </View>
                <Text style={{ width: 52, textAlign: 'right', fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted, fontVariant: ['tabular-nums'] }}>
                  {sp.elevationDeltaM > 0 ? '+' : ''}
                  {formatElevation(sp.elevationDeltaM, units)}
                </Text>
                <Text style={{ width: 40, textAlign: 'right', fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: sp.avgHr ? INK.muted : INK.subtle, fontVariant: ['tabular-nums'] }}>{sp.avgHr ?? '—'}</Text>
              </View>
            );
          })}
          {a.splits.length > 1 ? <Text style={[styles.note, { marginTop: 8 }]}>The bright bar is your fastest split. Heart is your average, in beats a minute.</Text> : null}
        </View>
      ) : null}

      {a.bestEfforts.length ? (
        <View style={{ marginTop: 14, paddingHorizontal: 2, gap: 2 }}>
          <SectionLabel title="Best efforts" style={{ marginBottom: 4 }} />
          {a.bestEfforts.map((b, i) => (
            <View key={b.distanceM} style={[styles.effortRow, i > 0 ? styles.hairline : null]}>
              <View style={[styles.well, { backgroundColor: TONE.reward.soft }]}>
                <Icon name="award" size={18} color={TONE.reward.ink} />
              </View>
              <Text style={{ flex: 1, fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: INK.hi }}>{bestEffortLabel(b.distanceM)}</Text>
              <Text style={{ fontFamily: t.font.family.metric, fontSize: 21, lineHeight: 26, letterSpacing: -0.3, color: INK.hi, fontVariant: ['tabular-nums'] }}>{formatDuration(b.seconds)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {a.isMine ? (
        <View style={{ marginTop: 14, gap: 14 }}>
          <SectionLabel title="Share this session" style={{ paddingHorizontal: 2 }} />
          <NeuButton
            label="Post to feed"
            icon="feed"
            wellIcon
            height={54}
            onPress={() => router.push({ pathname: '/post/compose', params: { linkedType: 'activity', linkedId: a.id, linkedTitle: a.title, type: 'activity' } })}
          />
          <View style={{ paddingHorizontal: 2 }}>
            <ShareRow
              first
              icon="image"
              label="Photo with route"
              hint={a.hideMap || !a.polyline ? 'A photo with this session’s numbers on it' : 'A photo with your route and numbers on it, to share or save'}
              onPress={() => router.push({ pathname: '/activity/route-photo', params: { id: a.id } })}
            />
            <ShareRow icon="camera" label="Add to story" onPress={() => router.push({ pathname: '/stories/new', params: { activityId: a.id } })} />
            <ShareRow icon="reel" label="Make a reel" hint="Record or choose a short video; this session's stats go with it" onPress={() => router.push({ pathname: '/reels/new', params: { activityId: a.id } })} />
            <ShareRow icon="chat" label="Send in a chat" onPress={() => setSending(true)} />
          </View>
        </View>
      ) : a.visibility !== 'only_me' ? (
        <NeuButton label="Send in a chat" icon="chat" style={{ marginTop: 14 }} onPress={() => setSending(true)} />
      ) : null}

      <SendSheet visible={sending} onClose={() => setSending(false)} share={{ type: 'activity', id: a.id }} what="this session" />
      <ActionMenu
        visible={menu}
        onClose={() => setMenu(false)}
        actions={
          a.isMine
            ? [
                { label: 'Edit activity', icon: 'edit', onPress: () => setEditing(true) },
                {
                  label: 'Delete activity',
                  icon: 'trash',
                  destructive: true,
                  onPress: () =>
                    Alert.alert('Delete this activity?', 'It will be removed from your profile, stats and any challenge progress. This cannot be undone.', [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Delete',
                        style: 'destructive',
                        onPress: () =>
                          del.mutate(a.id, {
                            onSuccess: () => router.back(),
                            onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)),
                          }),
                      },
                    ]),
                },
              ]
            : [{ label: 'Report activity', icon: 'flag', destructive: true, onPress: () => setReporting(true) }]
        }
      />
      {editing ? <EditSheet activity={a} visible onClose={() => setEditing(false)} /> : null}
      <ReportSheet visible={reporting} onClose={() => setReporting(false)} targetType="activity" targetId={a.id} />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, maxWidth: '100%' },
  label: { fontFamily: font.family.medium, fontSize: 14, lineHeight: 18, color: INK.muted },
  note: { fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted },
  heroCard: { paddingTop: 22, paddingBottom: 20, paddingHorizontal: 22, gap: 16 },
  heroRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE },
  heroRule: { width: 1, alignSelf: 'stretch', marginVertical: 4, backgroundColor: 'rgba(255,255,255,0.08)' },
  mapFrame: { borderRadius: 28, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  splitHead: { fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.subtle },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60 },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 38 },
  track: { flex: 1, height: 28, borderRadius: 14, backgroundColor: 'rgba(5,9,15,0.5)', boxShadow: WELL, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 14, justifyContent: 'center', paddingHorizontal: 10 },
  splitText: { fontSize: 13, lineHeight: 16 },
  effortRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
  hairline: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  well: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
