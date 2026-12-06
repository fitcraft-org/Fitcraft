import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { canvasBase, canvasFade } from '@/components/frost/Canvas';
import { LiquidButton } from '@/components/frost/Liquid';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { FollowPill } from '@/components/PersonRow';
import { KindWordSheet } from '@/components/real-stories/KindWordSheet';
import { firstName, StoryList } from '@/components/real-stories/Parts';
import { StoryArticle, translatedStory } from '@/components/real-stories/StoryArticle';
import { TranslateRow, type TranslateState } from '@/components/real-stories/TranslateRow';
import { ReportSheet } from '@/components/ReportSheet';
import { SendSheet } from '@/components/share/Sheets';
import { ActionMenu, EmptyState, ErrorState, PressableScale, Skeleton, SkeletonOut, Text, type MenuAction } from '@/components/ui';
import { languageName, phoneLanguage, sameLanguage } from '@/features/life-stories/language';
import { useHelpedToggle, useLifeStories, useLifeStory, useLifeStoryTranslation, useRecordRead, useStoryAuthor } from '@/features/life-stories/queries';
import { useMeData, useToday } from '@/features/me/queries';
import { flattenPages } from '@/features/social/queries';
import { ApiError } from '@/lib/api';
import { useTheme } from '@/theme';

/** "This helped me": a private toggle. Sage with a tick when on; nobody sees a count. */
function HelpedToggle({ on, name, onPress, disabled }: { on: boolean; name: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled: !!disabled }}
      accessibilityLabel={on ? 'This helped me. On' : 'This helped me'}
      accessibilityHint={on ? 'Tap to take it back' : `Lets ${name} know privately. There is no public count`}
      onPress={onPress}
      disabled={disabled}
      haptic="selection"
      scaleTo={0.97}
      style={[styles.toggle, on ? { backgroundColor: TONE.reward.soft, borderColor: 'rgba(163,221,180,0.42)' } : null]}
    >
      <Icon name={on ? 'check' : 'handHeart'} size={19} color={on ? TONE.reward.ink : INK.title} />
      <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: on ? TONE.reward.ink : INK.title }}>This helped me</Text>
    </PressableScale>
  );
}

/**
 * A real story: built on the News reader. The cover fades into the canvas,
 * then the milestones with how each is known, the sections, what helped,
 * "This helped me" and a private kind word. A read is counted after about
 * ten seconds of reading.
 */
export default function RealStoryScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const me = useMeData();
  const { timeZone } = useToday();
  const { id } = useLocalSearchParams<{ id: string }>();
  const storyId = String(id ?? '');
  const q = useLifeStory(storyId);
  const s = q.data;
  const mine = !!s && (s.isMine || s.author.id === me.id);
  const author = useStoryAuthor(s && !mine ? s.author.handle : null);
  const helped = useHelpedToggle(storyId);
  const { mutate: recordRead } = useRecordRead(storyId);
  const similar = useLifeStories(s?.theme ?? null, !!s);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [sending, setSending] = useState(false);
  const [kind, setKind] = useState(false);
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [solidTop, setSolidTop] = useState(false);
  // Translation: offered when AI is on and the story is in another language than the phone's.
  const [phone] = useState(phoneLanguage);
  const [lang, setLang] = useState<string | null>(null);
  const [translateHidden, setTranslateHidden] = useState(false);
  const offerTranslate = !!s && !mine && s.canTranslate === true && !!s.language && !sameLanguage(s.language, phone) && !translateHidden;
  const tr = useLifeStoryTranslation(s, offerTranslate ? lang : null);
  const counted = useRef(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/explore'));

  // Count a read once the reader has stayed about ten seconds (never your own).
  const loadedId = s?.id ?? null;
  useEffect(() => {
    if (!loadedId || mine || counted.current) return;
    const timer = setTimeout(() => {
      counted.current = true;
      recordRead(undefined, { onError: () => undefined });
    }, 10_000);
    return () => clearTimeout(timer);
  }, [loadedId, mine, recordRead]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await q.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const link = Linking.createURL(`/real-stories/${storyId}`);
  const copyLink = () => {
    void Clipboard.setStringAsync(link)
      .then(() => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        setCopied(true);
      })
      .catch(() => undefined);
  };

  const notFound = (q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 403)) || (!!s && s.state === 'removed' && !mine);

  if (!s) {
    return (
      <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
        <View style={{ flex: 1, paddingTop: insets.top + 72, paddingHorizontal: 20 }}>
          {q.isLoading ? (
            <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading the story" style={{ gap: 16 }}>
              <Skeleton height={260} radius={28} />
              <Skeleton width="45%" height={14} />
              <Skeleton width="90%" height={30} />
              <Skeleton width="70%" height={30} />
              <Skeleton height={16} />
              <Skeleton width="80%" height={16} />
            </SkeletonOut>
          ) : notFound ? (
            <EmptyState icon="book" title="This story isn't here any more" body="It may have been removed or made private." action={{ label: 'Go back', onPress: back }} />
          ) : (
            <ErrorState
              error={q.error}
              onRetry={() => void q.refetch()}
              title={q.error instanceof ApiError && q.error.isNetwork ? 'This story needs a connection' : "Couldn't load this story"}
            />
          )}
        </View>
        <View style={[styles.header, { top: insets.top + 10 }]}>
          <LiquidButton size={44} icon="chevronLeft" accessibilityLabel="Back" onPress={back} />
        </View>
      </View>
    );
  }

  if (notFound) {
    return (
      <View style={{ flex: 1, backgroundColor: canvasBase('base'), paddingTop: insets.top + 72, paddingHorizontal: 20 }}>
        <EmptyState icon="book" title="This story isn't here any more" body="It may have been removed or made private." action={{ label: 'Go back', onPress: back }} />
        <View style={[styles.header, { top: insets.top + 10 }]}>
          <LiquidButton size={44} icon="chevronLeft" accessibilityLabel="Back" onPress={back} />
        </View>
      </View>
    );
  }

  const name = firstName(s.author.displayName);
  const more = flattenPages(similar.data)
    .filter((x) => x.id !== s.id)
    .slice(0, 3);
  const follow = !mine && author.data && author.data.followStatus !== undefined ? <FollowPill userId={s.author.id} status={author.data.followStatus} isPrivate={author.data.isPrivate} /> : null;

  // Read in the phone's language: the words swap in place; milestones, photos and links stay.
  const translated = lang && tr.data ? tr.data : null;
  const shown = translated ? translatedStory(s, translated) : s;
  const translateState: TranslateState = !lang
    ? { kind: 'offer' }
    : translated
      ? { kind: 'shown', note: translated.note || `Translated from ${languageName(s.language)} with AI` }
      : tr.isError && !tr.isFetching
        ? { kind: 'error', error: tr.error }
        : { kind: 'loading' };
  const translate = offerTranslate ? (
    <TranslateRow
      state={translateState}
      language={languageName(phone)}
      onTranslate={() => (lang ? void tr.refetch() : setLang(phone))}
      onOriginal={() => setLang(null)}
      onDismiss={() => {
        setLang(null);
        setTranslateHidden(true);
      }}
    />
  ) : null;

  const actions = mine ? (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`Your story. ${s.mine ? `${s.mine.reads} reads, ${s.mine.helpedCount} found it helpful` : 'See how it is doing'}`}
      onPress={() => router.push('/real-stories/mine')}
      scaleTo={0.985}
      haptic="light"
      style={styles.mineRow}
    >
      <View style={[styles.well, { backgroundColor: TONE.social.soft }]}>
        <Icon name="book" size={20} color={TONE.social.ink} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>This is your story</Text>
        <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>
          {s.state === 'published' && s.mine ? `${s.mine.reads.toLocaleString()} reads · ${s.mine.helpedCount.toLocaleString()} found it helpful` : 'See its status, kind words and options'}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  ) : (
    <View style={{ gap: 12, marginTop: 14 }}>
      <HelpedToggle on={s.hasHelped} name={name} disabled={helped.isPending} onPress={() => helped.mutate(!s.hasHelped)} />
      <NeuButton label="Send a kind word" icon="chat" height={52} onPress={() => setKind(true)} />
      <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 18, color: INK.meta }}>Only {name} sees that it helped you, and what you send.</Text>
    </View>
  );

  const after = more.length ? (
    <View style={{ gap: 4, marginTop: 26 }}>
      <Text accessibilityRole="header" style={{ fontSize: 19, lineHeight: 25, letterSpacing: -0.2, fontFamily: t.font.family.semibold, color: INK.title }}>
        More stories like this
      </Text>
      <StoryList items={more} onOpen={(x) => router.push(`/real-stories/${x.id}`)} />
    </View>
  ) : null;

  const menuActions: MenuAction[] = [
    ...(mine
      ? [
          { label: 'Edit your story', icon: 'edit' as const, onPress: () => router.push({ pathname: '/real-stories/write', params: { id: s.id } }) },
          { label: 'Status and kind words', icon: 'trend' as const, onPress: () => router.push('/real-stories/mine') },
        ]
      : []),
    ...(s.state === 'published' ? [{ label: 'Send in a chat', icon: 'send' as const, onPress: () => setSending(true) }] : []),
    { label: 'Copy link', icon: 'share', onPress: copyLink },
    ...(mine ? [] : [{ label: 'Report', icon: 'flag' as const, onPress: () => setReporting(true) }]),
  ];

  return (
    // The plain canvas colour, so the cover's fade meets it without a seam.
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 48 }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(e) => {
          // Once the cover has scrolled away, a soft fade keeps the text from running under the buttons.
          const past = e.nativeEvent.contentOffset.y > 220;
          if (past !== solidTop) setSolidTop(past);
        }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.colors.primaryText} progressViewOffset={insets.top + 64} />}
      >
        {/* The story fades in over the fading skeleton (a plain fade: the cover runs to the top edge, so it doesn't rise). */}
        <Animated.View entering={FadeIn.duration(260).reduceMotion(ReduceMotion.System)}>
          <StoryArticle story={shown} timeZone={timeZone} onAuthor={() => router.push(`/users/${s.author.handle}`)} authorRight={follow} actions={actions} after={after} translate={translate} />
        </Animated.View>
      </ScrollView>

      {solidTop ? (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 76 }}>
          <LinearGradient colors={[canvasFade('base', 0.98), canvasFade('base', 0.86), canvasFade('base', 0)]} locations={[0, 0.62, 1]} style={StyleSheet.absoluteFill} />
        </Animated.View>
      ) : null}

      <View style={[styles.header, { top: insets.top + 10 }]}>
        <LiquidButton size={44} icon="chevronLeft" accessibilityLabel="Back" onPress={back} />
        <LiquidButton size={44} icon="more" accessibilityLabel={mine ? 'More: edit, status, share' : 'More: send in a chat, copy link or report'} onPress={() => setMenu(true)} />
      </View>

      {copied ? (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} pointerEvents="none" style={[styles.toast, { bottom: insets.bottom + 24 }]} accessibilityLiveRegion="polite">
          <Icon name="check" size={15} color={INK.title} />
          <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.title }}>Link copied</Text>
        </Animated.View>
      ) : null}

      <ActionMenu visible={menu} onClose={() => setMenu(false)} actions={menuActions} />
      <ReportSheet visible={reporting} onClose={() => setReporting(false)} targetType="life_story" targetId={s.id} />
      <SendSheet visible={sending} onClose={() => setSending(false)} share={{ type: 'life_story', id: s.id }} what="this story" outsideText={`${s.title} — a real story on FitCraft: ${link}`} />
      {mine ? null : <KindWordSheet storyId={s.id} name={name} visible={kind} onClose={() => setKind(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  toggle: { height: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.04)' },
  mineRow: { marginTop: 14, minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  well: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  toast: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: 'rgba(30,32,38,0.96)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
});
