import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Canvas, canvasBase } from '@/components/frost/Canvas';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { CHAT, PresenceAvatar } from '@/components/share/ChatParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, ErrorState, Skeleton, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { presenceLine } from '@/features/share/format';
import {
  useConversation,
  useLeaveConversation,
  useMessages,
  usePatchConversation,
} from '@/features/share/queries';
import { flattenPages, useBlock } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** Chat details: who's in it, pin and mute, what's been shared, and leaving or blocking. */
export default function ChatInfo() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = String(raw);
  const me = useMeData();
  const conv = useConversation(id);
  const msgs = useMessages(id);
  const patch = usePatchConversation(id);
  const leave = useLeaveConversation(id);
  const block = useBlock();
  const [rename, setRename] = useState<string | null>(null);
  const c = conv.data;
  const group = !!c && c.kind !== 'direct';
  const admin = !!c && c.myRole !== 'member';

  const shared = useMemo(() => {
    const all = flattenPages(msgs.data).filter((m) => !m.deletedAt);
    return {
      photos: all.flatMap((m) => m.photoUrls).slice(0, 9),
      cards: all.filter((m) => m.share).length,
    };
  }, [msgs.data]);

  if (!c)
    return (
      <FrostPage scene="chat" fallback="/share">
        {conv.isError ? (
          <ErrorState error={conv.error} onRetry={() => void conv.refetch()} title="Couldn't load this chat" />
        ) : (
          <View style={{ alignItems: 'center', gap: 14, paddingTop: 12 }} accessibilityLabel="Loading chat details">
            <Skeleton width={96} height={96} radius={48} />
            <Skeleton width={180} height={22} />
            <Skeleton width={120} height={14} />
            <Skeleton height={160} radius={24} style={{ marginTop: 18 }} />
          </View>
        )}
      </FrostPage>
    );

  const fail = (e: unknown) => Alert.alert('Something went wrong', errorMessage(e));
  const line = group
    ? `${c.memberCount} people`
    : (presenceLine(c.presence, me.units, true) ?? `@${c.other?.handle ?? ''}`);

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('chat') }}>
      <Canvas scene="chat" live={!!c.presence?.live} />
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 70,
          paddingHorizontal: 16,
          paddingBottom: insets.bottom + 40,
          gap: 16,
        }}
      >
        <Enter>
          <View style={{ alignItems: 'center', gap: 8 }}>
            <PresenceAvatar
              name={c.title}
              url={c.avatarUrl}
              size={96}
              presence={c.presence}
              group={group ? c.members : undefined}
            />
            {rename !== null ? (
              <View style={{ flexDirection: 'row', gap: 8, alignSelf: 'stretch' }}>
                <TextInput
                  value={rename}
                  onChangeText={setRename}
                  autoFocus
                  maxLength={60}
                  accessibilityLabel="Group name"
                  style={[styles.input, { flex: 1, fontFamily: t.font.family.regular }]}
                />
                <NeuButton
                  label="Save"
                  onPress={() => {
                    if (rename.trim()) patch.mutate({ title: rename.trim() }, { onError: fail });
                    setRename(null);
                  }}
                />
              </View>
            ) : (
              <Text
                accessibilityRole="header"
                style={{
                  textAlign: 'center',
                  fontSize: 26,
                  lineHeight: 32,
                  letterSpacing: -0.5,
                  fontFamily: t.font.family.serif,
                  color: CHAT.ink,
                }}
              >
                {c.title}
              </Text>
            )}
            <Text
              style={{
                fontFamily: t.font.family.meta,
                fontSize: 13,
                lineHeight: 17,
                color: c.presence?.live ? CHAT.ink2 : CHAT.ink3,
              }}
            >
              {line}
            </Text>
          </View>
        </Enter>

        <Enter index={1}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {c.other ? (
              <NeuButton
                label="Profile"
                icon="user"
                onPress={() => router.push(`/users/${c.other!.handle}`)}
                style={{ flex: 1 }}
              />
            ) : null}
            {group && admin ? (
              <NeuButton
                label="Add people"
                icon="userPlus"
                onPress={() => router.push(`/share/new?add=${id}`)}
                style={{ flex: 1 }}
              />
            ) : null}
            {group && admin && rename === null ? (
              <NeuButton
                label="Rename"
                icon="edit"
                onPress={() => setRename(c.title)}
                style={{ flex: 1 }}
              />
            ) : null}
          </View>
        </Enter>

        <Enter index={2}>
          <GlassCard radius={26} style={{ paddingVertical: 6 }}>
            <ToggleLine
              label="Pin to the top"
              sub="Up to 3 chats"
              value={c.pinned}
              onChange={(v) => patch.mutate({ pinned: v }, { onError: fail })}
            />
            <View style={styles.rule} />
            <ToggleLine
              label="Mute"
              sub="No notifications from this chat"
              value={c.muted}
              onChange={(v) => patch.mutate({ muted: v }, { onError: fail })}
            />
          </GlassCard>
        </Enter>

        {shared.photos.length ? (
          <View style={{ gap: 10 }}>
            <SectionLabel
              title="Shared here"
              right={
                shared.cards
                  ? `${shared.cards} ${shared.cards === 1 ? 'card' : 'cards'}`
                  : undefined
              }
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {shared.photos.map((u) => (
                <Image
                  key={u}
                  source={{ uri: u }}
                  style={{ width: '32%', aspectRatio: 1, borderRadius: 16 }}
                  contentFit="cover"
                  accessible={false}
                />
              ))}
            </View>
          </View>
        ) : null}

        {group ? (
          <View style={{ gap: 10 }}>
            <SectionLabel title="People" right={String(c.memberCount)} />
            <GlassCard radius={26} blur={false} style={{ paddingVertical: 4 }}>
              {c.allMembers.map((m, i) => (
                <View key={m.id} style={[styles.member, i ? styles.rule2 : null]}>
                  <Avatar name={m.displayName} url={m.avatarUrl} size={40} />
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      fontFamily: t.font.family.medium,
                      fontSize: 15.5,
                      color: CHAT.ink,
                    }}
                  >
                    {m.id === me.id ? 'You' : m.displayName}
                  </Text>
                  {m.role !== 'member' ? (
                    <Text
                      style={{
                        fontFamily: t.font.family.meta,
                        fontSize: 13,
                        lineHeight: 17,
                        color: CHAT.ink4,
                      }}
                    >
                      {m.role.charAt(0).toUpperCase() + m.role.slice(1)}
                    </Text>
                  ) : null}
                </View>
              ))}
            </GlassCard>
          </View>
        ) : null}

        <Enter index={3}>
          <View style={{ gap: 10 }}>
            <NeuButton
              label="Archive chat"
              icon="bookmark"
              onPress={() =>
                patch.mutate(
                  { archived: true },
                  { onSuccess: () => router.navigate('/share'), onError: fail },
                )
              }
            />
            {group ? (
              <NeuButton
                accessibilityLabel="Leave group"
                onPress={() =>
                  Alert.alert('Leave this group?', "You won't get its messages any more.", [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Leave',
                      style: 'destructive',
                      onPress: () =>
                        leave.mutate(undefined, {
                          onSuccess: () => router.navigate('/share'),
                          onError: fail,
                        }),
                    },
                  ])
                }
              >
                {/* The one destructive action sits last and reads in red, with its icon and words. */}
                <Icon name="logout" size={17} color={t.colors.danger} />
                <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: t.colors.danger }}>
                  Leave group
                </Text>
              </NeuButton>
            ) : c.other ? (
              <NeuButton
                accessibilityLabel={`Block ${c.other.displayName.split(' ')[0]}`}
                onPress={() =>
                  Alert.alert(
                    `Block ${c.other!.displayName}?`,
                    "They won't be able to message you or see your posts. They aren't told.",
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Block',
                        style: 'destructive',
                        onPress: () =>
                          block.mutate(c.other!.id, {
                            onSuccess: () => router.navigate('/share'),
                            onError: fail,
                          }),
                      },
                    ],
                  )
                }
              >
                <Icon name="shield" size={17} color={t.colors.danger} />
                <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: t.colors.danger }}>
                  Block {c.other.displayName.split(' ')[0]}
                </Text>
              </NeuButton>
            ) : null}
          </View>
        </Enter>
        <Text
          style={{
            textAlign: 'center',
            marginHorizontal: 20,
            fontFamily: t.font.family.regular,
            fontSize: 13,
            lineHeight: 18,
            color: CHAT.ink4,
          }}
        >
          Chats are encrypted on the way and on our servers. The FitCraft assistant never reads
          them.
        </Text>
      </ScrollView>
      <View style={{ position: 'absolute', left: 14, top: insets.top + 10 }}>
        <LiquidButton
          size={44}
          icon="chevronLeft"
          accessibilityLabel="Back"
          onPress={() => router.back()}
        />
      </View>
    </View>
  );
}

function ToggleLine({
  label,
  sub,
  value,
  onChange,
}: {
  label: string;
  sub: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 18,
        paddingVertical: 12,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text
          style={{
            fontFamily: t.font.family.medium,
            fontSize: 16,
            lineHeight: 21,
            color: CHAT.ink,
          }}
        >
          {label}
        </Text>
        <Text
          style={{
            fontFamily: t.font.family.regular,
            fontSize: 13,
            lineHeight: 18,
            color: CHAT.ink3,
          }}
        >
          {sub}
        </Text>
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: '#6AA6FF', false: '#2A2D33' }}
        thumbColor="#F4F8FC"
        {...({ activeThumbColor: '#F4F8FC' } as object)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    height: 48,
    borderRadius: 24,
    paddingHorizontal: 18,
    color: '#F4F8FC',
    fontSize: 16,
    backgroundColor: '#0B111B',
    boxShadow: 'inset 3px 3px 8px rgba(0,0,0,0.55), inset -2px -2px 6px rgba(255,255,255,0.035)',
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  rule2: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.10)' },
  member: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
});
