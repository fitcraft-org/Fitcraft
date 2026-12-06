import type { UserSummary } from '@fitcraft/shared';
import { GROUP_MAX_MEMBERS } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Canvas, canvasBase } from '@/components/frost/Canvas';
import { LiquidButton } from '@/components/frost/Liquid';
import { VitalFill } from '@/components/frost/Materials';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { CHAT } from '@/components/share/ChatParts';
import { Avatar, Enter, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { useAddMembers, useConversation, useCreateConversation } from '@/features/share/queries';
import { useConnections } from '@/features/social/network';
import { flattenPages, useUserSearch } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** People rows while the list loads: a face and two lines each, as the rows below draw them. */
function PeopleSkeleton() {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading people" style={{ gap: 4 }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={[styles.row, { gap: 12 }]}>
          <Skeleton width={46} height={46} radius={23} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width={i % 2 ? '44%' : '58%'} height={15} />
            <Skeleton width="30%" height={13} />
          </View>
        </View>
      ))}
    </SkeletonOut>
  );
}

/** Start a chat: one person opens a direct chat, two or more make a group. Also adds people to a group (`?add=<id>`). */
export default function NewChat() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { add } = useLocalSearchParams<{ add?: string }>();
  const me = useMeData();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<UserSummary[]>([]);
  const [name, setName] = useState('');
  const following = useConnections(me.id, 'following');
  const search = useUserSearch(q);
  const create = useCreateConversation();
  const target = useConversation(add ?? '');
  const addMembers = useAddMembers(add ?? '');

  const already = useMemo(
    () => new Set(target.data?.allMembers.map((m) => m.id) ?? []),
    [target.data],
  );
  const searching = q.trim().length >= 2;
  // Nothing to show yet because it's still coming (not because there's no one): rows in the shape of people.
  const loading = searching ? search.isLoading : following.isLoading;
  const people = useMemo(() => {
    const list: UserSummary[] =
      q.trim().length >= 2 ? (search.data ?? []) : flattenPages(following.data);
    return list.filter((p) => p.id !== me.id && !already.has(p.id));
  }, [q, search.data, following.data, me.id, already]);

  const toggle = (u: UserSummary) =>
    setPicked((p) =>
      p.some((x) => x.id === u.id)
        ? p.filter((x) => x.id !== u.id)
        : p.length >= GROUP_MAX_MEMBERS - 1
          ? p
          : [...p, u],
    );

  const first = (u: UserSummary) => u.displayName.split(' ')[0];
  const isGroup = !add && picked.length > 1;
  const busy = create.isPending || addMembers.isPending;
  const action = add
    ? `Add ${picked.length || ''}`.trim()
    : isGroup
      ? 'Create group'
      : picked.length
        ? `Message ${first(picked[0]!)}`
        : 'Choose someone';

  const go = () => {
    if (!picked.length) return;
    const fail = (e: unknown) => Alert.alert("Couldn't do that", errorMessage(e));
    if (add)
      return addMembers.mutate(
        picked.map((p) => p.id),
        { onSuccess: () => router.back(), onError: fail },
      );
    if (picked.length === 1)
      return create.mutate(
        { kind: 'direct', userId: picked[0]!.id },
        { onSuccess: (c) => router.replace(`/share/${c.id}`), onError: fail },
      );
    const title = name.trim() || [first(me), ...picked.slice(0, 3).map(first)].join(', ');
    create.mutate(
      { kind: 'group', title: title.slice(0, 60), memberIds: picked.map((p) => p.id) },
      { onSuccess: (c) => router.replace(`/share/${c.id}`), onError: fail },
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('chat') }}>
      <Canvas scene="chat" />
      <View style={[styles.head, { paddingTop: insets.top + 12 }]}>
        <Text
          accessibilityRole="header"
          style={{
            flex: 1,
            fontSize: 26,
            lineHeight: 32,
            letterSpacing: -0.5,
            fontFamily: t.font.family.serif,
            color: CHAT.ink,
          }}
        >
          {add ? 'Add people' : 'New message'}
        </Text>
        <LiquidButton
          size={44}
          icon="close"
          accessibilityLabel="Close"
          onPress={() => router.back()}
        />
      </View>

      <Enter style={{ paddingHorizontal: 16, gap: 12 }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search people"
          placeholderTextColor="#7D8A9C"
          accessibilityLabel="Search people"
          autoCorrect={false}
          style={[styles.input, { fontFamily: t.font.family.regular }]}
        />
        {picked.length ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {picked.map((p) => (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${p.displayName}`}
                onPress={() => toggle(p)}
                style={styles.chip}
              >
                <Avatar name={p.displayName} url={p.avatarUrl} size={24} />
                <Text style={{ fontFamily: t.font.family.medium, fontSize: 14, color: CHAT.ink }}>
                  {first(p)}
                </Text>
                <Icon name="close" size={13} color={CHAT.ink3} />
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        {isGroup ? (
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Group name (optional)"
            placeholderTextColor="#7D8A9C"
            maxLength={60}
            accessibilityLabel="Group name"
            style={[styles.input, { fontFamily: t.font.family.regular }]}
          />
        ) : null}
        <SectionLabel title={q.trim().length >= 2 ? 'People' : 'People you follow'} />
      </Enter>

      <FlatList
        data={people}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: insets.bottom + 110 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          loading ? (
            <PeopleSkeleton />
          ) : (
            <Text
              style={{
                padding: 24,
                textAlign: 'center',
                fontFamily: t.font.family.regular,
                fontSize: 14.5,
                lineHeight: 21,
                color: CHAT.ink3,
              }}
            >
              {searching ? 'No one found by that name.' : 'Follow people to message them quickly, or search by name.'}
            </Text>
          )
        }
        renderItem={({ item }) => {
          const on = picked.some((x) => x.id === item.id);
          return (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={item.displayName}
              onPress={() => toggle(item)}
              style={[styles.row, on ? { backgroundColor: 'rgba(255,255,255,0.06)' } : null]}
            >
              <Avatar name={item.displayName} url={item.avatarUrl} size={46} />
              <View style={{ flex: 1 }}>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: t.font.family.medium,
                    fontSize: 16,
                    lineHeight: 21,
                    color: CHAT.ink,
                  }}
                >
                  {item.displayName}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: t.font.family.meta,
                    fontSize: 13,
                    lineHeight: 17,
                    color: CHAT.ink4,
                  }}
                >
                  @{item.handle}
                </Text>
              </View>
              <View style={[styles.check, on ? styles.checkOn : null]}>
                {on ? <Icon name="check" size={14} color="#06121F" /> : null}
              </View>
            </Pressable>
          );
        }}
      />

      <View style={[styles.foot, { paddingBottom: insets.bottom + 12 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !picked.length || busy }}
          disabled={!picked.length || busy}
          onPress={go}
          style={{ opacity: picked.length ? 1 : 0.45 }}
        >
          <VitalFill
            radius={27}
            style={{
              height: 54,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 9,
            }}
          >
            <Icon name={isGroup ? 'users' : add ? 'userPlus' : 'chat'} size={18} color="#06121F" />
            <Text style={{ fontFamily: t.font.family.semibold, fontSize: 16, color: '#06121F' }}>
              {busy ? 'One moment…' : action}
            </Text>
          </VitalFill>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 14 },
  input: {
    height: 48,
    borderRadius: 24,
    paddingHorizontal: 18,
    color: '#F4F8FC',
    fontSize: 16,
    backgroundColor: '#0B111B',
    boxShadow: 'inset 3px 3px 8px rgba(0,0,0,0.55), inset -2px -2px 6px rgba(255,255,255,0.035)',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 36,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 20,
    minHeight: 64,
  },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: '#8DBBFF', borderColor: '#8DBBFF' },
  foot: { position: 'absolute', left: 16, right: 16, bottom: 0 },
});
