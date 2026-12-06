import { LIFE_STORY_THEME_LABEL, type LifeStory, type LifeStoryPhoto, type LifeStoryUpdate, type TranslatedLifeStory } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { canvasFade } from '@/components/frost/Canvas';
import { CardChip } from '@/components/frost/CardParts';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Avatar, PressableScale, Text } from '@/components/ui';
import { useExplorePrefs } from '@/features/explore/prefs';
import { useTheme } from '@/theme';

import { ContentNote, HAIRLINE, HairlineList, HelpedRow, MilestoneTimeline, TILE, TrustLegend, firstName, memberSince, readTime, storyDate } from './Parts';

export const STORY_DISCLAIMER = 'Personal experience, not medical advice. Results vary.';
export const SAMPLE_LINE = 'Sample story — written to show how real stories will look';

/** A photo in a story: its caption and alt text; a before-and-after photo waits behind a tap when the reader turned those off. */
function StoryPhoto({ p, showBeforeAfter }: { p: LifeStoryPhoto; showBeforeAfter: boolean }) {
  const t = useTheme();
  const [revealed, setRevealed] = useState(false);
  const [aspect, setAspect] = useState(4 / 3);
  const hidden = p.beforeAfter && !showBeforeAfter && !revealed;
  const alt = p.alt || p.caption || (p.beforeAfter ? 'Before-and-after photo' : 'Photo');
  return (
    <View style={{ gap: 8 }}>
      {hidden ? (
        <View style={styles.hidden}>
          <Icon name="eyeOff" size={22} color={INK.muted} />
          <Text style={{ textAlign: 'center', fontSize: 15, lineHeight: 21, color: INK.body }}>A before-and-after photo is hidden, as you asked.</Text>
          <NeuButton label="Show before-and-after photo" icon="eye" height={44} onPress={() => setRevealed(true)} />
        </View>
      ) : (
        <View style={{ aspectRatio: aspect, borderRadius: 22, overflow: 'hidden', backgroundColor: TILE }}>
          <Image
            source={{ uri: p.url }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={250}
            accessible
            accessibilityLabel={alt}
            accessibilityIgnoresInvertColors
            onLoad={(e) => {
              const { width, height } = e.source;
              if (width > 0 && height > 0) setAspect(Math.max(0.7, Math.min(1.8, width / height)));
            }}
          />
          {p.beforeAfter ? (
            <View style={styles.photoPill}>
              <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.title }}>Before and after</Text>
            </View>
          ) : null}
        </View>
      )}
      {p.caption ? <Text style={{ fontSize: 13, lineHeight: 19, color: INK.meta, marginHorizontal: 2 }}>{p.caption}</Text> : null}
    </View>
  );
}

const paragraphs = (body: string) =>
  body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

/** Published updates, newest first (the server sends them oldest first). */
export const publishedUpdates = (s: Pick<LifeStory, 'updates'>) =>
  (s.updates ?? []).filter((u) => u.state === 'published').sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** The story with its words swapped for a translation; milestones, photos and what helped stay as they are. */
export function translatedStory(s: LifeStory, tr: TranslatedLifeStory): LifeStory {
  return {
    ...s,
    title: tr.title || s.title,
    summary: tr.summary || s.summary,
    sections: s.sections.map((sec) => {
      const x = tr.sections?.find((y) => y.promptKey === sec.promptKey);
      return x ? { ...sec, heading: x.heading || sec.heading, body: x.body || sec.body } : sec;
    }),
    updates: (s.updates ?? []).map((u) => {
      const x = tr.updates?.find((y) => y.id === u.id);
      return x ? { ...u, title: x.title, body: x.body || u.body } : u;
    }),
  };
}

export const STORY_OF_THE_WEEK = 'Story of the week';

/** One "6 months later" chapter as readers see it: when, its title and its words. Exported for the review queue. */
export function UpdateBlock({ u, timeZone }: { u: LifeStoryUpdate; timeZone: string }) {
  const t = useTheme();
  const date = storyDate(u.createdAt, timeZone);
  return (
    <View style={{ gap: 8, paddingVertical: 16 }}>
      <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: TONE.social.ink }}>{date ? `Update · ${date}` : 'Update'}</Text>
      {u.title ? <Text style={{ fontSize: 17, lineHeight: 23, fontFamily: t.font.family.semibold, color: INK.title }}>{u.title}</Text> : null}
      {paragraphs(u.body).map((p, k) => (
        <Text key={k} style={styles.body}>
          {p}
        </Text>
      ))}
    </View>
  );
}

/**
 * A real story laid out like a News guide: the cover fading into the canvas,
 * meta, headline and summary, the author, the content note, the milestones
 * with how each is known, the sections, and what helped. The reader and the
 * composer's preview share it; `actions` and `after` are the reader's own.
 */
export function StoryArticle({
  story: s,
  timeZone,
  onAuthor,
  authorRight,
  actions,
  after,
  preview,
  translate,
}: {
  story: LifeStory;
  timeZone: string;
  onAuthor?: () => void;
  authorRight?: ReactNode;
  /** "This helped me" and "Send a kind word". */
  actions?: ReactNode;
  /** "More stories like this". */
  after?: ReactNode;
  /** In the composer: no links out. */
  preview?: boolean;
  /** "Read in Spanish" or "Translated from … with AI · Show original", under the summary. */
  translate?: ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const prefs = useExplorePrefs();
  const name = firstName(s.author.displayName);
  const hero = Math.round(Math.min(width, 520) * 0.9);
  const date = storyDate(s.publishedAt ?? s.updatedAt, timeZone);
  const meta = [LIFE_STORY_THEME_LABEL[s.theme], readTime(s.readMinutes), date].filter(Boolean).join(' · ');
  const who = [s.author.place, s.author.ageRange, memberSince(s.author.memberSince, timeZone)].filter(Boolean).join(' · ');
  const updates = publishedUpdates(s);

  const author = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <PressableScale
        accessibilityRole={onAuthor ? 'link' : undefined}
        accessibilityLabel={`${s.author.displayName}${who ? `. ${who}` : ''}`}
        accessibilityHint={onAuthor ? 'Opens their profile' : undefined}
        disabled={!onAuthor}
        onPress={onAuthor}
        scaleTo={0.985}
        style={{ flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <Avatar name={s.author.displayName} url={s.author.avatarUrl} size={46} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>
            {s.author.displayName}
          </Text>
          {who ? (
            <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>
              {who}
            </Text>
          ) : null}
        </View>
      </PressableScale>
      {authorRight}
    </View>
  );

  return (
    <>
      {s.coverUrl ? (
        <View style={{ height: hero }}>
          <Image source={{ uri: s.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} accessibilityIgnoresInvertColors />
          <LinearGradient colors={[canvasFade('base', 0.35), canvasFade('base', 0), canvasFade('base', 0.75), canvasFade('base', 1)]} locations={[0, 0.3, 0.75, 1]} style={StyleSheet.absoluteFill} />
        </View>
      ) : (
        <View style={{ height: insets.top + 72 }} />
      )}

      <View style={{ marginTop: s.coverUrl ? -96 : 0, paddingHorizontal: 20, gap: 14, maxWidth: 680, alignSelf: 'center', width: '100%' }}>
        {s.featured || s.isDemo ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {s.featured ? <CardChip icon="award" tone="social" label={STORY_OF_THE_WEEK} /> : null}
            {s.isDemo ? <CardChip label="Sample" /> : null}
          </View>
        ) : null}
        <View style={{ gap: 8 }}>
          <Text accessibilityRole="header" style={{ fontSize: 32, lineHeight: 38, letterSpacing: -0.6, fontFamily: t.font.family.semibold, color: INK.title }}>
            {s.title || 'Your title'}
          </Text>
          {meta ? <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.muted }}>{meta}</Text> : null}
        </View>
        {s.summary ? <Text style={{ fontSize: 17, lineHeight: 26, fontFamily: t.font.family.regular, color: INK.body }}>{s.summary}</Text> : null}
        {s.isDemo ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ paddingTop: 2 }}>
              <Icon name="info" size={14} color={INK.muted} />
            </View>
            <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: INK.muted }}>{SAMPLE_LINE}</Text>
          </View>
        ) : null}
        {translate}

        <View style={{ marginTop: 4 }}>{author}</View>

        {s.contentNote ? <ContentNote note={s.contentNote} /> : null}

        <View style={{ height: 1, backgroundColor: HAIRLINE, marginVertical: 10 }} />

        {s.milestones.length ? (
          <View style={{ gap: 16, marginBottom: 18 }}>
            <Text accessibilityRole="header" style={[styles.h2, { fontFamily: t.font.family.semibold }]}>
              {name}'s FitCraft milestones
            </Text>
            <MilestoneTimeline items={s.milestones} />
            <TrustLegend name={name} />
          </View>
        ) : null}

        {s.sections.map((sec) => (
          <View key={sec.promptKey} style={{ gap: 12, marginBottom: 14 }}>
            <Text accessibilityRole="header" style={[styles.h2, { fontFamily: t.font.family.semibold, fontSize: 20, lineHeight: 26, marginTop: 8 }]}>
              {sec.heading}
            </Text>
            {paragraphs(sec.body).map((p, k) => (
              <Text key={k} style={styles.body}>
                {p}
              </Text>
            ))}
            {sec.photos.map((p, k) => (
              <StoryPhoto key={`${p.url}-${k}`} p={p} showBeforeAfter={prefs.beforeAfter} />
            ))}
          </View>
        ))}

        {updates.length ? (
          <View style={{ gap: 2, marginTop: 8, marginBottom: 14 }}>
            <Text accessibilityRole="header" style={[styles.h2, { fontFamily: t.font.family.semibold }]}>
              Updates
            </Text>
            <HairlineList>{updates.map((u) => <UpdateBlock key={u.id} u={u} timeZone={timeZone} />)}</HairlineList>
          </View>
        ) : null}

        {s.helped.length ? (
          <View style={{ gap: 6, marginTop: 8 }}>
            <Text accessibilityRole="header" style={[styles.h2, { fontFamily: t.font.family.semibold }]}>
              What helped {name}
            </Text>
            <HairlineList>{s.helped.map((h) => <HelpedRow key={`${h.type}-${h.id}`} h={h} action={!preview && !s.isMine} />)}</HairlineList>
          </View>
        ) : null}

        {actions}

        <View style={{ gap: 8, marginTop: 8, paddingTop: 20, borderTopWidth: 1, borderTopColor: HAIRLINE }}>
          {s.aiEdited ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ paddingTop: 2 }}>
                <Icon name="sparkle" size={14} color={TONE.calm.ink} />
              </View>
              <Text style={{ flex: 1, fontSize: 13, lineHeight: 19, color: INK.muted }}>Edited with AI help. The words and facts are {s.isMine ? 'yours' : `${name}'s`}.</Text>
            </View>
          ) : null}
          <Text style={{ fontSize: 13, lineHeight: 19, color: INK.meta }}>{STORY_DISCLAIMER}</Text>
        </View>

        {after}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 16, lineHeight: 26, color: INK.body },
  h2: { fontSize: 19, lineHeight: 25, letterSpacing: -0.2, color: INK.title },
  hidden: { alignItems: 'center', gap: 12, paddingVertical: 24, paddingHorizontal: 20, borderRadius: 22, backgroundColor: TILE, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  photoPill: { position: 'absolute', left: 12, top: 12, height: 28, paddingHorizontal: 10, borderRadius: 14, justifyContent: 'center', backgroundColor: 'rgba(14,15,18,0.66)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
});
