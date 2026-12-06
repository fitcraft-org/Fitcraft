import type { Comment } from '@fitcraft/shared';
import { createCommentSchema } from '@fitcraft/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Canvas, canvasBase, canvasFade } from '@/components/frost/Canvas';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { PostCard } from '@/components/PostCard';
import { ReportSheet } from '@/components/ReportSheet';
import { Icon } from '@/components/Icon';
import { ActionMenu, Avatar, Enter, ErrorState, IconButton, InlineMessage, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { flattenPages, useAddComment, useComments, useDeleteComment, usePost } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { useTheme } from '@/theme';

function CommentRow({ comment, canDelete, onDelete, onReport }: { comment: Comment; canDelete: boolean; onDelete: () => void; onReport: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  return (
    <Animated.View entering={FadeInDown.duration(300)} style={{ flexDirection: 'row', gap: t.space[3], paddingVertical: t.space[2] }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${comment.author.displayName}, view profile`} onPress={() => router.push(`/users/${comment.author.handle}`)}>
        <Avatar name={comment.author.displayName} url={comment.author.avatarUrl} size={36} />
      </Pressable>
      <View style={{ flex: 1, gap: 3, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, borderTopLeftRadius: 6, backgroundColor: 'rgba(255,255,255,0.06)' }}>
        <Text style={{ fontFamily: t.font.family.semibold, fontSize: 14, lineHeight: 19, color: '#EEF3F9' }}>
          {comment.author.displayName}{' '}
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: '#8B97A8' }}>· {formatRelative(comment.createdAt)}</Text>
        </Text>
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' }}>{comment.body}</Text>
      </View>
      <IconButton icon="more" size={18} accessibilityLabel="Comment options" onPress={() => setMenu(true)} />
      <ActionMenu
        visible={menu}
        onClose={() => setMenu(false)}
        actions={
          canDelete
            ? [{ label: 'Delete comment', icon: 'trash', destructive: true, onPress: onDelete }]
            : [{ label: 'Report comment', icon: 'flag', destructive: true, onPress: onReport }]
        }
      />
    </Animated.View>
  );
}

/** The post page's own top bar, as on every Frost screen: back on liquid glass and the title in a pill. */
function PostShell({ children }: { children: ReactNode }) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('explore') }}>
      <Canvas scene="explore" />
      {children}
      <LinearGradient pointerEvents="none" colors={[canvasFade('explore', 0.97), canvasFade('explore', 0.82), canvasFade('explore', 0)]} locations={[0, 0.55, 1]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 96 }} />
      <View style={{ position: 'absolute', left: 14, right: 14, top: insets.top + 10, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <LiquidButton icon="chevronLeft" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          <LiquidGlass radius={22} style={{ height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 }}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              Post
            </Text>
          </LiquidGlass>
        </View>
        <View style={{ width: 44 }} />
      </View>
    </View>
  );
}

export default function PostDetail() {
  const insets = useSafeAreaInsets();
  const t = useTheme();
  const me = useMeData();
  const { id } = useLocalSearchParams<{ id: string }>();
  const post = usePost(id);
  const comments = useComments(id);
  const add = useAddComment(id);
  const del = useDeleteComment(id);
  const [body, setBody] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);

  const list = flattenPages(comments.data);

  const submit = () => {
    const parsed = createCommentSchema.safeParse({ body });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Write a comment first');
      return;
    }
    setFieldError(null);
    add.mutate(parsed.data, { onSuccess: () => setBody('') });
  };

  // Loading sits in the same shell as the loaded post (same top bar, same margins), so the skeleton fades out as the post fades in.
  if (post.isLoading) {
    return (
      <PostShell>
        <View style={{ paddingHorizontal: t.space[4], paddingTop: insets.top + 72 }}>
          <SkeletonOut style={{ gap: 14 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading post">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Skeleton width={44} height={44} radius={22} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="45%" height={16} />
                <Skeleton width="30%" height={13} />
              </View>
            </View>
            <Skeleton height={320} radius={26} />
            <Skeleton width="80%" height={15} />
            <Skeleton width="55%" height={15} />
          </SkeletonOut>
        </View>
      </PostShell>
    );
  }
  if (post.isError || !post.data) {
    return (
      <FrostPage scene="explore" title="Post">
        <ErrorState error={post.error} onRetry={() => void post.refetch()} title="Couldn't load this post" />
      </FrostPage>
    );
  }

  return (
    <PostShell>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <FlatList
          data={list}
          keyExtractor={(c) => c.id}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: t.space[4], paddingTop: insets.top + 72, paddingBottom: t.space[4], gap: t.space[1] }}
          ListHeaderComponent={
            <View style={{ gap: t.space[4], marginBottom: t.space[2] }}>
              <Enter>
                <PostCard post={post.data} inDetail />
              </Enter>
              <Enter index={1}>
                <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 19, lineHeight: 25, letterSpacing: -0.2, color: '#EEF3F9', marginTop: 12, marginHorizontal: 2 }}>
                  {post.data.commentCount ? `Comments · ${post.data.commentCount}` : 'Comments'}
                </Text>
              </Enter>
            </View>
          }
          renderItem={({ item }) => (
            <CommentRow
              comment={item}
              canDelete={item.isMine || post.data.isMine}
              onDelete={() =>
                Alert.alert('Delete comment?', undefined, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => del.mutate(item.id, { onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)) }) },
                ])
              }
              onReport={() => setReportId(item.id)}
            />
          )}
          ListEmptyComponent={
            comments.isLoading ? (
              <SkeletonOut style={{ gap: 14, paddingVertical: 8 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading comments">
                {[0, 1].map((i) => (
                  <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
                    <Skeleton width={36} height={36} radius={18} />
                    <Skeleton height={58} radius={18} style={{ flex: 1 }} />
                  </View>
                ))}
              </SkeletonOut>
            ) : comments.isError ? (
              <ErrorState error={comments.error} onRetry={() => void comments.refetch()} />
            ) : (
              <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: '#A9B6C6', paddingVertical: t.space[3], marginHorizontal: 2 }}>No comments yet. Start the conversation below.</Text>
            )
          }
          ListFooterComponent={
            comments.isFetchingNextPage ? (
              // One more comment on its way: a row in the comments' own shape.
              <SkeletonOut style={{ flexDirection: 'row', gap: 12, paddingVertical: 8 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading more comments">
                <Skeleton width={36} height={36} radius={18} />
                <Skeleton height={58} radius={18} style={{ flex: 1 }} />
              </SkeletonOut>
            ) : undefined
          }
          onEndReached={() => comments.hasNextPage && !comments.isFetchingNextPage && void comments.fetchNextPage()}
        />
        <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[3], paddingBottom: insets.bottom + t.space[3], gap: t.space[2] }}>
          {add.isError ? <InlineMessage text={errorMessage(add.error)} /> : null}
          {fieldError ? <InlineMessage text={fieldError} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Avatar name={me.displayName} url={me.avatarUrl} size={36} />
            <View style={[styles.input, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.08)' }]}>
              <TextInput
                value={body}
                onChangeText={(v) => {
                  setBody(v);
                  if (fieldError) setFieldError(null);
                }}
                placeholder={`Reply to ${post.data.author.displayName.split(' ')[0]}…`}
                placeholderTextColor={t.colors.textSubtle}
                maxLength={2000}
                multiline
                accessibilityLabel="Add a comment"
                style={[{ flex: 1, color: t.colors.text, fontFamily: t.font.family.regular, fontSize: 16, maxHeight: 110, paddingVertical: 10 }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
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
              style={[styles.send, { backgroundColor: body.trim() ? t.colors.primary : t.colors.surfaceRaised }]}
            >
              {add.isPending ? <ActivityIndicator size="small" color={t.colors.onPrimary} /> : <Icon name="send" size={18} color={body.trim() ? t.colors.onPrimary : t.colors.textSubtle} strokeWidth={2.4} />}
            </PressableScale>
          </View>
        </View>
      </KeyboardAvoidingView>
      {reportId ? <ReportSheet visible onClose={() => setReportId(null)} targetType="comment" targetId={reportId} /> : null}
    </PostShell>
  );
}

const styles = StyleSheet.create({
  input: { flex: 1, minHeight: 44, borderRadius: 22, paddingHorizontal: 16, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center' },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
