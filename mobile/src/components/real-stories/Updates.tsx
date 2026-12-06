import type { LifeStoryUpdate, Visibility } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { InlineMessage, Text } from '@/components/ui';
import { useAddLifeStoryUpdate, useDeleteLifeStoryUpdate } from '@/features/life-stories/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

import { Field } from './Composer';
import { HairlineList, storyDate } from './Parts';

const TITLE_MAX = 80;
const BODY_MIN = 20;
const BODY_MAX = 2000;

/** The same honesty line the composer gives, for a shorter piece. */
export const UPDATE_HONESTY = "Share what happened to you, not health advice for others. Words about cures, stopping medication, detoxes or losing weight fast send it to our team first.";

/**
 * "Add an update": a short chapter for a published story, like "6 months
 * later". A sheet that rises above the keyboard. Everyone stories are read by
 * our team first; the reply says where it went.
 */
export function UpdateSheet({ storyId, visibility, visible, onClose }: { storyId: string; visibility: Visibility; visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const add = useAddLifeStoryUpdate(storyId);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const short = body.trim().length < BODY_MIN;
  const done = add.data ?? null;

  const close = () => {
    onClose();
    if (add.isSuccess) {
      setTitle('');
      setBody('');
    }
    add.reset();
  };
  const send = () => {
    if (short || add.isPending) return;
    add.mutate(
      { title: title.trim().slice(0, TITLE_MAX), body: body.trim().slice(0, BODY_MAX) },
      { onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined) },
    );
  };

  const review = visibility === 'everyone';
  const result = done
    ? done.state === 'published'
      ? 'Added to your story. People who said it helped them will hear about it.'
      : "Sent to our team. It's added to your story once it's read, usually within 2 days. We'll let you know."
    : null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={styles.scrim} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.wrap} pointerEvents="box-none">
        <View style={{ paddingHorizontal: 10, paddingBottom: insets.bottom + 10 }} pointerEvents="box-none">
          <GlassCard radius={32} style={{ maxHeight: '88%', paddingTop: 10 }}>
            <View style={styles.grabber} />
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 6 }}>
              <Text accessibilityRole="header" style={{ flex: 1, fontFamily: t.font.family.semibold, fontSize: 18, lineHeight: 24, color: INK.title }}>
                Add an update
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} hitSlop={10} style={{ width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' }}>
                <Icon name="close" size={20} color={INK.muted} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 14, gap: 18 }}>
              {result ? (
                <InlineMessage tone="success" text={result} />
              ) : (
                <>
                  <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>A short chapter as your story goes on: what has changed, what still helps, what you'd tell yourself now.</Text>
                  <Field label="Title (optional)" value={title} onChange={setTitle} max={TITLE_MAX} placeholder="Six months later" />
                  <Field
                    label="Your update"
                    value={body}
                    onChange={setBody}
                    max={BODY_MAX}
                    multiline
                    autoFocus
                    placeholder="What has happened since?"
                    hint={short ? `At least ${BODY_MIN} characters.` : undefined}
                  />
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ paddingTop: 2 }}>
                      <Icon name="shield" size={15} color={INK.muted} />
                    </View>
                    <Text style={{ flex: 1, fontSize: 13, lineHeight: 19, color: INK.meta }}>
                      {review ? `${UPDATE_HONESTY} Our team reads every update before it appears in Explore.` : UPDATE_HONESTY}
                    </Text>
                  </View>
                  {add.isError ? <InlineMessage text={errorMessage(add.error)} /> : null}
                </>
              )}
            </ScrollView>
            <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
              {result ? (
                <NeuButton label="Done" icon="check" wellIcon height={52} onPress={close} />
              ) : (
                <NeuButton
                  label={add.isPending ? 'Sending…' : review ? 'Send for review' : 'Add update'}
                  icon="send"
                  wellIcon
                  height={52}
                  disabled={short || add.isPending}
                  accessibilityHint={short ? `Write at least ${BODY_MIN} characters first` : undefined}
                  onPress={send}
                />
              )}
            </View>
          </GlassCard>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const STATE: Record<LifeStoryUpdate['state'], { icon: IconName; words: string; tone: 'reward' | 'muted' | 'warning' }> = {
  published: { icon: 'check', words: 'Published', tone: 'reward' },
  in_review: { icon: 'clock', words: 'With our team · usually within 2 days', tone: 'muted' },
  needs_changes: { icon: 'alert', words: 'Needs a change', tone: 'warning' },
};

/** One of your updates: its state in words, the note when it needs a change, and Delete. */
function UpdateRow({ u, timeZone, onDelete, deleting }: { u: LifeStoryUpdate; timeZone: string; onDelete: () => void; deleting: boolean }) {
  const t = useTheme();
  const st = STATE[u.state] ?? STATE.in_review;
  const ink = st.tone === 'reward' ? TONE.reward.ink : st.tone === 'warning' ? t.colors.warning : INK.muted;
  const date = storyDate(u.createdAt, timeZone);
  return (
    <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 14 }}>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>
          {u.title || 'Update'}
        </Text>
        <View accessible accessibilityLabel={[date, st.words].filter(Boolean).join('. ')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {date ? <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>{date} ·</Text> : null}
          <Icon name={st.icon} size={13} color={ink} />
          <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: ink }}>{st.words}</Text>
        </View>
        <Text numberOfLines={3} style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>
          {u.body}
        </Text>
        {u.state === 'needs_changes' ? (
          <View style={styles.note}>
            <Text style={{ fontSize: 14, lineHeight: 20, color: INK.body }}>{u.reviewNote || 'One change is needed before this update is added.'}</Text>
            <Text style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>Delete it and add a new one with the change.</Text>
          </View>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Delete the update ${u.title || ''}`.trim()}
        accessibilityState={{ busy: deleting, disabled: deleting }}
        disabled={deleting}
        onPress={onDelete}
        hitSlop={4}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -10, marginRight: -10, opacity: deleting ? 0.5 : 1 }}
      >
        <Icon name="trash" size={18} color={INK.muted} />
      </Pressable>
    </View>
  );
}

/**
 * Updates on Your story: each with where it stands, Delete, and "Add an
 * update" while the story is published.
 */
export function StoryUpdates({ storyId, updates, canAdd, timeZone, onAdd }: { storyId: string; updates: LifeStoryUpdate[]; canAdd: boolean; timeZone: string; onAdd: () => void }) {
  const del = useDeleteLifeStoryUpdate(storyId);
  const list = [...updates].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const confirm = (u: LifeStoryUpdate) =>
    Alert.alert('Delete this update?', "It's removed from your story. This can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => del.mutate(u.id, { onError: (e) => Alert.alert("Couldn't delete the update", errorMessage(e)) }) },
    ]);

  return (
    <View style={{ gap: 6 }}>
      <Text style={{ marginHorizontal: 2, fontSize: 14, lineHeight: 20, color: INK.muted }}>
        {canAdd ? 'Add a short chapter as time goes on, like “6 months later”. People who said your story helped them hear about it.' : 'Updates can be added while your story is published.'}
      </Text>
      {list.length ? <HairlineList>{list.map((u) => <UpdateRow key={u.id} u={u} timeZone={timeZone} deleting={del.isPending && del.variables === u.id} onDelete={() => confirm(u)} />)}</HairlineList> : null}
      {canAdd ? <NeuButton label="Add an update" icon="plus" wellIcon height={52} onPress={onAdd} style={{ marginTop: list.length ? 4 : 10 }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(3,6,10,0.72)' },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  grabber: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
  note: { gap: 4, marginTop: 2, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,122,69,0.28)', backgroundColor: 'rgba(255,122,69,0.06)' },
});
