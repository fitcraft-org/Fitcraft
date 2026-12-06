import type { ChatMessage, ConversationSummary, Reaction, ShareRef } from '@fitcraft/shared';
import { REACTIONS } from '@fitcraft/shared';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { useMemo, useState, type ReactNode } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiquidGlass } from '@/components/frost/Liquid';
import { VitalFill } from '@/components/frost/Materials';
import { ACCENT, GlassCard, NeuButton } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Avatar, Text } from '@/components/ui';
import { useChallenges } from '@/features/community/queries';
import { goalTitle, monthName, useGoals, useRecaps } from '@/features/goals/queries';
import { useMeData } from '@/features/me/queries';
import { RECORD_LABEL, recordValue, useProfileInsights } from '@/features/profile/insights';
import { REACTION_META } from '@/features/share/format';
import { useInbox, useSendShare } from '@/features/share/queries';
import { flattenPages, useUserActivities } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { formatDistance, sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

import { CHAT } from './ChatParts';

// ---------------------------------------------------------------- a frosted bottom sheet

export function FrostSheet({
  visible,
  onClose,
  title,
  children,
  footer,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        style={styles.scrim}
      />
      <View
        style={[styles.sheetWrap, { paddingBottom: insets.bottom + 10 }]}
        pointerEvents="box-none"
      >
        <GlassCard radius={32} style={{ maxHeight: '82%', paddingTop: 10 }}>
          <View style={styles.grabber} />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 20,
              paddingTop: 8,
              paddingBottom: 10,
            }}
          >
            <Text
              accessibilityRole="header"
              style={{
                flex: 1,
                fontFamily: t.font.family.semibold,
                fontSize: 18,
                lineHeight: 24,
                color: CHAT.ink,
              }}
            >
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              hitSlop={10}
            >
              <Icon name="close" size={20} color={CHAT.ink3} />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 14, gap: 8 }}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? (
            <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>{footer}</View>
          ) : null}
        </GlassCard>
      </View>
    </Modal>
  );
}

function PickRow({
  icon,
  title,
  sub,
  value,
  onPress,
}: {
  icon: IconName;
  title: string;
  sub?: string;
  value?: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}${sub ? `, ${sub}` : ''}. Send it.`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pickRow,
        pressed ? { backgroundColor: 'rgba(255,255,255,0.08)' } : null,
      ]}
    >
      <View style={styles.pickWell}>
        <Icon name={icon} size={18} color={CHAT.ink2} />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          style={{
            fontFamily: t.font.family.medium,
            fontSize: 15,
            lineHeight: 20,
            color: CHAT.ink,
          }}
        >
          {title}
        </Text>
        {sub ? (
          <Text
            numberOfLines={1}
            style={{
              fontFamily: t.font.family.regular,
              fontSize: 13,
              lineHeight: 18,
              color: CHAT.ink3,
            }}
          >
            {sub}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text
          style={{
            fontFamily: t.font.family.metric,
            fontSize: 16,
            lineHeight: 20,
            color: CHAT.ink,
          }}
        >
          {value}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Empty({ text }: { text: string }) {
  const t = useTheme();
  return (
    <Text
      style={{
        padding: 20,
        textAlign: 'center',
        fontFamily: t.font.family.regular,
        fontSize: 14,
        lineHeight: 20,
        color: CHAT.ink3,
      }}
    >
      {text}
    </Text>
  );
}

export type PickKind = 'activity' | 'record' | 'goal' | 'recap' | 'challenge';

const PICK_TITLE: Record<PickKind, string> = {
  activity: 'Send a session',
  record: 'Send a best',
  goal: 'Send a goal',
  recap: 'Send a month',
  challenge: 'Send a challenge',
};

/** Lists your own things of one kind; tapping one sends it as a card. */
export function SharePicker({
  kind,
  onClose,
  onPick,
}: {
  kind: PickKind | null;
  onClose: () => void;
  onPick: (ref: ShareRef) => void;
}) {
  const me = useMeData();
  const acts = useUserActivities(me.id, kind === 'activity');
  const insights = useProfileInsights(me.id, kind === 'record');
  const goals = useGoals();
  const recaps = useRecaps();
  const challenges = useChallenges();
  const pick = (ref: ShareRef) => {
    onPick(ref);
    onClose();
  };

  let body: ReactNode = null;
  if (kind === 'activity') {
    const list = flattenPages(acts.data).slice(0, 20);
    body = list.length ? (
      list.map((a) => (
        <PickRow
          key={a.id}
          icon="run"
          title={a.title}
          sub={`${sportLabel(a.sport)} · ${new Date(a.startedAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}`}
          value={
            a.distanceM > 100
              ? formatDistance(a.distanceM, me.units, { decimals: 1 })
              : `${Math.round(a.movingSeconds / 60)} min`
          }
          onPress={() => pick({ type: 'activity', id: a.id })}
        />
      ))
    ) : (
      <Empty
        text={
          acts.isLoading
            ? 'Loading your sessions…'
            : 'No sessions yet. Record one and it shows up here.'
        }
      />
    );
  } else if (kind === 'record') {
    const list = insights.data?.records ?? [];
    body = list.length ? (
      list.map((r) => {
        const v = recordValue(r);
        return (
          <PickRow
            key={`${r.activityId}:${r.key}`}
            icon="award"
            title={RECORD_LABEL[r.key]}
            sub={r.localDate}
            value={`${v.value} ${v.unit}`}
            onPress={() => pick({ type: 'record', id: `${r.activityId}:${r.key}` })}
          />
        );
      })
    ) : (
      <Empty
        text={
          insights.isLoading
            ? 'Loading your bests…'
            : 'Your bests appear here after a few sessions.'
        }
      />
    );
  } else if (kind === 'goal') {
    const list = goals.data ?? [];
    body = list.length ? (
      list.map((g) => (
        <PickRow
          key={g.id}
          icon="target"
          title={goalTitle(g)}
          sub={g.done ? 'Done' : g.onTrack ? 'On track' : 'In progress'}
          value={`${Math.round(g.share * 100)}%`}
          onPress={() => pick({ type: 'goal', id: g.id })}
        />
      ))
    ) : (
      <Empty text="No goals yet. Set one in Your progress." />
    );
  } else if (kind === 'recap') {
    const list = recaps.data ?? [];
    body = list.length ? (
      list.map((r) => (
        <PickRow
          key={r.month}
          icon="calendar"
          title={monthName(r.month, true)}
          sub={`${r.sessions} sessions`}
          onPress={() => pick({ type: 'recap', id: r.month })}
        />
      ))
    ) : (
      <Empty text="Your first month story appears after a month of sessions." />
    );
  } else if (kind === 'challenge') {
    const list = challenges.data ?? [];
    body = list.length ? (
      list.map((c) => (
        <PickRow
          key={c.slug}
          icon="swords"
          title={c.title}
          sub={c.organiser}
          onPress={() => pick({ type: 'challenge', id: c.slug })}
        />
      ))
    ) : (
      <Empty text="No challenges right now." />
    );
  }

  return (
    <FrostSheet visible={!!kind} onClose={onClose} title={kind ? PICK_TITLE[kind] : ''}>
      {body}
    </FrostSheet>
  );
}

// ---------------------------------------------------------------- long-press menu

export interface MenuHandlers {
  onReact: (r: Reaction, on: boolean) => void;
  onReply: () => void;
  onCopy: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onReport?: () => void;
}

/** Hold a message: the screen blurs, reactions rise in liquid glass above it and actions below. */
export function MessageMenu({
  message,
  mine,
  onClose,
  handlers,
}: {
  message: ChatMessage | null;
  mine: boolean;
  onClose: () => void;
  handlers: MenuHandlers;
}) {
  const t = useTheme();
  if (!message) return null;
  const myReaction = message.reactions.find((r) => r.mine)?.reaction;
  const actions: { label: string; icon: IconName; danger?: boolean; run: () => void }[] = [
    { label: 'Reply', icon: 'comment', run: handlers.onReply },
    ...(message.body
      ? [{ label: 'Copy', icon: 'document' as IconName, run: handlers.onCopy }]
      : []),
    ...(handlers.onEdit ? [{ label: 'Edit', icon: 'edit' as IconName, run: handlers.onEdit }] : []),
    ...(handlers.onDelete
      ? [
          {
            label: mine ? 'Delete for everyone' : 'Remove from group',
            icon: 'trash' as IconName,
            danger: true,
            run: handlers.onDelete,
          },
        ]
      : []),
    ...(handlers.onReport
      ? [{ label: 'Report', icon: 'flag' as IconName, danger: true, run: handlers.onReport }]
      : []),
  ];
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        style={StyleSheet.absoluteFill}
      >
        {Platform.OS !== 'android' ? (
          <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
        ) : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(3,6,10,0.55)' }]} />
      </Pressable>
      <View
        pointerEvents="box-none"
        style={[styles.menuWrap, { alignItems: mine ? 'flex-end' : 'flex-start' }]}
      >
        <Animated.View entering={ZoomIn.springify().damping(16)}>
          <LiquidGlass radius={30} style={styles.reactBar}>
            {REACTIONS.map((r) => {
              const meta = REACTION_META[r];
              const on = myReaction === r;
              return (
                <Pressable
                  key={r}
                  accessibilityRole="button"
                  accessibilityLabel={on ? `Remove ${meta.label}` : meta.label}
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
                      () => undefined,
                    );
                    handlers.onReact(r, !on);
                    onClose();
                  }}
                  style={[
                    styles.reactBtn,
                    on ? { backgroundColor: 'rgba(255,255,255,0.16)' } : null,
                  ]}
                >
                  <Icon name={meta.icon} size={22} color={on ? ACCENT.ink : '#EEF3F9'} filled={on} />
                </Pressable>
              );
            })}
          </LiquidGlass>
        </Animated.View>
        <Animated.View
          entering={FadeIn.duration(160)}
          style={[styles.preview, mine ? styles.previewMine : null]}
        >
          <Text
            numberOfLines={6}
            style={{
              fontFamily: t.font.family.regular,
              fontSize: 15.5,
              lineHeight: 22,
              color: CHAT.ink,
            }}
          >
            {message.body || (message.share ? message.share.title : 'Photo')}
          </Text>
        </Animated.View>
        <Animated.View entering={FadeIn.delay(60).duration(180)}>
          <LiquidGlass radius={22} style={{ minWidth: 220, paddingVertical: 6 }}>
            {actions.map((a, i) => (
              <Pressable
                key={a.label}
                accessibilityRole="button"
                onPress={() => {
                  onClose();
                  a.run();
                }}
                style={({ pressed }) => [
                  styles.action,
                  i ? styles.actionLine : null,
                  pressed ? { backgroundColor: 'rgba(255,255,255,0.08)' } : null,
                ]}
              >
                <Text
                  style={{
                    flex: 1,
                    fontFamily: t.font.family.regular,
                    fontSize: 15.5,
                    lineHeight: 21,
                    color: a.danger ? t.colors.danger : CHAT.ink,
                  }}
                >
                  {a.label}
                </Text>
                <Icon name={a.icon} size={18} color={a.danger ? t.colors.danger : CHAT.ink2} />
              </Pressable>
            ))}
          </LiquidGlass>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------- Send to…

/**
 * The one "Send to" sheet for the whole app: pick chats (recent first), add a
 * note, send. Also offers the phone's share sheet for outside FitCraft.
 */
export function SendSheet({
  visible,
  onClose,
  share,
  what,
  outsideText,
}: {
  visible: boolean;
  onClose: () => void;
  share: ShareRef | null;
  what: string;
  outsideText?: string;
}) {
  const t = useTheme();
  const inbox = useInbox('all');
  const send = useSendShare();
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const chats = useMemo(() => {
    const all = flattenPages(inbox.data).filter((c) => c.status === 'active');
    const term = q.trim().toLowerCase();
    return term ? all.filter((c) => c.title.toLowerCase().includes(term)) : all;
  }, [inbox.data, q]);

  const close = () => {
    setPicked([]);
    setNote('');
    setQ('');
    onClose();
  };
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const go = () => {
    if (!share || !picked.length) return;
    send.mutate(
      { conversationIds: picked, share, note: note.trim() || undefined },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
            () => undefined,
          );
          close();
        },
        onError: (e) => Alert.alert("Couldn't send", errorMessage(e)),
      },
    );
  };

  return (
    <FrostSheet
      visible={visible}
      onClose={close}
      title={`Send ${what}`}
      footer={
        <View style={{ gap: 10 }}>
          {picked.length ? (
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add a note (optional)"
              placeholderTextColor="#7D8A9C"
              style={[styles.search, { fontFamily: t.font.family.regular }]}
              accessibilityLabel="Note"
            />
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {outsideText ? (
              <NeuButton
                label="Other apps"
                icon="share"
                onPress={() => void Share.share({ message: outsideText }).catch(() => undefined)}
                style={{ flex: 1 }}
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !picked.length || send.isPending }}
              disabled={!picked.length || send.isPending}
              onPress={go}
              style={{ flex: 1, opacity: picked.length ? 1 : 0.45 }}
            >
              <VitalFill
                radius={25}
                style={{
                  height: 50,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Icon name="send" size={17} color="#06121F" />
                <Text
                  style={{ fontFamily: t.font.family.semibold, fontSize: 15, color: '#06121F' }}
                >
                  {send.isPending
                    ? 'Sending…'
                    : picked.length > 1
                      ? `Send to ${picked.length}`
                      : 'Send'}
                </Text>
              </VitalFill>
            </Pressable>
          </View>
        </View>
      }
    >
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="Search your chats"
        placeholderTextColor="#7D8A9C"
        style={[styles.search, { fontFamily: t.font.family.regular }]}
        accessibilityLabel="Search your chats"
      />
      {chats.length ? (
        chats.map((c: ConversationSummary) => {
          const on = picked.includes(c.id);
          return (
            <Pressable
              key={c.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={c.title}
              onPress={() => toggle(c.id)}
              style={[styles.pickRow, on ? { backgroundColor: 'rgba(255,255,255,0.06)' } : null]}
            >
              <Avatar
                name={c.title}
                url={c.avatarUrl ?? c.members[0]?.avatarUrl ?? null}
                size={42}
              />
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  fontFamily: t.font.family.medium,
                  fontSize: 15.5,
                  lineHeight: 21,
                  color: CHAT.ink,
                }}
              >
                {c.title}
              </Text>
              <View style={[styles.check, on ? styles.checkOn : null]}>
                {on ? <Icon name="check" size={14} color="#06121F" /> : null}
              </View>
            </Pressable>
          );
        })
      ) : (
        <Empty
          text={
            inbox.isLoading ? 'Loading your chats…' : 'No chats yet. Start one from the Share tab.'
          }
        />
      )}
    </FrostSheet>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(3,6,10,0.72)',
  },
  sheetWrap: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 10 },
  grabber: {
    alignSelf: 'center',
    width: 38,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 18,
    minHeight: 56,
  },
  pickWell: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(5,9,15,0.55)',
    boxShadow: 'inset 3px 3px 8px rgba(0,0,0,0.55), inset -2px -2px 6px rgba(255,255,255,0.035)',
  },
  menuWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: 18, gap: 10 },
  reactBar: { flexDirection: 'row', padding: 6, gap: 2 },
  reactBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  preview: {
    maxWidth: '86%',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
    backgroundColor: 'rgba(40,42,48,0.92)',
  },
  previewMine: { borderColor: 'rgba(141,187,255,0.30)', backgroundColor: 'rgba(30,52,86,0.92)' },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 18,
  },
  actionLine: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.12)',
  },
  search: {
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 18,
    color: '#F4F8FC',
    fontSize: 15.5,
    backgroundColor: '#0B111B',
    boxShadow: 'inset 3px 3px 8px rgba(0,0,0,0.55), inset -2px -2px 6px rgba(255,255,255,0.035)',
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: '#8DBBFF', borderColor: '#8DBBFF' },
});
