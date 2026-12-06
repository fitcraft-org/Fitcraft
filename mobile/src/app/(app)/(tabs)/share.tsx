import type { ConversationSummary, InboxFilter, MovingNow } from '@fitcraft/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton, NeuSegment } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { CHAT, PresenceAvatar } from '@/components/share/ChatParts';
import { Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { useDetailLevel } from '@/features/profile/detail';
import { chatTime, lastLine, presenceLine } from '@/features/share/format';
import {
  useCreateConversation,
  useInbox,
  useMovingNow,
  useUnreadCounts,
} from '@/features/share/queries';
import { flattenPages } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/**
 * Share: private chats that know you move. Friends who are moving now sit at
 * the top; every chat row says what is happening in it. Liquid glass for the
 * floating controls, frosted glass for the rows.
 */
export default function ShareTab() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const me = useMeData();
  const simple = useDetailLevel() === 'simple';
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  const inbox = useInbox(filter);
  const unread = useUnreadCounts();
  const moving = useMovingNow();
  const create = useCreateConversation();
  // The clock for "08:12" vs "Mon" is read when the tab gains focus, not during render.
  const [now, setNow] = useState(() => new Date());
  useFocusEffect(useCallback(() => setNow(new Date()), []));

  const chats = useMemo(() => {
    const all = flattenPages(inbox.data);
    const term = q.trim().toLowerCase();
    return term
      ? all.filter(
          (c) =>
            c.title.toLowerCase().includes(term) ||
            c.lastMessage?.preview.toLowerCase().includes(term),
        )
      : all;
  }, [inbox.data, q]);

  const requests = unread.data?.requests ?? 0;
  const filters = [
    { key: 'all' as const, label: 'All' },
    { key: 'people' as const, label: 'People' },
    { key: 'groups' as const, label: 'Groups' },
    { key: 'requests' as const, label: requests ? `Requests ${requests}` : 'Requests' },
  ];

  const openWith = (m: MovingNow) => {
    if (m.conversationId) return router.push(`/share/${m.conversationId}`);
    create.mutate(
      { kind: 'direct', userId: m.user.id },
      {
        onSuccess: (c) => router.push(`/share/${c.id}`),
        onError: (e) => Alert.alert("Couldn't open the chat", errorMessage(e)),
      },
    );
  };

  const header = (
    <View style={{ gap: 18, paddingBottom: 6 }}>
      <View style={{ paddingHorizontal: 6, gap: 8 }}>
        <Text
          accessibilityRole="header"
          style={{
            fontSize: simple ? 32 : 30,
            lineHeight: 38,
            letterSpacing: -0.8,
            fontFamily: t.font.family.serif,
            color: CHAT.ink,
          }}
        >
          Share
        </Text>
        <Text
          style={{
            fontSize: simple ? 15 : 13.5,
            lineHeight: 20,
            fontFamily: t.font.family.regular,
            color: '#8796A8',
          }}
        >
          Private chats with friends and groups.
        </Text>
      </View>

      {searching ? (
        <Animated.View entering={FadeIn.duration(160)}>
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder="Search chats"
            placeholderTextColor="#7D8A9C"
            accessibilityLabel="Search chats"
            style={[styles.search, { fontFamily: t.font.family.regular }]}
          />
        </Animated.View>
      ) : null}

      {moving.data?.length && !q ? (
        <View style={{ gap: 10 }}>
          <SectionLabel title="Moving now" />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 14, paddingHorizontal: 4 }}
          >
            {moving.data.map((m) => {
              const line = m.presence.live
                ? presenceLine(m.presence, me.units)?.replace(/^Live · /, '')
                : 'Moved today';
              return (
                <Pressable
                  key={m.user.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${m.user.displayName}, ${presenceLine(m.presence, me.units, true) ?? ''}. Opens your chat.`}
                  onPress={() => openWith(m)}
                  style={{ width: 74, alignItems: 'center', gap: 6 }}
                >
                  <PresenceAvatar
                    name={m.user.displayName}
                    url={m.user.avatarUrl}
                    size={62}
                    presence={m.presence}
                  />
                  <View style={{ alignItems: 'center' }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontFamily: t.font.family.medium,
                        fontSize: 13,
                        lineHeight: 17,
                        color: CHAT.ink,
                      }}
                    >
                      {m.user.displayName.split(' ')[0]}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontFamily: t.font.family.meta,
                        fontSize: 13,
                        lineHeight: 17,
                        color: m.presence.live ? CHAT.ink2 : CHAT.ink4,
                      }}
                    >
                      {line}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <NeuSegment
        options={filters}
        value={filter}
        onChange={setFilter}
        height={44}
        accessibilityLabel="Which chats"
      />
    </View>
  );

  const empty = inbox.isLoading ? (
    <SkeletonOut style={{ gap: 8, marginTop: 6 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading chats">
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 13, padding: 13 }}>
          <Skeleton width={52} height={52} radius={26} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="55%" height={15} />
            <Skeleton width="80%" height={13} />
          </View>
        </View>
      ))}
    </SkeletonOut>
  ) : inbox.isError ? (
    <ErrorState error={inbox.error} onRetry={() => void inbox.refetch()} title="Couldn't load your chats" />
  ) : (
    <Enter>
      <GlassCard radius={28} style={{ padding: 22, gap: 10, marginTop: 6 }}>
        <Text
          style={{
            fontFamily: t.font.family.semibold,
            fontSize: 19,
            lineHeight: 26,
            color: CHAT.ink,
          }}
        >
          {filter === 'requests' ? 'No requests' : 'Start your first chat'}
        </Text>
        <Text
          style={{
            fontFamily: t.font.family.regular,
            fontSize: 15,
            lineHeight: 22,
            color: CHAT.ink2,
          }}
        >
          {filter === 'requests'
            ? 'Messages from people outside your chosen audience wait here until you accept them.'
            : 'Message a friend, make a group for your running crew, and send runs, bests and goals straight into the chat.'}
        </Text>
        {filter === 'requests' ? null : (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
            <NeuButton
              label="New message"
              icon="compose"
              onPress={() => router.push('/share/new')}
              style={{ flex: 1 }}
            />
            <NeuButton
              label="Find friends"
              icon="userPlus"
              onPress={() => router.push('/people')}
              style={{ flex: 1 }}
            />
          </View>
        )}
      </GlassCard>
    </Enter>
  );

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('chat') }}>
      <Canvas scene="chat" />
      <FlatList
        data={chats}
        keyExtractor={(c) => c.id}
        renderItem={({ item, index }) => (
          // The first chats rise in as the inbox arrives; the rest appear as they scroll in.
          <Enter index={Math.min(index, 9)}>
            <ChatRow
              c={item}
              now={now}
              simple={simple}
              units={me.units}
              onPress={() => router.push(`/share/${item.id}`)}
            />
          </Enter>
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={filter === 'archived' ? undefined : empty}
        ListFooterComponent={
          filter === 'all' || filter === 'archived' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setFilter(filter === 'archived' ? 'all' : 'archived')}
              style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingVertical: 18, paddingHorizontal: 20 }}
            >
              <Text
                style={{
                  fontFamily: t.font.family.meta,
                  fontSize: 13,
                  lineHeight: 17,
                  color: '#8796A8',
                }}
              >
                {filter === 'archived'
                  ? chats.length
                    ? 'Back to all chats'
                    : 'No archived chats · Back'
                  : 'Archived chats'}
              </Text>
            </Pressable>
          ) : undefined
        }
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        contentContainerStyle={{
          paddingTop: insets.top + 14,
          paddingHorizontal: 16,
          paddingBottom: 150,
        }}
        onEndReached={() => inbox.hasNextPage && void inbox.fetchNextPage()}
        refreshControl={
          <RefreshControl
            tintColor="#8DBBFF"
            refreshing={inbox.isRefetching}
            onRefresh={() =>
              void Promise.all([inbox.refetch(), moving.refetch(), unread.refetch()])
            }
          />
        }
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      />
      <LinearGradient
        pointerEvents="none"
        colors={[canvasFade('chat', 0.95), canvasFade('chat', 0)]}
        style={[styles.fade, { height: insets.top + 24 }]}
      />
      <View style={[styles.actions, { top: insets.top + 12 }]}>
        <LiquidButton
          size={44}
          icon={searching ? 'close' : 'search'}
          accessibilityLabel={searching ? 'Close search' : 'Search chats'}
          onPress={() => {
            setSearching((v) => !v);
            setQ('');
          }}
        />
        <LiquidButton
          size={44}
          icon="compose"
          tone="move"
          accessibilityLabel="New message"
          onPress={() => router.push('/share/new')}
        />
        <LiquidButton
          size={44}
          icon="settings"
          accessibilityLabel="Chat settings"
          onPress={() => router.push('/settings/messages')}
        />
      </View>
    </View>
  );
}

function ChatRow({
  c,
  now,
  simple,
  units,
  onPress,
}: {
  c: ConversationSummary;
  now: Date;
  simple: boolean;
  units: 'metric' | 'imperial';
  onPress: () => void;
}) {
  const t = useTheme();
  const live = presenceLine(c.presence, units, simple);
  const unread = c.unread > 0 && !c.muted;
  const line = c.status === 'request' ? 'Wants to message you' : lastLine(c);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${c.title}. ${live ? `${live}. ` : ''}${line}. ${c.unread ? `${c.unread} unread.` : ''}`}
      onPress={onPress}
    >
      {({ pressed }) => (
        <GlassCard
          radius={24}
          blur={false}
          style={[styles.row, pressed ? { transform: [{ scale: 0.985 }] } : null]}
        >
          <PresenceAvatar
            name={c.title}
            url={c.avatarUrl}
            size={simple ? 56 : 52}
            presence={c.presence}
            group={c.kind === 'direct' ? undefined : c.members}
          />
          <View style={{ flex: 1, gap: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  fontFamily: unread ? t.font.family.semibold : t.font.family.medium,
                  fontSize: simple ? 17 : 16,
                  lineHeight: 22,
                  color: CHAT.ink,
                }}
              >
                {c.title}
              </Text>
              {c.kind !== 'direct' && !simple ? (
                <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: CHAT.ink4 }}>
                  {c.memberCount}
                </Text>
              ) : null}
              {c.pinned ? <Icon name="bookmark" size={13} color={CHAT.ink4} filled /> : null}
              {c.muted ? (
                <Text
                  style={{
                    fontFamily: t.font.family.meta,
                    fontSize: 13,
                    lineHeight: 17,
                    color: CHAT.ink4,
                  }}
                >
                  Muted
                </Text>
              ) : null}
            </View>
            {live ? (
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: t.font.family.meta,
                  fontSize: simple ? 12.5 : 11.5,
                  lineHeight: 16,
                  color: c.presence?.live ? CHAT.ink2 : CHAT.ink4,
                }}
              >
                {live}
              </Text>
            ) : null}
            <Text
              numberOfLines={live ? 1 : 2}
              style={{
                fontFamily: unread ? t.font.family.medium : t.font.family.regular,
                fontSize: simple ? 15 : 14,
                lineHeight: 20,
                color: unread ? CHAT.ink : CHAT.ink3,
              }}
            >
              {line}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 8, alignSelf: 'stretch', paddingTop: 2 }}>
            {c.lastMessage ? (
              <Text
                style={{
                  fontFamily: t.font.family.meta,
                  fontSize: 13,
                  lineHeight: 17,
                  color: unread ? CHAT.ink : CHAT.ink4,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {chatTime(c.lastMessage.createdAt, now)}
              </Text>
            ) : null}
            {unread ? (
              <View style={styles.unread}>
                <Text
                  style={{
                    fontFamily: t.font.family.semibold,
                    fontSize: 13,
                    lineHeight: 17,
                    color: '#FFFFFF',
                  }}
                >
                  {c.unread > 99 ? '99+' : c.unread}
                </Text>
              </View>
            ) : c.status === 'request' ? (
              <View style={[styles.unread, { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
                <Text
                  style={{
                    fontFamily: t.font.family.semibold,
                    fontSize: 13,
                    lineHeight: 17,
                    color: CHAT.ink,
                  }}
                >
                  New
                </Text>
              </View>
            ) : null}
          </View>
        </GlassCard>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, top: 0 },
  actions: { position: 'absolute', right: 14, flexDirection: 'row', gap: 8 },
  search: {
    height: 48,
    borderRadius: 24,
    paddingHorizontal: 18,
    color: '#F4F8FC',
    fontSize: 16,
    backgroundColor: '#0B111B',
    boxShadow: 'inset 3px 3px 8px rgba(0,0,0,0.55), inset -2px -2px 6px rgba(255,255,255,0.035)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingVertical: 13,
    paddingLeft: 13,
    paddingRight: 15,
  },
  unread: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FF5C52',
  },
});
