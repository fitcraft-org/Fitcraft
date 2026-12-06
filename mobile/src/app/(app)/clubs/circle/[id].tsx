import type { CircleCheckin, CircleDetail, CircleRequest } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, PageSkeleton } from '@/components/challenges/Parts';
import { Field } from '@/components/clubs/Field';
import { Group, SizeMeter, Tag, clubStyles } from '@/components/clubs/Parts';
import { CARD_HAIRLINE, CardChip, CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, ErrorState, Text } from '@/components/ui';
import {
  useCheerCheckin,
  useCircle,
  useCircleCheckin,
  useCloseCircle,
  useDecideRequest,
  useLeaveCircle,
  useRemoveCircleMember,
  useRequestCircle,
  useWithdrawRequest,
} from '@/features/clubs/queries';
import { errorMessage } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { useNow } from '@/lib/useNow';

const web = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

/** Organiser: approve or decline each request. */
function Requests({ circle, requests }: { circle: CircleDetail; requests: CircleRequest[] }) {
  const decide = useDecideRequest(circle.id);
  const now = useNow(60_000);
  return (
    <Group title="Requests to review" right={String(requests.length)}>
      {requests.map((r, i) => {
        const busy = decide.isPending && decide.variables?.userId === r.user.id;
        const act = (approve: boolean) => decide.mutate({ userId: r.user.id, approve }, { onError: (e) => Alert.alert('Couldn’t update the request', errorMessage(e)) });
        return (
          <View key={r.user.id} style={[clubStyles.row, { alignItems: 'flex-start' }, i ? clubStyles.rule : null]}>
            <Avatar name={r.user.displayName} url={r.user.avatarUrl} size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text numberOfLines={1} style={[clubStyles.title, { flexShrink: 1 }]}>
                  {r.user.displayName}
                </Text>
                {r.sample ? <Tag label="Sample" /> : null}
              </View>
              {r.note ? <Text style={[clubStyles.body, { fontSize: 14, lineHeight: 20, color: INK.body }]}>“{r.note}”</Text> : null}
              <Text style={clubStyles.small}>Asked {formatRelative(r.at, new Date(now))}</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                <NeuButton label="Decline" height={44} accessibilityLabel={`Decline ${r.user.displayName}`} disabled={busy || circle.isFull} onPress={() => act(false)} style={{ flex: 1 }} />
                <NeuButton label={busy ? 'Saving…' : 'Approve'} icon="check" height={44} accessibilityLabel={`Approve ${r.user.displayName}`} disabled={busy || circle.isFull} onPress={() => act(true)} style={{ flex: 1 }} />
              </View>
            </View>
          </View>
        );
      })}
    </Group>
  );
}

function CheckinRow({ c, circleId, first, now }: { c: CircleCheckin; circleId: string; first: boolean; now: number }) {
  const cheer = useCheerCheckin(circleId);
  return (
    <View style={[clubStyles.row, { alignItems: 'flex-start' }, first ? null : clubStyles.rule]}>
      <Avatar name={c.user.displayName} url={c.user.avatarUrl} size={40} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: INK.hi }}>
          {c.mine ? 'You' : c.user.displayName}
          <Text style={clubStyles.small}>
            {'  '}
            {formatRelative(c.at, new Date(now))}
            {c.minutes ? ` · ${c.minutes} min` : ''}
          </Text>
        </Text>
        <Text style={[clubStyles.body, { color: INK.body }]}>{c.body}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={c.mine ? `${c.cheers} cheers` : c.cheeredByMe ? 'Remove cheer' : 'Cheer'}
        disabled={c.mine}
        onPress={() => cheer.mutate({ checkinId: c.id, on: !c.cheeredByMe })}
        accessibilityState={{ selected: c.cheeredByMe, disabled: c.mine }}
        style={{ alignItems: 'center', justifyContent: 'center', gap: 2, minWidth: 44, minHeight: 44, marginRight: -8 }}
      >
        <Icon name="confetti" size={20} color={c.cheeredByMe ? TONE.social.ink : INK.muted} filled={c.cheeredByMe} />
        <Text style={[clubStyles.meta, { color: c.cheeredByMe ? INK.body : INK.muted, fontVariant: ['tabular-nums'] }]}>{c.cheers || ''}</Text>
      </Pressable>
    </View>
  );
}

/** Inside a Circle: chat, a quick private check-in, the check-ins and the members. */
function Inside({ circle }: { circle: CircleDetail }) {
  const router = useRouter();
  const post = useCircleCheckin(circle.id);
  const remove = useRemoveCircleMember(circle.id);
  const now = useNow(60_000);
  const [text, setText] = useState('');
  const organiser = circle.myStatus === 'organiser';
  return (
    <View style={{ gap: 32 }}>
      {circle.conversationId ? (
        <NeuButton label="Open the Circle chat" icon="chat" wellIcon height={56} onPress={() => router.push({ pathname: '/share/[id]', params: { id: circle.conversationId! } })} />
      ) : null}

      {organiser && circle.requests?.length ? <Requests circle={circle} requests={circle.requests} /> : null}

      <View style={{ gap: 14 }}>
        <SectionLabel title="Private check-ins" style={{ marginHorizontal: 2 }} />
        <SoftWell radius={22} style={styles.composer}>
          <TextInput
            value={text}
            onChangeText={(v) => setText(v.slice(0, 280))}
            placeholder="How did today go?"
            placeholderTextColor={INK.subtle}
            multiline
            accessibilityLabel="Your check-in"
            style={[styles.input, web]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={post.isPending ? 'Posting check-in' : 'Post check-in'}
            accessibilityState={{ disabled: !text.trim() || post.isPending }}
            disabled={!text.trim() || post.isPending}
            onPress={() => post.mutate({ body: text.trim() }, { onSuccess: () => setText(''), onError: (e) => Alert.alert('Couldn’t post', errorMessage(e)) })}
            style={{ opacity: text.trim() && !post.isPending ? 1 : 0.4 }}
          >
            <SoftRaised radius={22} style={styles.send}>
              <Icon name="send" size={18} color={TONE.action.ink} />
            </SoftRaised>
          </Pressable>
        </SoftWell>
        <Text style={[clubStyles.small, { paddingHorizontal: 2 }]}>Only this Circle sees these. They never go on the public feed.</Text>
        {circle.checkins?.length ? (
          <View>
            {circle.checkins.map((c, i) => (
              <CheckinRow key={c.id} c={c} circleId={circle.id} first={i === 0} now={now} />
            ))}
          </View>
        ) : (
          <Text style={[clubStyles.note, { fontSize: 14, lineHeight: 20, paddingVertical: 8 }]}>No check-ins yet. Yours can be the first.</Text>
        )}
      </View>

      {circle.members?.length ? (
        <Group title="Members" right={`${circle.memberCount}/${circle.capacity}`}>
          {circle.members.map((m, i) => (
            <Pressable
              key={m.id}
              accessibilityRole="button"
              accessibilityLabel={m.displayName}
              onPress={() =>
                organiser && m.id !== circle.organiser.id
                  ? Alert.alert(m.displayName, undefined, [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'View profile', onPress: () => router.push(`/users/${m.handle}`) },
                      { text: 'Remove from Circle', style: 'destructive', onPress: () => remove.mutate(m.id, { onError: (e) => Alert.alert('Couldn’t remove', errorMessage(e)) }) },
                    ])
                  : router.push(`/users/${m.handle}`)
              }
              style={({ pressed }) => [clubStyles.row, { minHeight: 64 }, i ? clubStyles.rule : null, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Avatar name={m.displayName} url={m.avatarUrl} size={40} />
              <Text numberOfLines={1} style={[clubStyles.title, { flex: 1 }]}>
                {m.displayName}
              </Text>
              {m.id === circle.organiser.id ? <Text style={clubStyles.meta}>Organiser</Text> : null}
            </Pressable>
          ))}
        </Group>
      ) : null}
    </View>
  );
}

/**
 * A Circle (slides 1–2): invite-only, 10–20 members. Outside you see its
 * purpose and size and can ask to join; then "Pending approval"; once
 * approved, the Circle opens. A declined request leaves it private.
 */
export default function CircleScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useCircle(id);
  const request = useRequestCircle(id);
  const withdraw = useWithdrawRequest(id);
  const leave = useLeaveCircle(id);
  const close = useCloseCircle(id);
  const now = useNow(60_000);
  const [note, setNote] = useState('');
  const c = q.data;

  if (!c) {
    return (
      <FrostPage scene="clubs" title="Circle" titleIcon="handshake" fallback="/clubs">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't open this Circle" /> : <PageSkeleton hero={240} />}
      </FrostPage>
    );
  }

  const inside = c.myStatus === 'member' || c.myStatus === 'organiser';
  const options = () =>
    Alert.alert(c.name, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open the club', onPress: () => router.push({ pathname: '/clubs/[slug]', params: { slug: c.club.slug } }) },
      c.myStatus === 'organiser'
        ? { text: 'Close this Circle', style: 'destructive', onPress: () => close.mutate(undefined, { onSuccess: () => router.back(), onError: (e) => Alert.alert('Couldn’t close', errorMessage(e)) }) }
        : { text: 'Leave this Circle', style: 'destructive', onPress: () => leave.mutate(undefined, { onSuccess: () => router.back(), onError: (e) => Alert.alert('Couldn’t leave', errorMessage(e)) }) },
    ]);

  return (
    <FrostPage
      scene="clubs"
      title="Circle"
      titleIcon="handshake"
      fallback="/clubs"
      keyboard
      contentStyle={{ gap: 32 }}
      onRefresh={() => q.refetch()}
      right={inside ? <LiquidButton size={44} icon="more" accessibilityLabel="Circle options" onPress={options} /> : undefined}
    >
      <Enter>
        <GlassCard radius={32} tone="social" level="hero" style={{ padding: 22, gap: 16 }}>
          <CardHeader size="lg" header icon="handshake" tone="social" title={c.name} titleLines={2} meta={`${c.sample ? 'Sample · ' : ''}Invite-only Circle`} metaIcon="lock" />
          <Text style={[clubStyles.body, { color: INK.body }]}>{c.purpose}</Text>
          {c.myStatus === 'organiser' || c.myStatus === 'member' || c.myStatus === 'pending' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {c.myStatus === 'organiser' ? <CardChip label="You organise this" icon="award" tone="social" /> : c.myStatus === 'member' ? <CardChip label="You’re a member" icon="check" tone="reward" /> : <CardChip label="Request pending" icon="clock" />}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar name={c.organiser.displayName} url={c.organiser.avatarUrl} size={36} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={[clubStyles.small, { fontSize: 14, lineHeight: 19, color: INK.muted }]}>
                Organised by <Text style={{ fontFamily: font.family.semibold, fontSize: 14, color: INK.hi }}>{c.organiser.displayName}</Text>
              </Text>
              <Text numberOfLines={1} style={clubStyles.small}>
                In {c.club.name}
              </Text>
            </View>
          </View>
          <View style={{ paddingTop: 16, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
            <SizeMeter count={c.memberCount} capacity={c.capacity} />
          </View>
        </GlassCard>
      </Enter>

      {inside ? (
        <Enter index={1}>
          <Inside circle={c} />
        </Enter>
      ) : c.myStatus === 'pending' ? (
        <Enter index={1} style={{ gap: 14 }}>
          <SectionLabel title="Pending approval" style={{ marginHorizontal: 2 }} />
          <Text style={[clubStyles.body, { color: INK.body, marginHorizontal: 2 }]}>
            {c.organiser.displayName} will approve or decline your request{c.requestedAt ? ` (sent ${formatRelative(c.requestedAt, new Date(now))})` : ''}. The Circle opens for you once you’re approved.
          </Text>
          {c.sample ? <Text style={[clubStyles.small, { marginHorizontal: 2 }]}>Sample Circle: requests are approved automatically after about 30 seconds.</Text> : null}
          <NeuButton label={withdraw.isPending ? 'Withdrawing…' : 'Withdraw my request'} height={50} disabled={withdraw.isPending} onPress={() => withdraw.mutate(undefined, { onError: (e) => Alert.alert('Couldn’t withdraw', errorMessage(e)) })} />
        </Enter>
      ) : c.myStatus === 'declined' ? (
        <Enter index={1} style={{ gap: 14 }}>
          <View style={styles.notice}>
            <Icon name="lock" size={16} color={INK.muted} />
            <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 20, color: INK.muted }]}>This Circle stays private. Your request wasn’t approved; you can still join the club’s discussion and other Circles.</Text>
          </View>
          <NeuButton label="Open the club" icon="users" height={50} onPress={() => router.push({ pathname: '/clubs/[slug]', params: { slug: c.club.slug } })} />
        </Enter>
      ) : c.isFull ? (
        <Enter index={1} style={{ gap: 14 }}>
          <View style={styles.notice}>
            <Icon name="users" size={16} color={INK.muted} />
            <Text style={[clubStyles.small, { flex: 1, fontSize: 14, lineHeight: 20, color: INK.muted }]}>This Circle is full. Requests open again if someone leaves.</Text>
          </View>
          <NeuButton label="Open the club" icon="users" height={50} onPress={() => router.push({ pathname: '/clubs/[slug]', params: { slug: c.club.slug } })} />
        </Enter>
      ) : (
        <Enter index={1} style={{ gap: 14 }}>
          <SectionLabel title="Ask to join" style={{ marginHorizontal: 2 }} />
          <Text style={[clubStyles.body, { color: INK.body, marginHorizontal: 2 }]}>Inside: private check-ins, a group chat and peer support. The organiser approves each request.</Text>
          <Field label="A note for the organiser" value={note} onChange={setNote} placeholder="Optional: why you’d like to join" multiline max={200} />
          <NeuButton
            label={request.isPending ? 'Sending…' : 'Request to join'}
            icon="userPlus"
            wellIcon
            height={56}
            disabled={request.isPending}
            onPress={() => request.mutate(note.trim() || undefined, { onSuccess: () => setNote(''), onError: (e) => Alert.alert('Couldn’t send the request', errorMessage(e)) })}
          />
        </Enter>
      )}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 2 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingLeft: 16, paddingRight: 6, paddingVertical: 6 },
  input: { position: 'relative', zIndex: 1, flex: 1, minHeight: 44, maxHeight: 120, paddingTop: 11, fontFamily: font.family.regular, fontSize: 16, lineHeight: 22, color: INK.hi },
  send: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
