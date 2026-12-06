import { AWARENESS_FORMAT_LABEL, AWARENESS_NOTICE, PERSPECTIVE_SECTIONS, type AwarenessItem, type AwarenessSpeaker, type RecipeDetail } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Cover, Facts, INK, Pill, Section } from '@/components/activity/Parts';
import { cardMeta, languageName, openSource, PerspectiveNote } from '@/components/awareness/Parts';
import { CARD_HAIRLINE, StatBlock } from '@/components/frost/CardParts';
import { ACCENT, GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { FrostPage } from '@/components/frost/FrostPage';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { ClockPlayer, mmss } from '@/components/media/ClockPlayer';
import { Avatar, EmptyState, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useAwarenessItem } from '@/features/awareness/queries';
import { useTheme } from '@/theme';

const dateLine = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : null);

/** Who is speaking: photo, name, role and credentials. */
function Speaker({ s }: { s: AwarenessSpeaker }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Avatar name={s.name} url={s.avatarUrl} size={46} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>
          {s.name}
        </Text>
        <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>
          {[s.role, s.credentials, s.sample ? 'Sample' : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </View>
  );
}

/** A small figure for the recipe's nutrition row; every value is an estimate. */
function Nutrient({ value, label }: { value: number; label: string }) {
  return <StatBlock style={{ flex: 1 }} size={19} value={`≈ ${value}`} unit="g" label={label} accessibilityLabel={`About ${value} grams of ${label.toLowerCase()}`} />;
}

/** The summary of an item. A long one shows its first lines, then opens in place. */
function Summary({ text }: { text: string }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const long = text.length > 260;
  return (
    <View style={{ marginHorizontal: 2, gap: 4 }}>
      <Text numberOfLines={long && !open ? 5 : undefined} style={{ fontSize: 16, lineHeight: 24, color: INK.body }}>
        {text}
      </Text>
      {long ? (
        <PressableScale accessibilityRole="button" accessibilityLabel={open ? 'Show less of the summary' : 'Read the whole summary'} accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} haptic="selection" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: ACCENT.ink }}>{open ? 'Show less' : 'Read more'}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

/** What kind of item this is, as a glyph beside the line above the title. */
const KIND_ICON: Record<AwarenessItem['kind'], IconName> = { video: 'video', conference: 'mic', podcast: 'mic', recipe: 'food', research: 'document' };

/** A dietitian's recipe: what it gives you, what you need, how to make it and why it helps. */
function Recipe({ r, by }: { r: RecipeDetail; by: string | null }) {
  const t = useTheme();
  const n = r.nutrition;
  return (
    <>
      <View style={{ gap: 10 }}>
        {/* Energy first and biggest, then the macros on one line. Sage is food. */}
        <GlassCard radius={26} tone="reward" style={{ padding: 20, gap: 16 }}>
          <StatBlock size={34} value={`≈ ${n.kcal.toLocaleString()}`} unit="kcal" label="Energy per serving" icon="food" tone="reward" accessibilityLabel={`About ${n.kcal} kilocalories per serving`} />
          <View style={{ flexDirection: 'row', gap: 10, paddingTop: 14, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
            <Nutrient value={n.proteinG} label="Protein" />
            <Nutrient value={n.carbsG} label="Carbs" />
            <Nutrient value={n.fatG} label="Fat" />
            {n.fibreG != null ? <Nutrient value={n.fibreG} label="Fibre" /> : null}
          </View>
        </GlassCard>
        <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 18, color: INK.meta }}>Estimates; they change with brands and portions.</Text>
      </View>

      <Section title="Ingredients" style={{ marginTop: 14, gap: 6 }}>
        <View style={{ paddingHorizontal: 2 }}>
          {r.ingredients.map((g, i) => (
            <View key={`${g.item}-${i}`} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderColor: 'rgba(255,255,255,0.06)' }}>
              <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: INK.body }}>{g.item}</Text>
              <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.meta, color: INK.meta, fontVariant: ['tabular-nums'] }}>{g.quantity}</Text>
            </View>
          ))}
        </View>
      </Section>

      <Section title="Method" style={{ marginTop: 14 }}>
        <View style={{ gap: 16, paddingHorizontal: 2 }}>
          {r.steps.map((s, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
              <Text style={{ width: 24, fontSize: 16, lineHeight: 23, fontFamily: t.font.family.metric, color: INK.meta, fontVariant: ['tabular-nums'] }}>{i + 1}</Text>
              <Text style={{ flex: 1, fontSize: 16, lineHeight: 23, color: INK.body }}>{s}</Text>
            </View>
          ))}
        </View>
      </Section>

      <Section title="Why it helps" style={{ marginTop: 14 }}>
        <View style={{ gap: 8, paddingHorizontal: 2 }}>
          <Text style={{ fontSize: 16, lineHeight: 23, color: INK.body }}>{r.explanation}</Text>
          {by ? <Text style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>{by}</Text> : null}
        </View>
      </Section>
    </>
  );
}

/** The original and the study it discusses, opened in the in-app browser. */
function Sources({ it }: { it: AwarenessItem }) {
  const t = useTheme();
  const rows = [
    it.source ? { key: 'source', label: it.kind === 'research' ? 'Read original' : 'View source', name: it.source.name, url: it.source.url } : null,
    it.study ? { key: 'study', label: 'Read study', name: it.study.name, url: it.study.url } : null,
  ].filter((r): r is { key: string; label: string; name: string; url: string | null } => !!r);
  if (!rows.length) return null;
  return (
    <Section title="Sources" style={{ marginTop: 14, gap: 6 }}>
      <View style={{ paddingHorizontal: 2 }}>
        {rows.map((r, i) => (
          <PressableScale
            key={r.key}
            accessibilityRole="link"
            accessibilityLabel={`${r.label}: ${r.name}`}
            disabled={!r.url}
            onPress={() => openSource(r.url)}
            haptic="selection"
            scaleTo={0.985}
            style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderColor: 'rgba(255,255,255,0.06)' }}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: r.url ? ACCENT.ink : INK.title }}>{r.label}</Text>
              <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>
                {r.name}
              </Text>
            </View>
            {r.url ? <Icon name="arrowUpRight" size={16} color={ACCENT.ink} /> : null}
          </PressableScale>
        ))}
      </View>
    </Section>
  );
}

/**
 * One Awareness item: a specialist video, a conference session, a podcast
 * (opened at the chapter that answers your question), a recipe, or a paper.
 * Who is speaking, where it was published, and the line that it is
 * awareness, not diagnosis.
 */
export default function AwarenessItemScreen() {
  const t = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; at?: string }>();
  const q = useAwarenessItem(String(params.id ?? ''));
  const it = q.data;
  const at = Math.max(0, Number(params.at) || 0);
  const chapterAt = it?.chapters.find((c) => c.atSeconds === at && at > 0) ?? null;
  const perspective = !!it?.section && PERSPECTIVE_SECTIONS.includes(it.section);

  return (
    <FrostPage scene="awareness" title={it ? AWARENESS_FORMAT_LABEL[it.format] : 'Awareness'} fallback="/" onRefresh={() => q.refetch()}>
      {q.isError && !it ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? (
        <SkeletonOut style={{ gap: 16 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
          <Skeleton width="45%" height={14} />
          <Skeleton width="85%" height={30} />
          <Skeleton width="55%" height={14} />
          <Skeleton height={210} radius={26} style={{ marginTop: 4 }} />
          <Skeleton height={16} />
          <Skeleton height={16} />
          <Skeleton width="70%" height={16} />
        </SkeletonOut>
      ) : null}
      {q.isSuccess && !it ? <EmptyState icon="document" title="This isn't here any more" body="It may have been updated or removed." action={{ label: 'Go back', onPress: () => router.back() }} /> : null}

      {it ? (
        <>
          <Enter style={{ gap: 8, paddingHorizontal: 2 }}>
            {/* The words stay neutral; lavender (health information) is carried by the glyph. */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Icon name={KIND_ICON[it.kind] ?? 'document'} size={15} color={TONE.calm.ink} />
              <Text numberOfLines={2} style={{ flex: 1, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.muted }}>
                {cardMeta(it)}
                {it.sample ? ' · Sample' : ''}
              </Text>
            </View>
            <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
              {it.title}
            </Text>
            <Facts
              lines={2}
              items={[
                it.durationSeconds ? `${Math.max(1, Math.round(it.durationSeconds / 60))} min` : null,
                it.recipe ? `Serves ${it.recipe.servings}` : null,
                it.recipe ? `${it.recipe.minutes} min to make` : null,
                it.kind === 'conference' ? dateLine(it.date) : null,
                it.language !== 'en' ? `In ${languageName(it.language)}` : null,
              ]}
            />
            {chapterAt ? <Pill label={`From the chapter: ${chapterAt.title}`} icon="play" /> : null}
          </Enter>

          {it.videoUrl && it.durationSeconds ? (
            <ClockPlayer videoUrl={it.videoUrl} durationSeconds={it.durationSeconds} chapters={it.chapters} startAt={at} aspect={16 / 9} posterUrl={it.posterUrl} />
          ) : it.posterUrl ? (
            <Cover uri={it.posterUrl} height={210} radius={26}>
              {it.kind !== 'recipe' && it.kind !== 'research' ? (
                <View style={{ position: 'absolute', left: 16, right: 16, bottom: 14 }}>
                  <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>The recording is on its way. The summary and sources are below.</Text>
                </View>
              ) : null}
            </Cover>
          ) : null}

          {it.speaker || it.panel.length ? (
            <Enter index={2} style={{ gap: 14, paddingHorizontal: 2 }}>
              {(it.speaker ? 1 : 0) + it.panel.length > 1 ? <SectionLabel title="Speakers" /> : null}
              {it.speaker ? <Speaker s={it.speaker} /> : null}
              {it.panel.map((s, i) => (
                <View key={s.id} style={it.speaker || i ? { borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.06)', paddingTop: 14 } : null}>
                  <Speaker s={s} />
                </View>
              ))}
            </Enter>
          ) : null}

          {it.summary ? (
            <Enter index={3}>
              <Summary text={it.summary} />
            </Enter>
          ) : null}
          {it.kind === 'research' ? <Facts items={[it.publication, it.year ? String(it.year) : null]} style={{ marginHorizontal: 2 }} /> : null}
          {perspective ? <PerspectiveNote /> : null}

          {it.recipe ? <Recipe r={it.recipe} by={it.speaker ? `${it.speaker.name}, ${it.speaker.role}` : null} /> : null}

          {it.kind === 'research' && it.source?.url ? <NeuButton label="Read original" icon="arrowUpRight" iconAfter wellIcon height={54} onPress={() => openSource(it.source?.url)} /> : <Sources it={it} />}

          {it.topics.length ? (
            <Section title="More on this" style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {it.topics.map((tp) => (
                  <NeuButton key={tp.slug} label={tp.title} height={44} onPress={() => router.push({ pathname: '/awareness/topic/[slug]', params: { slug: tp.slug } })} />
                ))}
              </View>
            </Section>
          ) : null}

          {it.chapters.length && !it.videoUrl ? (
            <Section title="Chapters" style={{ marginTop: 14, gap: 6 }}>
              <View style={{ paddingHorizontal: 2 }}>
                {it.chapters.map((c, i) => (
                  <View key={c.atSeconds} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderColor: 'rgba(255,255,255,0.06)' }}>
                    <Text style={{ width: 48, fontSize: 13, fontFamily: t.font.family.meta, color: INK.meta, fontVariant: ['tabular-nums'] }}>{mmss(c.atSeconds)}</Text>
                    <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: INK.body }}>{c.title}</Text>
                  </View>
                ))}
              </View>
            </Section>
          ) : null}

          <Text style={{ marginTop: 14, marginHorizontal: 2, fontSize: 13, lineHeight: 19, color: INK.meta }}>{AWARENESS_NOTICE}</Text>
        </>
      ) : null}
    </FrostPage>
  );
}
