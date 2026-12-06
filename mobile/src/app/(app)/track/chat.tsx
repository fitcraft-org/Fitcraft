import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, StyleSheet, TextInput, View, type TextStyle } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK, Section } from '@/components/activity/Parts';
import { AssistantOrb } from '@/components/assistant/AssistantOrb';
import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { Button, Enter, ErrorState, PressableScale, Sheet, Skeleton, Text, TextField } from '@/components/ui';
import { Hairline, Tag, Well, useVaultType } from '@/components/vault/VaultUi';
import {
  useActionDecision,
  useConversation,
  useConversationId,
  useCreateConversation,
  useDeleteConversation,
  useSendMessage,
  type AiMessage,
  type AiPendingAction,
} from '@/features/ai/chat';
import { useInsight } from '@/features/intelligence/queries';
import { useMeData } from '@/features/me/queries';
import { useAiStatus } from '@/features/track/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** Removes the browser focus ring on web; the composer pill draws its own edge. */
const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

const FEATURES: { icon: 'track' | 'dumbbell' | 'edit' | 'shield'; title: string; body: string }[] = [
  { icon: 'track', title: 'Explain your day', body: 'Food, water and activity in plain language — and what’s missing.' },
  { icon: 'dumbbell', title: 'Pick a session that fits', body: 'Matched to your time, experience and equipment.' },
  { icon: 'edit', title: 'Help log meals', body: 'Suggests entries from the food database. You confirm before anything is saved.' },
  { icon: 'shield', title: 'Knows its limits', body: 'General wellness only. Medical questions go to a qualified expert.' },
];

function BasedOn({ items }: { items: string[] }) {
  const type = useVaultType();
  if (!items.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', maxWidth: '88%' }} accessible accessibilityLabel={`Based on: ${items.join(', ')}`}>
      <Text style={type.meta}>Based on:</Text>
      {items.map((i) => (
        <Tag key={i} label={i} />
      ))}
    </View>
  );
}

function Bubble({ m }: { m: Pick<AiMessage, 'role' | 'text' | 'basedOn'> }) {
  const t = useTheme();
  const mine = m.role === 'user';
  return (
    <Animated.View entering={FadeInUp.duration(260)} style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 6 }}>
      {!mine ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} importantForAccessibility="no-hide-descendants">
          <Icon name="sparkle" size={13} color={TONE.calm.ink} />
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 13, lineHeight: 17, color: INK.meta }}>FitCraft AI</Text>
        </View>
      ) : null}
      <View style={[styles.bubble, mine ? { backgroundColor: t.colors.inverse, borderBottomRightRadius: 6 } : { backgroundColor: 'rgba(255,255,255,0.06)', borderBottomLeftRadius: 6 }]}>
        <Text style={{ fontFamily: t.font.family.regular, color: mine ? t.colors.onInverse : INK.title, fontSize: 16, lineHeight: 23 }} accessibilityLabel={`${mine ? 'You' : 'FitCraft AI'}: ${m.text}`}>
          {m.text}
        </Text>
      </View>
      {!mine ? <BasedOn items={m.basedOn} /> : null}
    </Animated.View>
  );
}

function ActionCard({ action, onConfirm, onEdit, onDismiss, busy }: { action: AiPendingAction; onConfirm: () => void; onEdit: () => void; onDismiss: () => void; busy: boolean }) {
  const type = useVaultType();
  return (
    <GlassCard tone="calm" radius={26} style={{ padding: 18, gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <Well icon="sparkle" tone="calm" size={42} />
        <View style={{ flex: 1, gap: 2 }}>
          {/* The lavender well says "from the AI"; the words stay neutral. */}
          <Text style={[type.label, { color: INK.muted }]}>Suggestion</Text>
          <Text style={type.rowTitle}>{action.title}</Text>
        </View>
      </View>
      {action.summary ? <Text style={type.body}>{action.summary}</Text> : null}
      <Text style={type.meta}>Suggested by the AI. Nothing changes unless you confirm.</Text>
      <Button label={busy ? 'Confirming…' : 'Confirm'} icon="check" loading={busy} onPress={onConfirm} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <NeuButton label="Edit" icon="edit" height={44} disabled={busy} onPress={onEdit} style={{ flex: 1 }} />
        <NeuButton label="Dismiss" icon="close" height={44} disabled={busy} onPress={onDismiss} style={{ flex: 1 }} />
      </View>
    </GlassCard>
  );
}

/** The assistant's animated orb, as on the floating button. */
function AiMark({ size = 96, energy = 0 }: { size?: number; energy?: number }) {
  return (
    <View style={{ width: size + 24, height: size + 24, alignItems: 'center', justifyContent: 'center' }}>
      <AssistantOrb size={size} energy={energy} />
    </View>
  );
}

/** A quiet line of context above the conversation: an icon and one or two sentences. */
function Notice({ children, orb }: { children: string; orb?: boolean }) {
  const type = useVaultType();
  return (
    <View style={styles.notice}>
      <View style={{ paddingTop: 2 }}>{orb ? <AssistantOrb size={16} halo={false} /> : <Icon name="info" size={14} color={INK.meta} />}</View>
      <Text style={[type.meta, { flex: 1 }]}>{children}</Text>
    </View>
  );
}

export default function Chat() {
  const t = useTheme();
  const type = useVaultType();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const me = useMeData();
  const status = useAiStatus();
  const [conversationId, setConversationId] = useConversationId();
  const conversation = useConversation(conversationId);
  const create = useCreateConversation();
  const remove = useDeleteConversation();
  const chat = useSendMessage(conversationId);
  const decide = useActionDecision(conversationId);
  const { prompt, insightId } = useLocalSearchParams<{ prompt?: string; insightId?: string }>();
  const about = useInsight(insightId);
  const linked = useRef<string | null>(null);
  const [text, setText] = useState(typeof prompt === 'string' ? prompt.slice(0, 2000) : '');
  const [editing, setEditing] = useState<AiPendingAction | null>(null);
  const [editText, setEditText] = useState('');
  const list = useRef<FlatList<AiMessage>>(null);

  const enabled = status.data?.enabled;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  // Opened from an insight: start a conversation about it, so the AI uses the same numbers.
  useEffect(() => {
    if (!enabled || !insightId || linked.current === insightId || create.isPending) return;
    linked.current = insightId;
    create.mutate(insightId, { onSuccess: (c) => setConversationId(c.id) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per insight
  }, [enabled, insightId]);

  // Create a conversation on first use (or when the stored one no longer exists).
  useEffect(() => {
    if (!enabled || conversationId === undefined || create.isPending || insightId) return;
    const missing = conversation.isError && (conversation.error as { status?: number }).status === 404;
    if (conversationId === null || missing) {
      create.mutate(undefined, { onSuccess: (c) => setConversationId(c.id) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- create is stable enough; avoid loops
  }, [enabled, conversationId, conversation.isError]);

  const newConversation = () =>
    Alert.alert('Start a new conversation?', 'The current conversation will be deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Start new',
        onPress: () => {
          const old = conversationId;
          setConversationId(null);
          if (old) remove.mutate(old);
        },
      },
    ]);

  if (status.isLoading) {
    return (
      <FrostPage title="FitCraft AI">
        <View style={{ gap: 18 }} accessibilityLabel="Loading FitCraft AI">
          <Skeleton height={54} radius={16} />
          <Skeleton width="70%" height={64} radius={22} />
          <Skeleton width="55%" height={48} radius={22} style={{ alignSelf: 'flex-end' }} />
          <Skeleton width="80%" height={84} radius={22} />
        </View>
      </FrostPage>
    );
  }
  if (status.isError) {
    return (
      <FrostPage title="FitCraft AI">
        <ErrorState error={status.error} onRetry={() => void status.refetch()} />
      </FrostPage>
    );
  }
  if (!enabled) {
    return (
      <FrostPage title="FitCraft AI" contentStyle={{ gap: 34 }} footer={<Button label="Go back" size="lg" onPress={back} />}>
        <Enter>
          <View style={{ alignItems: 'center', gap: 14, paddingTop: 12 }}>
            <AiMark />
            <Tag label="Not switched on yet" icon="clock" />
            <Text accessibilityRole="header" style={{ textAlign: 'center', fontFamily: t.font.family.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: INK.title }}>
              Your AI companion
            </Text>
            <Text style={[type.body, { textAlign: 'center', maxWidth: 330, fontSize: 16, lineHeight: 24 }]}>
              {status.data?.reason ? `${status.data.reason} ` : ''}Your logs are safe, and everything else in FitCraft works as usual.
            </Text>
          </View>
        </Enter>
        {prompt ? (
          <Enter index={1}>
            <GlassCard tone="calm" radius={26} style={{ padding: 20, gap: 8 }}>
              <Text style={[type.label, { color: INK.muted }]}>You asked</Text>
              <Text style={[type.rowTitle, { fontSize: 17, lineHeight: 24 }]}>“{prompt}”</Text>
              <Text style={type.meta}>The companion will answer questions like this once it&apos;s switched on.</Text>
            </GlassCard>
          </Enter>
        ) : null}
        <Enter index={2}>
          <Section title="What it will do" style={{ gap: 6 }}>
            <View>
              {FEATURES.map((f, i) => (
                <View key={f.title}>
                  {i ? <Hairline inset={56} /> : null}
                  <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center', paddingVertical: 14 }}>
                    <Well icon={f.icon} size={42} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={type.rowTitle}>{f.title}</Text>
                      <Text style={type.meta}>{f.body}</Text>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          </Section>
        </Enter>
      </FrostPage>
    );
  }

  const consented = !!me.consents.ai_context?.granted;
  const messages = conversation.data?.messages ?? [];
  const pending = (conversation.data?.pendingActions ?? []).filter((a) => a.state === 'pending');
  const streamingMessages: AiMessage[] = [
    ...(chat.pendingUserText ? [{ id: 'pending-user', role: 'user' as const, text: chat.pendingUserText, basedOn: [], createdAt: null }] : []),
    ...(chat.reply && chat.reply.text ? [{ id: 'pending-reply', role: 'assistant' as const, text: chat.reply.text, basedOn: chat.reply.basedOn, createdAt: null }] : []),
  ];
  const all = [...messages, ...streamingMessages];
  const quotaLeft = status.data!.limits.chatPerDay - status.data!.usedToday.chat;
  const canSend = !!text.trim() && !!conversationId && quotaLeft > 0;

  const send = () => {
    const v = text.trim();
    if (!v || chat.streaming) return;
    setText('');
    void chat.send(v);
  };

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <Canvas />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <FlatList
          ref={list}
          data={all}
          keyExtractor={(m) => m.id}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: insets.top + 76, paddingBottom: 20, gap: 18 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
          ListHeaderComponent={
            <View style={{ gap: 10 }}>
              {about.data ? <Notice orb>{`About: ${about.data.observation}`}</Notice> : null}
              <Notice>
                {consented
                  ? 'General wellness guidance only — not medical advice. The AI can read your own records because you allowed it, and only suggests changes.'
                  : "General wellness guidance only — not medical advice. You haven't allowed the AI to read your records, so answers are general. Change this in Settings → Privacy and consents."}
              </Notice>
            </View>
          }
          renderItem={({ item }) => <Bubble m={item} />}
          ListEmptyComponent={
            conversation.isLoading || create.isPending ? (
              <View style={{ gap: 16, paddingTop: 12 }} accessibilityLabel="Starting conversation">
                <Skeleton width="70%" height={64} radius={22} />
                <Skeleton width="50%" height={44} radius={22} style={{ alignSelf: 'flex-end' }} />
              </View>
            ) : conversation.isError && (conversation.error as { status?: number }).status !== 404 ? (
              <ErrorState error={conversation.error} onRetry={() => void conversation.refetch()} />
            ) : create.isError ? (
              <ErrorState error={create.error} onRetry={() => create.mutate(undefined, { onSuccess: (c) => setConversationId(c.id) })} />
            ) : (
              <View style={{ alignItems: 'center', gap: 10, paddingTop: 28 }}>
                <AiMark size={72} />
                <Text accessibilityRole="header" style={[type.pageTitle, { textAlign: 'center' }]}>
                  Ask about your day
                </Text>
                <Text style={[type.body, { textAlign: 'center', maxWidth: 300 }]}>Try &quot;How did I do this week?&quot; or &quot;Suggest a 20-minute session&quot;.</Text>
              </View>
            )
          }
          ListFooterComponent={
            <View style={{ gap: 14 }}>
              {chat.streaming && !chat.reply?.text ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessibilityLiveRegion="polite">
                  {/* While the AI works: its sparkles twinkle in turn (lavender, the AI colour); still with Reduce Motion. */}
                  <AnimatedIcon preset="thinking" active size={20} color={TONE.calm.ink} />
                  <Text style={type.meta}>FitCraft AI is thinking…</Text>
                </View>
              ) : null}
              {[...pending, ...(chat.reply?.actions ?? [])].map((a) => (
                <ActionCard
                  key={a.id}
                  action={a}
                  busy={decide.isPending && decide.variables?.actionId === a.id}
                  onConfirm={() => decide.mutate({ actionId: a.id, confirm: true }, { onError: (e) => Alert.alert("Couldn't confirm", errorMessage(e)) })}
                  onDismiss={() => decide.mutate({ actionId: a.id, confirm: false })}
                  onEdit={() => {
                    setEditing(a);
                    setEditText('');
                  }}
                />
              ))}
              {chat.error ? (
                <View style={styles.notice} accessibilityLiveRegion="polite">
                  <View style={{ paddingTop: 2 }}>
                    <Icon name="alert" size={16} color={t.colors.danger} />
                  </View>
                  <Text style={[type.body, { flex: 1 }]}>{chat.error}</Text>
                </View>
              ) : null}
            </View>
          }
        />
        <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: insets.bottom + 8, gap: 6 }}>
          <View style={styles.composer}>
            <TextInput
              accessibilityLabel="Message"
              value={text}
              onChangeText={setText}
              maxLength={2000}
              editable={quotaLeft > 0}
              multiline
              placeholder={quotaLeft > 0 ? 'Ask FitCraft AI…' : 'Message limit reached for today'}
              placeholderTextColor={INK.meta}
              style={[{ flex: 1, color: INK.title, fontFamily: t.font.family.regular, fontSize: 16, maxHeight: 120, paddingVertical: 12 }, noWebOutline]}
            />
            {chat.streaming ? (
              <PressableScale accessibilityRole="button" accessibilityLabel="Stop" onPress={chat.stop} haptic="light" scaleTo={0.9} style={[styles.send, { backgroundColor: 'rgba(255,255,255,0.1)' }]}>
                <Icon name="stop" size={16} color={INK.title} filled />
              </PressableScale>
            ) : (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Send"
                accessibilityState={{ disabled: !canSend }}
                disabled={!canSend}
                onPress={send}
                haptic="light"
                scaleTo={0.9}
                style={[styles.send, { backgroundColor: canSend ? t.colors.inverse : 'rgba(255,255,255,0.06)', opacity: canSend ? 1 : 0.6 }]}
              >
                <Icon name="send" size={18} color={canSend ? t.colors.onInverse : INK.meta} strokeWidth={2.2} />
              </PressableScale>
            )}
          </View>
          <Text style={[type.meta, { textAlign: 'center', fontSize: 13 }]}>{quotaLeft > 0 ? `${quotaLeft} messages left today` : "You've reached today's message limit."}</Text>
        </View>
      </KeyboardAvoidingView>

      <LinearGradient pointerEvents="none" colors={[canvasFade('base', 0.97), canvasFade('base', 0.82), canvasFade('base', 0)]} locations={[0, 0.55, 1]} style={[styles.fade, { height: insets.top + 96 }]} />
      <View style={[styles.top, { top: insets.top + 10 }]}>
        <LiquidButton icon="chevronLeft" accessibilityLabel="Back" onPress={back} />
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          <LiquidGlass radius={22} style={styles.pill}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              FitCraft AI
            </Text>
          </LiquidGlass>
        </View>
        <LiquidButton icon="plus" accessibilityLabel="New conversation" onPress={newConversation} />
      </View>

      <Sheet visible={!!editing} onClose={() => setEditing(null)} title="Change this suggestion">
        <View style={{ gap: 14 }}>
          <Text style={type.body}>
            {editing?.title}
            {editing?.summary ? ` — ${editing.summary}` : ''}
          </Text>
          <TextField label="What should be different?" value={editText} onChangeText={setEditText} multiline maxLength={500} />
          <Text style={type.meta}>This dismisses the current suggestion and asks the AI for a new one with your changes.</Text>
          <Button
            label="Ask for a new suggestion"
            disabled={!editText.trim()}
            onPress={() => {
              const a = editing;
              setEditing(null);
              if (!a) return;
              decide.mutate({ actionId: a.id, confirm: false });
              void chat.send(`Please change your suggestion "${a.title}": ${editText.trim()}`);
            }}
          />
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { maxWidth: '86%', paddingHorizontal: 16, paddingVertical: 11, borderRadius: 22 },
  notice: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, borderRadius: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.06)', paddingLeft: 18, paddingRight: 6, paddingVertical: 6, minHeight: 56 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  fade: { position: 'absolute', top: 0, left: 0, right: 0 },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
});
