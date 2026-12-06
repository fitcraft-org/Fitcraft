import { createCommentSchema, type Comment, type Reel } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { ACCENT, GlassCard } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { ReportSheet } from '@/components/ReportSheet';
import { ActionMenu, Avatar, ErrorState, InlineMessage, PressableScale, Skeleton, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { bumpReelComments } from '@/features/reels/queries';
import { flattenPages, useAddComment, useComments, useDeleteComment } from '@/features/social/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { formatRelative } from '@/lib/format';

function Row({ c, canDelete, onDelete, onReport }: { c: Comment; canDelete: boolean; onDelete: () => void; onReport: () => void }) {
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${c.author.displayName}, view profile`} onPress={() => router.push(`/users/${c.author.handle}`)} hitSlop={4}>
        <Avatar name={c.author.displayName} url={c.author.avatarUrl} size={34} />
      </Pressable>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: font.family.semibold, fontSize: 14, lineHeight: 19, color: INK.title }}>
          {c.author.displayName} <Text style={{ fontFamily: font.family.regular, fontSize: 13, lineHeight: 18, color: INK.meta }}>· {formatRelative(c.createdAt)}</Text>
        </Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>{c.body}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Comment options" onPress={() => setMenu(true)} style={styles.more}>
        <Icon name="more" size={18} color={INK.meta} />
      </Pressable>
      <ActionMenu
        visible={menu}
        onClose={() => setMenu(false)}
        actions={canDelete ? [{ label: 'Delete comment', icon: 'trash', destructive: true, onPress: onDelete }] : [{ label: 'Report comment', icon: 'flag', destructive: true, onPress: onReport }]}
      />
    </View>
  );
}

/** Comments on a reel (they are the post's comments), in a sheet over the player. */
export function CommentsSheet({ reel, onClose }: { reel: Reel; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const me = useMeData();
  const comments = useComments(reel.id);
  const add = useAddComment(reel.id);
  const del = useDeleteComment(reel.id);
  const [body, setBody] = useState('');
  const [reportId, setReportId] = useState<string | null>(null);
  const list = flattenPages(comments.data);
  const off = add.error instanceof ApiError && add.error.code === 'comments_off';

  const submit = () => {
    const parsed = createCommentSchema.safeParse({ body });
    if (!parsed.success) return;
    add.mutate(parsed.data, {
      onSuccess: () => {
        setBody('');
        bumpReelComments(qc, reel.id, 1);
      },
    });
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel="Close comments" onPress={onClose} style={styles.scrim} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.wrap} pointerEvents="box-none">
        <GlassCard radius={32} blur={false} style={[styles.sheet, { paddingBottom: insets.bottom + 10 }]}>
          <View style={styles.grabber} />
          <View style={styles.head}>
            <Text accessibilityRole="header" style={{ flex: 1, fontFamily: font.family.semibold, fontSize: 18, lineHeight: 24, color: INK.title }}>
              {reel.commentCount ? `Comments · ${reel.commentCount}` : 'Comments'}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close comments" onPress={onClose} style={styles.more}>
              <Icon name="close" size={20} color={INK.muted} />
            </Pressable>
          </View>
          <FlatList
            data={list}
            keyExtractor={(c) => c.id}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item, index }) => (
              <View style={index ? styles.rule : null}>
                <Row
                  c={item}
                  canDelete={item.isMine || reel.isMine}
                  onDelete={() =>
                    Alert.alert('Delete comment?', undefined, [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Delete',
                        style: 'destructive',
                        onPress: () =>
                          del.mutate(item.id, {
                            onSuccess: () => bumpReelComments(qc, reel.id, -1),
                            onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)),
                          }),
                      },
                    ])
                  }
                  onReport={() => setReportId(item.id)}
                />
              </View>
            )}
            ListEmptyComponent={
              comments.isLoading ? (
                <View style={{ gap: 16, paddingVertical: 10 }} accessibilityLabel="Loading comments">
                  {[0, 1, 2].map((i) => (
                    <View key={i} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                      <Skeleton width={34} height={34} radius={17} />
                      <View style={{ flex: 1, gap: 6 }}>
                        <Skeleton width="40%" height={13} />
                        <Skeleton width="75%" height={13} />
                      </View>
                    </View>
                  ))}
                </View>
              ) : comments.isError ? (
                <ErrorState error={comments.error} onRetry={() => void comments.refetch()} title="Couldn't load comments" />
              ) : (
                <Text style={{ paddingVertical: 18, fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.muted }}>No comments yet. Say something kind to {reel.author.displayName.split(' ')[0]}.</Text>
              )
            }
            ListFooterComponent={
              comments.isFetchingNextPage ? (
                // One more comment in the list's own shape while the next page loads.
                <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading more comments" style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 10 }}>
                  <Skeleton width={34} height={34} radius={17} />
                  <View style={{ flex: 1, gap: 6 }}>
                    <Skeleton width="40%" height={13} />
                    <Skeleton width="75%" height={13} />
                  </View>
                </View>
              ) : undefined
            }
            onEndReached={() => comments.hasNextPage && !comments.isFetchingNextPage && void comments.fetchNextPage()}
          />
          <View style={{ paddingHorizontal: 16, paddingTop: 10, gap: 8 }}>
            {add.isError ? <InlineMessage text={off ? 'Comments are off for this reel.' : errorMessage(add.error)} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Avatar name={me.displayName} url={me.avatarUrl} size={34} />
              <View style={styles.input}>
                <TextInput
                  value={body}
                  onChangeText={setBody}
                  placeholder={`Reply to ${reel.author.displayName.split(' ')[0]}…`}
                  placeholderTextColor={INK.meta}
                  maxLength={2000}
                  multiline
                  accessibilityLabel="Add a comment"
                  style={[{ flex: 1, color: INK.title, fontFamily: font.family.regular, fontSize: 16, maxHeight: 100, paddingVertical: 10 }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
                />
              </View>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Send comment"
                accessibilityState={{ disabled: !body.trim() || add.isPending, busy: add.isPending }}
                disabled={!body.trim() || add.isPending}
                haptic="light"
                scaleTo={0.88}
                onPress={submit}
                style={[styles.send, { backgroundColor: body.trim() ? ACCENT.ink : 'rgba(255,255,255,0.08)' }]}
              >
                {add.isPending ? <ActivityIndicator size="small" color="#06121F" /> : <Icon name="send" size={18} color={body.trim() ? '#06121F' : INK.meta} />}
              </PressableScale>
            </View>
          </View>
        </GlassCard>
      </KeyboardAvoidingView>
      {reportId ? <ReportSheet visible onClose={() => setReportId(null)} targetType="comment" targetId={reportId} /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '72%', minHeight: 320, paddingTop: 10, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, backgroundColor: '#14161B' },
  grabber: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
  head: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 10, paddingTop: 6, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12 },
  rule: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 44, borderRadius: 22, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
