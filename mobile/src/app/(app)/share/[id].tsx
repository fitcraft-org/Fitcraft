import { MESSAGE_EDIT_MINUTES, type ChatMessage, type ShareRef } from '@fitcraft/shared';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';

import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import {
  CHAT,
  DaySeparator,
  MessageBubble,
  PresenceAvatar,
  TypingDots,
  type SendState,
} from '@/components/share/ChatParts';
import { Composer, type AttachKind } from '@/components/share/Composer';
import { MessageMenu, SharePicker, type PickKind } from '@/components/share/Sheets';
import { ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { useDetailLevel } from '@/features/profile/detail';
import { dayKey, dayLabel, presenceLine } from '@/features/share/format';
import { isFresh, markFresh, messageKey, setOpenChat, useTyping } from '@/features/share/live';
import {
  isFailed,
  newClientId,
  sendTyping,
  upsertMessage,
  useAnswerRequest,
  useConversation,
  useDeleteMessage,
  useEditMessage,
  useMarkRead,
  useMessages,
  useReact,
  useReportMessage,
  useSendMessage,
  type Outgoing,
} from '@/features/share/queries';
import { flattenPages } from '@/features/social/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { pickPhoto, uploadPhoto } from '@/lib/media';
import { useTheme } from '@/theme';

type Row =
  | { kind: 'msg'; m: ChatMessage; joinTop: boolean; joinBottom: boolean; state?: SendState }
  | { kind: 'day'; key: string; label: string };

const JOIN_MS = 5 * 60_000;
const joins = (a: ChatMessage | undefined, b: ChatMessage | undefined) =>
  !!a &&
  !!b &&
  a.kind !== 'system' &&
  b.kind !== 'system' &&
  a.sender?.id === b.sender?.id &&
  dayKey(a.createdAt) === dayKey(b.createdAt) &&
  Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) < JOIN_MS;

const SEND_ERRORS: Record<string, string> = {
  blocked: "You can't message this person.",
  request_pending: "They haven't accepted your request yet. You can send more once they do.",
  not_visible: "Some people in this chat can't see this.",
  rate_limited: 'Slow down a little and try again in a moment.',
};

/** One conversation: liquid glass header and chat bar over the matte canvas, glass bubbles in between. */
/** The chat while its first messages load: a few bubbles in the shape of a conversation, theirs left and yours right. */
const BUBBLES: { mine: boolean; w: number; h: number }[] = [
  { mine: false, w: 58, h: 40 },
  { mine: false, w: 44, h: 40 },
  { mine: true, w: 52, h: 40 },
  { mine: false, w: 70, h: 58 },
  { mine: true, w: 38, h: 40 },
];
function ChatSkeleton() {
  return (
    // The list is inverted, so this reads from the composer up.
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading messages" style={{ gap: 10, paddingHorizontal: 16, paddingVertical: 12 }}>
      {BUBBLES.map((b, i) => (
        <Skeleton key={i} width={`${b.w}%`} height={b.h} radius={20} style={{ alignSelf: b.mine ? 'flex-end' : 'flex-start' }} />
      ))}
    </SkeletonOut>
  );
}

export default function ChatScreen() {
  const t = useTheme();
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = String(raw);
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const me = useMeData();
  const simple = useDetailLevel() === 'simple';
  const conv = useConversation(id);
  const msgs = useMessages(id);
  const send = useSendMessage(id);
  const edit = useEditMessage(id);
  const del = useDeleteMessage(id);
  const react = useReact(id);
  const markRead = useMarkRead(id);
  const report = useReportMessage(id);
  const answer = useAnswerRequest(id);
  const typing = useTyping(id);

  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [menu, setMenu] = useState<ChatMessage | null>(null);
  const [menuAt, setMenuAt] = useState(0);
  const [picker, setPicker] = useState<PickKind | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      setOpenChat(id);
      return () => setOpenChat(null);
    }, [id]),
  );

  const c = conv.data;
  const group = !!c && c.kind !== 'direct';
  const messages = useMemo(() => flattenPages(msgs.data), [msgs.data]);

  // Read up to the newest message someone else sent.
  const lastMarked = useRef<string | null>(null);
  const newestTheirs = messages.find((m) => !m.mine && !m.id.startsWith('local-'));
  useEffect(() => {
    if (!newestTheirs || c?.status === 'request' || lastMarked.current === newestTheirs.id) return;
    lastMarked.current = newestTheirs.id;
    markRead.mutate(newestTheirs.id);
  }, [newestTheirs, c?.status, markRead]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const myNewest = messages.find((m) => m.mine);
    const other =
      c?.kind === 'direct' ? c.readUpTo.find((r) => r.userId === c.other?.id) : undefined;
    messages.forEach((m, i) => {
      const newer = messages[i - 1];
      const older = messages[i + 1];
      let state: SendState | undefined;
      if (m.mine && m.id.startsWith('local-')) state = isFailed(m.clientId) ? 'failed' : 'sending';
      else if (m === myNewest && !group)
        state = other && Date.parse(other.at) >= Date.parse(m.createdAt) ? 'seen' : 'sent';
      out.push({ kind: 'msg', m, joinTop: joins(m, older), joinBottom: joins(m, newer), state });
      if (!older || dayKey(older.createdAt) !== dayKey(m.createdAt))
        out.push({
          kind: 'day',
          key: `day-${dayKey(m.createdAt)}`,
          label: dayLabel(m.createdAt, new Date(messages[0]?.createdAt ?? m.createdAt)),
        });
    });
    return out;
  }, [messages, c, group]);

  const deliver = (clientId: string, out: Outgoing) =>
    send.mutate(
      { clientId, out },
      {
        onError: (e) => {
          const code = e instanceof ApiError ? e.code : '';
          if (SEND_ERRORS[code]) Alert.alert("Couldn't send", SEND_ERRORS[code]);
        },
      },
    );

  /** A new message you send: it rises out of the chat bar with a light tap. */
  const sendNew = (out: Outgoing) => {
    const clientId = newClientId();
    markFresh(`c-${clientId}`);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    deliver(clientId, out);
  };

  const sendText = (text: string) => {
    if (editing) {
      edit.mutate(
        { id: editing.id, body: text },
        { onError: (e) => Alert.alert("Couldn't edit", errorMessage(e)) },
      );
      setEditing(null);
      return;
    }
    sendNew({ kind: 'text', body: text, replyTo });
    setReplyTo(null);
  };

  const sendShare = (share: ShareRef) => sendNew({ kind: 'share', share, replyTo });

  const sendPhotos = async (source: 'library' | 'camera') => {
    try {
      const assets = await pickPhoto('chat', source, source === 'library');
      if (!assets?.length) return;
      const list = assets.slice(0, 4);
      const clientId = newClientId();
      const local = list.map((a) => a.uri);
      markFresh(`c-${clientId}`);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      upsertMessage(qc, {
        id: `local-${clientId}`,
        conversationId: id,
        clientId,
        sender: {
          id: me.id,
          handle: me.handle,
          displayName: me.displayName,
          avatarUrl: me.avatarUrl,
          isVerifiedExpert: me.isVerifiedExpert,
        },
        kind: 'photo',
        body: '',
        photoUrls: local,
        share: null,
        replyTo: null,
        reactions: [],
        editedAt: null,
        deletedAt: null,
        fromBlocked: false,
        mine: true,
        createdAt: new Date().toISOString(),
      });
      const keys = await Promise.all(list.map((a) => uploadPhoto(a, 'chat', me.id)));
      deliver(clientId, { kind: 'photo', photoKeys: keys, localPhotos: local });
    } catch (e) {
      Alert.alert("Couldn't send the photo", errorMessage(e));
    }
  };

  const attach = (k: AttachKind) => {
    if (k === 'library' || k === 'camera') return void sendPhotos(k);
    if (k === 'profile') return sendShare({ type: 'profile', id: me.id });
    if (k === 'post' || k === 'club' || k === 'course' || k === 'lesson' || k === 'live_class' || k === 'routine' || k === 'life_story') return;
    setPicker(k);
  };

  const retry = (m: ChatMessage) => {
    if (!m.clientId) return;
    if (m.kind === 'text') deliver(m.clientId, { kind: 'text', body: m.body });
  };

  const menuMine = !!menu?.mine;
  const canEdit =
    !!menu &&
    menuMine &&
    menu.kind === 'text' &&
    !menu.deletedAt &&
    menuAt - Date.parse(menu.createdAt) < MESSAGE_EDIT_MINUTES * 60_000;
  const canDelete = !!menu && !menu.deletedAt && (menuMine || (group && c?.myRole !== 'member'));

  const title = c?.title ?? '';
  const sub = typing.length
    ? group
      ? `${typing.map((u) => u.displayName.split(' ')[0]).join(', ')} typing…`
      : 'typing…'
    : group
      ? `${c?.memberCount ?? ''} people`
      : presenceLine(c?.presence, me.units, simple);

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('chat') }}>
      <Canvas scene="chat" live={!!c?.presence?.live} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => (r.kind === 'msg' ? messageKey(r.m) : r.key)}
          renderItem={({ item }) =>
            item.kind === 'day' ? (
              <DaySeparator label={item.label} />
            ) : (
              <MessageBubble
                m={item.m}
                mine={item.m.mine}
                group={group}
                simple={simple}
                joinTop={item.joinTop}
                joinBottom={item.joinBottom}
                showName={!item.joinTop}
                showAvatar={!item.joinBottom}
                showMeta={!item.joinBottom}
                state={item.state}
                fresh={isFresh(messageKey(item.m))}
                onLongPress={() => {
                  if (item.m.id.startsWith('local-') || item.m.kind === 'system') return;
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
                  setMenuAt(Date.now());
                  setMenu(item.m);
                }}
                onOpenCard={(url) => {
                  const own = item.m.share?.type === 'goal' || item.m.share?.type === 'recap';
                  if (own && !item.m.mine) return;
                  router.push(url as never);
                }}
                onOpenPhoto={c?.status === 'request' ? undefined : setPhoto}
                blurPhotos={c?.status === 'request'}
                onRetry={() => retry(item.m)}
              />
            )
          }
          ListHeaderComponent={
            typing.length ? (
              <TypingDots names={typing.map((u) => u.displayName.split(' ')[0]!)} />
            ) : undefined
          }
          ListEmptyComponent={
            msgs.isLoading ? (
              <ChatSkeleton />
            ) : msgs.isError ? (
              <View style={{ paddingHorizontal: 16 }}>
                <ErrorState error={msgs.error} onRetry={() => void msgs.refetch()} title="Couldn't load the messages" />
              </View>
            ) : undefined
          }
          ListFooterComponent={
            msgs.hasNextPage ? undefined : c ? (
              <View style={{ alignItems: 'center', gap: 8, paddingTop: 26, paddingBottom: 6 }}>
                <PresenceAvatar
                  name={c.title}
                  url={c.avatarUrl}
                  size={76}
                  presence={c.presence}
                  group={group ? c.members : undefined}
                />
                <Text
                  style={{
                    fontFamily: t.font.family.semibold,
                    fontSize: 18,
                    lineHeight: 24,
                    color: CHAT.ink,
                  }}
                >
                  {c.title}
                </Text>
                <Text
                  style={{
                    textAlign: 'center',
                    maxWidth: 280,
                    fontFamily: t.font.family.regular,
                    fontSize: 13.5,
                    lineHeight: 19,
                    color: CHAT.ink4,
                  }}
                >
                  {group
                    ? 'A group on FitCraft. Share sessions, plan runs and cheer each other on.'
                    : 'Your private chat. Send runs, bests and goals with the + button.'}
                </Text>
              </View>
            ) : undefined
          }
          onEndReached={() => msgs.hasNextPage && void msgs.fetchNextPage()}
          onEndReachedThreshold={0.4}
          contentContainerStyle={{ paddingTop: 10, paddingBottom: insets.top + 74 }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        />

        {c?.status === 'request' ? (
          <View style={{ paddingHorizontal: 14, paddingBottom: insets.bottom + 10 }}>
            <GlassCard radius={26} style={{ padding: 18, gap: 12 }}>
              <Text
                style={{
                  fontFamily: t.font.family.semibold,
                  fontSize: 16.5,
                  lineHeight: 22,
                  color: CHAT.ink,
                }}
              >
                {title} wants to message you
              </Text>
              <Text
                style={{
                  fontFamily: t.font.family.regular,
                  fontSize: 14,
                  lineHeight: 20,
                  color: CHAT.ink2,
                }}
              >
                They won't know you've seen this until you accept. Photos stay blurred until then.
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <NeuButton
                  label="Delete"
                  icon="trash"
                  onPress={() =>
                    answer.mutate(false, {
                      onSuccess: () => router.back(),
                      onError: (e) => Alert.alert('Something went wrong', errorMessage(e)),
                    })
                  }
                  style={{ flex: 1 }}
                />
                <NeuButton
                  label="Accept"
                  icon="check"
                  onPress={() =>
                    answer.mutate(true, {
                      onError: (e) => Alert.alert('Something went wrong', errorMessage(e)),
                    })
                  }
                  style={{ flex: 1 }}
                />
              </View>
            </GlassCard>
          </View>
        ) : (
          <>
            {c?.status === 'pending' ? (
              <Text
                style={{
                  textAlign: 'center',
                  marginHorizontal: 30,
                  marginBottom: 8,
                  fontFamily: t.font.family.regular,
                  fontSize: 13,
                  lineHeight: 17,
                  color: CHAT.ink4,
                }}
              >
                {title.split(' ')[0]} hasn't accepted yet. You can send up to 3 messages until they
                do.
              </Text>
            ) : null}
            <Composer
              simple={simple}
              replyTo={replyTo}
              editing={editing}
              onCancel={() => {
                setReplyTo(null);
                setEditing(null);
              }}
              onSend={sendText}
              onAttach={attach}
              onTyping={() => sendTyping(id)}
              bottomInset={insets.bottom}
            />
          </>
        )}
      </KeyboardAvoidingView>

      <LinearGradient
        pointerEvents="none"
        colors={[canvasFade('chat', 0.96), canvasFade('chat', 0.7), canvasFade('chat', 0)]}
        locations={[0, 0.6, 1]}
        style={[styles.fade, { height: insets.top + 86 }]}
      />
      <View style={[styles.header, { top: insets.top + 8 }]}>
        <LiquidButton
          size={44}
          icon="chevronLeft"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/share'))}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}${sub ? `, ${sub}` : ''}. Chat details.`}
          onPress={() => router.push(`/share/info/${id}`)}
          style={{ flex: 1 }}
        >
          <LiquidGlass radius={24} interactive style={styles.titlePill}>
            {c ? (
              <PresenceAvatar
                name={c.title}
                url={c.avatarUrl}
                size={34}
                presence={c.presence}
                group={group ? c.members : undefined}
              />
            ) : conv.isLoading ? (
              <Skeleton width={34} height={34} radius={17} />
            ) : null}
            <View style={{ flex: 1 }}>
              {!c && conv.isLoading ? (
                <Skeleton width="62%" height={15} />
              ) : (
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: t.font.family.semibold,
                    fontSize: 15.5,
                    lineHeight: 20,
                    color: CHAT.ink,
                  }}
                >
                  {title}
                </Text>
              )}
              {sub ? (
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: t.font.family.meta,
                    fontSize: 13,
                    lineHeight: 17,
                    color: typing.length || c?.presence?.live ? CHAT.ink2 : CHAT.ink4,
                  }}
                >
                  {sub}
                </Text>
              ) : null}
            </View>
          </LiquidGlass>
        </Pressable>
        <LiquidButton
          size={44}
          icon="info"
          accessibilityLabel="Chat details"
          onPress={() => router.push(`/share/info/${id}`)}
        />
      </View>

      <MessageMenu
        message={menu}
        mine={menuMine}
        onClose={() => setMenu(null)}
        handlers={{
          onReact: (r, on) => {
            if (!menu) return;
            void Haptics.selectionAsync().catch(() => undefined);
            react.mutate({ id: menu.id, reaction: r, on });
          },
          onReply: () => menu && setReplyTo(menu),
          onCopy: () => menu && void Clipboard.setStringAsync(menu.body),
          onEdit: canEdit ? () => menu && setEditing(menu) : undefined,
          onDelete: canDelete
            ? () => {
                const target = menu;
                if (!target) return;
                Alert.alert(
                  menuMine ? 'Delete for everyone?' : 'Remove this message?',
                  'It will be replaced with "Message deleted" for everyone in the chat.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => del.mutate(target.id) },
                  ],
                );
              }
            : undefined,
          onReport: !menuMine
            ? () => {
                const target = menu;
                if (!target) return;
                report.mutate(target.id, {
                  onSuccess: () =>
                    Alert.alert(
                      'Thanks for telling us',
                      'Our team will look at this message. You can also block this person from the chat details.',
                    ),
                  onError: (e) => Alert.alert("Couldn't report", errorMessage(e)),
                });
              }
            : undefined,
        }}
      />
      <SharePicker kind={picker} onClose={() => setPicker(null)} onPick={sendShare} />
      <Modal
        visible={!!photo}
        transparent
        animationType="fade"
        onRequestClose={() => setPhoto(null)}
      >
        <View style={styles.viewer}>
          {photo ? (
            <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="contain" />
          ) : null}
          <View style={{ position: 'absolute', top: insets.top + 10, right: 14 }}>
            <LiquidButton
              size={44}
              icon="close"
              variant="clear"
              accessibilityLabel="Close photo"
              onPress={() => setPhoto(null)}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, top: 0 },
  header: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  titlePill: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 8,
    paddingRight: 16,
  },
  viewer: { flex: 1, backgroundColor: '#000' },
});
