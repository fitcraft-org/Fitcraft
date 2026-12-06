import type { ReviewFlag } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { Alert, Platform, StyleSheet, TextInput, View, type TextStyle } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { PlayMark, TILE } from '@/components/reels/Parts';
import { FrostSheet } from '@/components/share/Sheets';
import { EmptyState, InlineMessage, PressableScale, Skeleton, Text } from '@/components/ui';
import { useTheme } from '@/theme';

import { FLAG_SOURCE } from './format';

export const HAIRLINE = 'rgba(255,255,255,0.06)';
const NOTE_MAX = 500;
const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

// ---------------------------------------------------------------- page parts

/** The title of a review screen and one plain line under it. */
export function ReviewHeader({ title, line }: { title: string; line?: string | null }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6, paddingHorizontal: 2 }}>
      <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: INK.title }}>
        {title}
      </Text>
      {line ? <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.muted }}>{line}</Text> : null}
    </View>
  );
}

/** Rows straight on the page with hairlines between them. */
export function Rows({ children }: { children: ReactNode[] }) {
  const rows = children.filter(Boolean);
  return (
    <View>
      {rows.map((row, i) => (
        <View key={i} style={i ? { borderTopWidth: 1, borderTopColor: HAIRLINE } : null}>
          {row}
        </View>
      ))}
    </View>
  );
}

/** A small poster: a reel's first frame, a story's cover or a reported photo. */
export function Poster({ uri, width, height, play, icon = 'image' }: { uri: string | null | undefined; width: number; height: number; play?: boolean; icon?: IconName }) {
  return (
    <View style={{ width, height, borderRadius: 14, overflow: 'hidden', backgroundColor: TILE, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: HAIRLINE }}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={uri} accessibilityIgnoresInvertColors /> : <Icon name={icon} size={20} color={INK.muted} />}
      {play && uri ? <PlayMark size={Math.min(30, Math.round(width * 0.5))} /> : null}
    </View>
  );
}

/** A round icon well; the danger colour only for decisions that take something down. */
export function RowWell({ icon, danger, tone }: { icon: IconName; danger?: boolean; tone?: keyof typeof TONE }) {
  const t = useTheme();
  return (
    <View style={[styles.well, tone ? { backgroundColor: TONE[tone].soft } : null]}>
      <Icon name={icon} size={20} color={danger ? t.colors.danger : tone ? TONE[tone].ink : INK.muted} />
    </View>
  );
}

/** One thing waiting in the queue: a poster or icon, what it is, who and when, and what was flagged. */
export function QueueRow({ leading, title, meta, flags, label, onPress }: { leading: ReactNode; title: string; meta: string; flags?: string | null; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Opens it for review" onPress={onPress} scaleTo={0.985} haptic="light" style={styles.queueRow}>
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={2} style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: INK.title }}>
          {title}
        </Text>
        <Text numberOfLines={2} style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>
          {meta}
        </Text>
        {flags ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="alert" size={14} color={t.colors.warning} />
            <Text numberOfLines={2} style={{ flex: 1, fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.body }}>
              {flags}
            </Text>
          </View>
        ) : null}
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/** Rows of grey shapes while a list loads. */
export function QueueSkeleton({ rows = 2, thumb = { width: 56, height: 70 } }: { rows?: number; thumb?: { width: number; height: number } }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: 18, paddingVertical: 8 }}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Skeleton width={thumb.width} height={thumb.height} radius={14} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="80%" height={15} />
            <Skeleton width="45%" height={13} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** A short line in a section: "Nothing waiting", or a failed load with a way to try again. */
export function QuietLine({ text, action, onAction }: { text: string; action?: string; onAction?: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 2 }}>
      <Text style={{ flex: 1, fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 21, color: INK.muted }}>{text}</Text>
      {action && onAction ? (
        <PressableScale accessibilityRole="button" accessibilityLabel={action} onPress={onAction} haptic="selection" hitSlop={10} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 15, lineHeight: 20, color: TONE.action.ink }}>{action}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- flags

/** Why something is in the queue: each flag with where it came from. Never colour alone: every flag says it in words. */
export function FlagList({ flags, emptyText = 'Everything shared with everyone is read before it reaches Explore.' }: { flags: ReviewFlag[]; emptyText?: string }) {
  const t = useTheme();
  const ink = (f: ReviewFlag) => (f.source === 'ai' ? TONE.calm.ink : f.source === 'new_member' ? INK.muted : t.colors.warning);
  return (
    <View style={{ gap: 6 }}>
      <SectionLabel title="Why it's here" right={flags.length ? `${flags.length} ${flags.length === 1 ? 'flag' : 'flags'}` : undefined} style={{ marginHorizontal: 2 }} />
      {flags.length ? (
        <Rows>
          {flags.map((f, i) => (
            <View key={`${f.source}-${i}`} accessible accessibilityLabel={`${f.label}. ${FLAG_SOURCE[f.source].text}`} style={styles.flagRow}>
              <View style={{ paddingTop: 2 }}>
                <Icon name={FLAG_SOURCE[f.source].icon} size={18} color={ink(f)} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: INK.title }}>{f.label}</Text>
                <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>{FLAG_SOURCE[f.source].text}</Text>
              </View>
            </View>
          ))}
        </Rows>
      ) : (
        <View accessible style={styles.flagRow}>
          <View style={{ paddingTop: 2 }}>
            <Icon name="check" size={18} color={INK.muted} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: INK.title }}>Nothing was flagged</Text>
            <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>{emptyText}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------- decisions

export interface Decision<K extends string = string> {
  key: K;
  /** The row title and the sheet's button: "Approve and publish". */
  label: string;
  /** What happens, in plain words: "It appears in Explore and Asha is told." */
  body: string;
  icon: IconName;
  /** The one big button; the rest are rows under it. */
  primary?: boolean;
  /** It takes something down: red icon and a confirm. */
  danger?: boolean;
  note: 'required' | 'optional' | 'none';
  noteLabel?: string;
  notePlaceholder?: string;
  /** Asked before a decision that takes something down. */
  confirm?: { title: string; body: string; button: string };
}

/** "Your decision": the main decision as the screen's one primary button, the others as rows that say what each does. */
export function DecisionPanel<K extends string>({ decisions, onPick, busy, error }: { decisions: Decision<K>[]; onPick: (d: Decision<K>) => void; busy?: K | null; error?: string | null }) {
  const t = useTheme();
  const primary = decisions.find((d) => d.primary);
  const rest = decisions.filter((d) => d !== primary);
  return (
    <View style={{ gap: 14 }}>
      <SectionLabel title="Your decision" style={{ marginHorizontal: 2 }} />
      {primary ? (
        <View style={{ gap: 8 }}>
          <NeuButton label={busy === primary.key ? 'Saving…' : primary.label} icon={primary.icon} wellIcon height={56} accessibilityHint={primary.body} disabled={!!busy} onPress={() => onPick(primary)} />
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta, marginHorizontal: 2 }}>{primary.body}</Text>
        </View>
      ) : null}
      {rest.length ? (
        <Rows>
          {rest.map((d) => (
            <PressableScale
              key={d.key}
              accessibilityRole="button"
              accessibilityLabel={`${d.label}. ${d.body}`}
              accessibilityState={{ disabled: !!busy, busy: busy === d.key }}
              disabled={!!busy}
              onPress={() => onPick(d)}
              scaleTo={0.985}
              haptic="light"
              style={[styles.decisionRow, busy && busy !== d.key ? { opacity: 0.5 } : null]}
            >
              <RowWell icon={d.icon} danger={d.danger} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ fontFamily: t.font.family.semibold, fontSize: 16, lineHeight: 21, color: d.danger ? t.colors.danger : INK.title }}>{busy === d.key ? 'Saving…' : d.label}</Text>
                <Text numberOfLines={3} style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>
                  {d.body}
                </Text>
              </View>
              <Icon name="chevronRight" size={16} color={INK.faint} />
            </PressableScale>
          ))}
        </Rows>
      ) : null}
      {error ? <InlineMessage text={error} /> : null}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 2 }}>
        <View style={{ paddingTop: 2 }}>
          <Icon name="shield" size={14} color={INK.muted} />
        </View>
        <Text style={{ flex: 1, fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>Every decision is recorded with your name.</Text>
      </View>
    </View>
  );
}

/**
 * A decision with its note: what will happen, the note (needed when the
 * member has to change something), and one button. Decisions that take
 * something down ask once more before they're sent.
 */
export function DecisionSheet<K extends string>({ decision, onClose, onSubmit, pending, error }: { decision: Decision<K> | null; onClose: () => void; onSubmit: (note: string | undefined) => void; pending: boolean; error: string | null }) {
  const t = useTheme();
  const [note, setNote] = useState('');
  // Keep showing the last decision while the sheet slides away; start a fresh note for a different one.
  const [last, setLast] = useState<Decision<K> | null>(decision);
  if (decision && decision.key !== last?.key) {
    setLast(decision);
    setNote('');
  }
  const d = decision ?? last;
  if (!d) return null;
  const text = note.trim();
  const missing = d.note === 'required' && !text;
  const submit = () => {
    if (missing || pending) return;
    const go = () => onSubmit(text || undefined);
    if (d.confirm) {
      Alert.alert(d.confirm.title, d.confirm.body, [
        { text: 'Cancel', style: 'cancel' },
        { text: d.confirm.button, style: 'destructive', onPress: go },
      ]);
    } else go();
  };

  return (
    <FrostSheet
      visible={!!decision}
      onClose={onClose}
      title={d.label}
      footer={<NeuButton label={pending ? 'Saving…' : d.label} icon={d.icon} wellIcon height={52} disabled={missing || pending} accessibilityHint={missing ? 'Write the note first' : d.body} onPress={submit} />}
    >
      <View style={{ gap: 14, paddingHorizontal: 6 }}>
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>{d.body}</Text>
        {d.note !== 'none' ? (
          <View style={{ gap: 8 }}>
            <Text nativeID={`note-${d.key}`} style={{ fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: INK.title }}>
              {d.noteLabel ?? (d.note === 'required' ? 'Note' : 'Note (optional)')}
            </Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={d.notePlaceholder}
              placeholderTextColor={INK.faint}
              multiline
              maxLength={NOTE_MAX}
              autoFocus={d.note === 'required'}
              accessibilityLabel={d.noteLabel ?? 'Note'}
              accessibilityLabelledBy={`note-${d.key}`}
              style={[styles.note, { fontFamily: t.font.family.regular }, noWebOutline]}
            />
            {note.length > NOTE_MAX - 100 ? <Text style={{ alignSelf: 'flex-end', fontSize: 13, lineHeight: 17, color: INK.meta }}>{NOTE_MAX - note.length} left</Text> : null}
          </View>
        ) : null}
        {error ? <InlineMessage text={error} /> : null}
      </View>
    </FrostSheet>
  );
}

/** After a decision: what happened, in words, and where to go next. */
export function DoneState({ title, body, actions }: { title: string; body: string; actions: { label: string; icon?: IconName; onPress: () => void; primary?: boolean; busy?: boolean }[] }) {
  const t = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', gap: 14, paddingTop: 40, paddingHorizontal: 8 }}>
      <View style={[styles.doneWell, { backgroundColor: TONE.reward.soft }]}>
        <Icon name="check" size={30} color={TONE.reward.ink} />
      </View>
      <Text accessibilityRole="header" style={{ textAlign: 'center', fontFamily: t.font.family.semibold, fontSize: 24, lineHeight: 30, letterSpacing: -0.3, color: INK.title }}>
        {title}
      </Text>
      <Text style={{ textAlign: 'center', fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.muted, maxWidth: 340 }}>{body}</Text>
      <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 14 }}>
        {actions.map((a) => (
          <NeuButton key={a.label} label={a.busy ? 'Saving…' : a.label} icon={a.icon} wellIcon={a.primary} height={a.primary ? 56 : 50} disabled={a.busy} onPress={a.onPress} />
        ))}
      </View>
    </View>
  );
}

/** For anyone who isn't on the review team (a deep link, or a role that changed). */
export function NotStaff({ onBack }: { onBack: () => void }) {
  return <EmptyState icon="shield" title="For the review team" body="Only FitCraft admins and moderators can open the review queue." action={{ label: 'Go back', onPress: onBack }} />;
}

/** The item left the queue before this screen loaded it. */
export function AlreadyReviewed({ onBack }: { onBack: () => void }) {
  return <EmptyState icon="check" title="Already reviewed" body="This isn't waiting any more. Someone on the team may have decided already." action={{ label: 'Back to the queue', onPress: onBack }} />;
}

/** A success tick when a decision lands. */
export function successHaptic() {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

const styles = StyleSheet.create({
  well: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  queueRow: { minHeight: 84, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  flagRow: { flexDirection: 'row', gap: 12, paddingVertical: 12, minHeight: 56 },
  decisionRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  doneWell: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  note: {
    minHeight: 110,
    maxHeight: 220,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    textAlignVertical: 'top',
    fontSize: 16,
    lineHeight: 23,
    color: INK.title,
  },
});
