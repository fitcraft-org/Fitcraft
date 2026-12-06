import { AWARENESS_FORMAT_LABEL, LANGUAGE_NAME, PERSPECTIVE_NOTICE, type AwarenessCard, type ClassLanguage, type TopicPlan } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { forwardRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputInstance, type TextStyle } from 'react-native';

import { INK, Pill, PressCard } from '@/components/activity/Parts';
import { CardFooter, CardHeader, MediaHeader } from '@/components/frost/CardParts';
import { ACCENT, GlassCard, NeuButton, TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { mmss } from '@/components/media/ClockPlayer';
import { Avatar, PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme';

const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

/** Opens an original source in the in-app browser. */
export function openSource(url: string | null | undefined) {
  if (url) void WebBrowser.openBrowserAsync(url).catch(() => undefined);
}

export const languageName = (code: string) => LANGUAGE_NAME[code as ClassLanguage] ?? code.toUpperCase();

/** "Dermatologist · Specialist video", "Conference session · FitCraft Health Summit". */
export function cardMeta(c: AwarenessCard) {
  if (c.kind === 'conference') return [AWARENESS_FORMAT_LABEL[c.format], c.organiser].filter(Boolean).join(' · ');
  if (c.kind === 'podcast') return [AWARENESS_FORMAT_LABEL[c.format], c.speaker?.name].filter(Boolean).join(' · ');
  if (c.kind === 'research') return [c.publication, c.year].filter(Boolean).join(' · ');
  if (c.section === 'ayurveda' || c.section === 'yoga') return [c.speaker?.role, AWARENESS_FORMAT_LABEL[c.format], c.language !== 'en' ? languageName(c.language) : null].filter(Boolean).join(' · ');
  return [c.speaker?.role ?? c.subject, AWARENESS_FORMAT_LABEL[c.format]].filter(Boolean).join(' · ');
}

/** Who is behind an item, for the first quiet line of a row: a role, an organiser, a host or a journal. */
export function cardWho(c: AwarenessCard): string | null {
  if (c.kind === 'conference') return c.organiser ?? null;
  if (c.kind === 'podcast') return c.speaker?.name ?? null;
  if (c.kind === 'research') return [c.publication, c.year].filter(Boolean).join(' · ') || null;
  return c.speaker?.role ?? c.subject ?? null;
}

/** What an item is, for the second quiet line of a row: "Specialist video", "Practitioner talk · Hindi". */
export function cardWhat(c: AwarenessCard): string {
  const spoken = (c.section === 'ayurveda' || c.section === 'yoga') && c.language !== 'en' ? languageName(c.language) : null;
  return [AWARENESS_FORMAT_LABEL[c.format], spoken].filter(Boolean).join(' · ');
}

/** "Search a health concern": the page's front door, directly under the dots. */
export const SearchBar = forwardRef<TextInputInstance, { value: string; onChange: (v: string) => void; onSubmit: () => void; onClear: () => void; onFocus?: () => void; onBlur?: () => void; focused?: boolean }>(function SearchBar(
  { value, onChange, onSubmit, onClear, onFocus, onBlur, focused },
  ref,
) {
  const t = useTheme();
  return (
    <View style={[styles.search, focused ? { borderColor: 'rgba(141,187,255,0.55)' } : null]}>
      <Icon name="search" size={18} color={focused ? ACCENT.ink : INK.muted} />
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        onFocus={onFocus}
        onBlur={onBlur}
        placeholder="Search a health concern"
        placeholderTextColor={INK.faint}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel="Search a health concern: a symptom, condition or question"
        style={[{ flex: 1, minWidth: 0, fontSize: 16, fontFamily: t.font.family.regular, color: INK.title, position: 'relative', zIndex: 1 }, noWebOutline]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear the search" hitSlop={10} onPress={onClear} style={styles.clear}>
          <Icon name="close" size={14} color={INK.title} />
        </Pressable>
      ) : null}
    </View>
  );
});

/**
 * A row of choice chips that scrolls edge to edge (filters, topics). The
 * chosen one is a solid light chip; the rest are quiet outlines.
 */
export function ChoiceChips<K extends string>({ options, value, onChange, label }: { options: readonly { key: K; label: string }[]; value: K; onChange: (k: K) => void; label: string }) {
  const t = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={label} style={{ marginHorizontal: -20, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            hitSlop={{ top: 4, bottom: 4 }}
            onPress={() => {
              if (on) return;
              void Haptics.selectionAsync().catch(() => undefined);
              onChange(o.key);
            }}
            style={{ height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', borderWidth: 1, borderColor: on ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.12)', backgroundColor: on ? INK.title : 'rgba(255,255,255,0.03)' }}
          >
            <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? '#06121F' : INK.body }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A poster with its length in the corner and a quiet play mark. */
export function Thumb({ uri, seconds, width, height, play = true, icon }: { uri: string | null; seconds: number | null; width: number | `${number}%`; height: number; play?: boolean; icon?: IconName }) {
  const t = useTheme();
  return (
    <View style={{ width, height, borderRadius: 16, overflow: 'hidden', backgroundColor: '#16171B' }}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} /> : null}
      {!uri && icon ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Icon name={icon} size={22} color={INK.muted} />
        </View>
      ) : null}
      {play && uri ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <View style={styles.playDot}>
            <Icon name="play" size={12} color={INK.title} filled />
          </View>
        </View>
      ) : null}
      {seconds ? (
        <View style={styles.badge}>
          <Text style={{ fontSize: 13, lineHeight: 16, fontFamily: t.font.family.medium, color: INK.title, fontVariant: ['tabular-nums'] }}>{mmss(seconds)}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** One item in a list: poster, the question or title, and who and what it is. */
export function ItemRow({ c, onPress, trailing }: { c: AwarenessCard; onPress: () => void; trailing?: React.ReactNode }) {
  const t = useTheme();
  const research = c.kind === 'research';
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={`${c.title}. ${cardMeta(c)}${c.durationSeconds ? `, ${Math.round(c.durationSeconds / 60)} minutes` : ''}${c.sample ? ', sample' : ''}`} onPress={onPress} scaleTo={0.985} haptic="light" style={{ minHeight: 96, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
      <Thumb uri={c.posterUrl} seconds={c.durationSeconds} width={112} height={72} play={!research} icon={research ? 'document' : c.kind === 'podcast' ? 'mic' : 'play'} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
          {c.title}
        </Text>
        {/* Who, then what: each on its own line, so nothing wraps and "Sample" never hangs alone. */}
        {cardWho(c) ? (
          <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.muted }}>
            {cardWho(c)}
          </Text>
        ) : null}
        <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>
          {cardWhat(c)}
          {c.sample ? ' · Sample' : ''}
        </Text>
        {trailing}
      </View>
    </PressableScale>
  );
}

/** A list of items straight on the page, with hairlines between them. */
export function ItemList({ items, onOpen, trailing }: { items: AwarenessCard[]; onOpen: (c: AwarenessCard) => void; trailing?: (c: AwarenessCard) => React.ReactNode }) {
  return (
    <View>
      {items.map((c, i) => (
        <View key={c.id} style={{ borderTopWidth: i ? 1 : 0, borderColor: 'rgba(255,255,255,0.06)' }}>
          <ItemRow c={c} onPress={() => onOpen(c)} trailing={trailing?.(c)} />
        </View>
      ))}
    </View>
  );
}

/** The featured session: a wide poster that fades into the card, the topic, who is speaking, then the organiser and date. */
export function FeaturedCard({ c, onPress, label, tone }: { c: AwarenessCard; onPress: () => void; label?: string; /** Only the one hero of a page takes a tone. */ tone?: Tone }) {
  const t = useTheme();
  const when = c.date ? new Date(c.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  const where = [c.organiser, when].filter(Boolean).join(' · ');
  return (
    <PressCard onPress={onPress} label={`${c.title}. ${cardMeta(c)}${c.sample ? ', sample' : ''}`} radius={30} tone={tone} level={tone ? 'hero' : 'card'} blur={false}>
      <MediaHeader uri={c.posterUrl} height={204} radius={30}>
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <View style={[styles.playDot, { width: 54, height: 54, borderRadius: 27 }]}>
            <Icon name="play" size={20} color={INK.title} filled />
          </View>
        </View>
        {c.sample ? (
          <View style={{ position: 'absolute', left: 14, top: 14 }}>
            <Pill onPhoto label="Sample" />
          </View>
        ) : null}
      </MediaHeader>
      <View style={{ marginTop: -30, paddingHorizontal: 20, paddingBottom: where ? 8 : 20, gap: 14 }}>
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.body }}>
            {label ?? AWARENESS_FORMAT_LABEL[c.format]}
            {c.durationSeconds ? ` · ${Math.round(c.durationSeconds / 60)} min` : ''}
          </Text>
          <Text numberOfLines={2} style={{ fontSize: 22, lineHeight: 27, letterSpacing: -0.2, fontFamily: t.font.family.semibold, color: INK.title }}>
            {c.title}
          </Text>
        </View>
        {c.speaker ? <CardHeader leading={c.speaker.avatarUrl ? <Avatar name={c.speaker.name} url={c.speaker.avatarUrl} size={40} /> : undefined} icon={c.kind === 'conference' || c.kind === 'podcast' ? 'mic' : 'user'} tone={tone} title={c.speaker.name} meta={c.speaker.role} /> : null}
        {where ? <CardFooter quiet label={where} lines={2} tone={tone ?? 'action'} /> : null}
      </View>
    </PressCard>
  );
}

/** Evidence: a paper or clinical guidance with its publication and year, and Read original. */
export function ResearchCard({ c }: { c: AwarenessCard }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 14, paddingVertical: 14 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.calm.soft }}>
        <Icon name="document" size={19} color={TONE.calm.ink} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.meta }}>{AWARENESS_FORMAT_LABEL[c.format]}</Text>
        <Text style={{ fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>{c.title}</Text>
        <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>{[c.publication, c.year].filter(Boolean).join(' · ')}</Text>
        {c.source?.url ? (
          <PressableScale accessibilityRole="link" accessibilityLabel={`Read the original: ${c.title}`} onPress={() => openSource(c.source?.url)} haptic="selection" hitSlop={8} style={{ minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
            <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: t.font.family.semibold, color: ACCENT.ink }}>Read original</Text>
            <Icon name="arrowUpRight" size={14} color={ACCENT.ink} />
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

/** When to see a doctor: plain warning signs, in the warning colour, never hidden. */
export function RedFlags({ items }: { items: string[] }) {
  const t = useTheme();
  if (!items.length) return null;
  return (
    <GlassCard radius={26} style={{ padding: 20, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="alert" size={19} color={t.colors.warning} />
        <Text accessibilityRole="header" style={{ fontSize: 18, lineHeight: 23, fontFamily: t.font.family.semibold, color: t.colors.warning }}>
          When to see a doctor
        </Text>
      </View>
      {items.map((f) => (
        <View key={f} style={{ flexDirection: 'row', gap: 10 }}>
          <Text style={{ fontSize: 15, lineHeight: 22, color: INK.muted }}>–</Text>
          <Text style={{ flex: 1, fontSize: 15, lineHeight: 22, color: INK.body }}>{f}</Text>
        </View>
      ))}
    </GlassCard>
  );
}

/** Traditional perspectives carry this line under them. */
export function PerspectiveNote() {
  return <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 19, color: INK.meta }}>{PERSPECTIVE_NOTICE}</Text>;
}

/** FitCraft Transformation Plans: the matching programme, last. */
export function PlanCard({ plan }: { plan: TopicPlan }) {
  const t = useTheme();
  const router = useRouter();
  const open = () => router.push(plan.programSlug ? `/clubs/program/${plan.programSlug}` : `/clubs/${plan.clubSlug}`);
  return (
    <GlassCard radius={26} style={{ padding: 20, gap: 16 }}>
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 19, lineHeight: 24, fontFamily: t.font.family.semibold, color: INK.title }}>{plan.title}</Text>
        <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>{plan.focus}</Text>
        <Text style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>
          {plan.expert} · {plan.days} days · {plan.access === 'free' ? 'Free' : plan.access === 'premium' ? 'Premium' : 'Free discussion, premium programme'}
        </Text>
      </View>
      <NeuButton label="View plan in Clubs" icon="arrowRight" iconAfter wellIcon height={52} onPress={open} />
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  search: { height: 52, borderRadius: 26, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)' },
  clear: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  playDot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(14,15,18,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  badge: { position: 'absolute', right: 6, bottom: 6, paddingHorizontal: 6, height: 22, borderRadius: 7, justifyContent: 'center', backgroundColor: 'rgba(14,15,18,0.7)' },
});
