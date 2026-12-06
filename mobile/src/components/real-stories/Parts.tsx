import {
  LIFE_STORY_THEME_LABEL,
  MILESTONE_TRUST_LABEL,
  type LifeStoryCard,
  type LifeStoryHelped,
  type LifeStoryMilestone,
  type MilestoneTrust,
  type MyLifeStoryStatus,
} from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, type Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { ACCENT, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Avatar, PressableScale, Text } from '@/components/ui';
import { formatRelative } from '@/lib/format';
import { useTheme } from '@/theme';

export const HAIRLINE = 'rgba(255,255,255,0.06)';
/** Under loading media. */
export const TILE = '#16171B';
/** Where "Support near you" leads: free, confidential helplines in every country. */
export const SUPPORT_URL = 'https://findahelpline.com';

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

// ---------------------------------------------------------------- dates (viewer locale, viewer time zone)

const yearIn = (d: Date, timeZone?: string) => {
  try {
    return d.toLocaleDateString('en-US', { year: 'numeric', timeZone });
  } catch {
    return String(d.getFullYear());
  }
};

/** "12 Nov" (with the year when it isn't this year), in the viewer's locale and time zone. */
export function storyDate(iso: string | null | undefined, timeZone?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const sameYear = yearIn(d, timeZone) === yearIn(new Date(), timeZone);
  try {
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric', timeZone });
  } catch {
    return d.toLocaleDateString();
  }
}

/** "Member since 2024". */
export function memberSince(iso: string | null | undefined, timeZone?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : `Member since ${yearIn(d, timeZone)}`;
}

const utcDate = (localDate: string) => {
  const [y, m, d] = localDate.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
};

/** "12 Mar 2024" for a milestone's own local date (no time-zone shifting). */
export function milestoneDate(localDate: string): string {
  return utcDate(localDate).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "March" (or "March 2024" when it isn't this year) for "since March". */
export function sinceMonth(localDate: string | null): string | null {
  if (!localDate) return null;
  const d = utcDate(localDate);
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  return d.toLocaleDateString(undefined, { month: 'long', year: sameYear ? undefined : 'numeric', timeZone: 'UTC' });
}

/** "saved 5 min ago", "saved yesterday". */
export function savedAgo(iso: string | null | undefined): string {
  if (!iso) return 'saved';
  const rel = formatRelative(iso);
  return `saved ${/^\d/.test(rel) ? rel : rel.charAt(0).toLowerCase() + rel.slice(1)}`;
}

/** Keeps a number on the same line as its unit in titles ("5 km", "21.1 km", "10 minutes"). */
export const keepUnits = (text: string) => text.replace(/(\d) (km|mi|m|kg|min|minutes|hours|days|weeks|months|years|steps)\b/g, '$1\u00A0$2');

export const readTime = (minutes: number) => `${Math.max(1, Math.round(minutes))} min read`;

/** "Asha · Pune · 50s" from what the author chose to show. */
export function authorLine(s: Pick<LifeStoryCard, 'author'>, withName = true): string {
  return [withName ? s.author.displayName : null, s.author.place, s.author.ageRange].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- trust

const TRUST_ICON: Record<MilestoneTrust, IconName> = { checked: 'check', recorded: 'bookmark', self_reported: 'edit' };

/** Sage only for checked movement; the words always say which kind it is. */
export const trustInk = (trust: MilestoneTrust) => (trust === 'checked' ? TONE.reward.ink : INK.muted);

/** "✓ Checked movement", "Recorded in FitCraft", "Self-reported": a mark and its words. */
export function TrustMark({ trust }: { trust: MilestoneTrust }) {
  const t = useTheme();
  const ink = trustInk(trust);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Icon name={TRUST_ICON[trust]} size={13} color={ink} />
      <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: ink }}>{MILESTONE_TRUST_LABEL[trust]}</Text>
    </View>
  );
}

/** What each mark means, in plain words, under every timeline. */
export function TrustLegend({ name }: { name: string }) {
  const t = useTheme();
  const rows: { trust: MilestoneTrust; label: string; body: string }[] = [
    { trust: 'checked', label: 'Checked movement', body: 'confirmed by GPS or a device.' },
    { trust: 'recorded', label: 'Recorded in FitCraft', body: 'logged in the app.' },
    { trust: 'self_reported', label: 'Self-reported', body: `in ${name}'s words.` },
  ];
  return (
    <View accessible accessibilityLabel={rows.map((r) => `${r.label}: ${r.body}`).join(' ')} style={{ gap: 6, paddingTop: 4 }}>
      {rows.map((r) => (
        <View key={r.trust} style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ paddingTop: 2 }}>
            <Icon name={TRUST_ICON[r.trust]} size={13} color={trustInk(r.trust)} />
          </View>
          <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: INK.meta }}>
            <Text style={{ fontSize: 13, lineHeight: 18, fontFamily: t.font.family.medium, color: INK.body }}>{r.label}:</Text> {r.body}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The milestones as a timeline: date, what happened, and how it is known. */
export function MilestoneTimeline({ items }: { items: LifeStoryMilestone[] }) {
  const t = useTheme();
  return (
    <View>
      {items.map((m, i) => {
        const last = i === items.length - 1;
        const checked = m.trust === 'checked';
        return (
          <View key={`${m.key}-${i}`} accessible accessibilityLabel={`${milestoneDate(m.date)}. ${m.title}${m.detail ? `. ${m.detail}` : ''}. ${MILESTONE_TRUST_LABEL[m.trust]}`} style={{ flexDirection: 'row', gap: 14 }}>
            <View style={{ width: 30, alignItems: 'center' }}>
              <View style={[styles.node, { backgroundColor: checked ? TONE.reward.soft : 'rgba(255,255,255,0.06)' }]}>
                <Icon name={TRUST_ICON[m.trust]} size={14} color={trustInk(m.trust)} />
              </View>
              {last ? null : <View style={{ flex: 1, width: 1, marginVertical: 4, backgroundColor: 'rgba(255,255,255,0.1)' }} />}
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 3, paddingBottom: last ? 0 : 20 }}>
              <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta, fontVariant: ['tabular-nums'] }}>{milestoneDate(m.date)}</Text>
              <Text style={{ fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>{m.title}</Text>
              {m.detail ? <Text style={{ fontSize: 14, lineHeight: 20, color: INK.muted }}>{m.detail}</Text> : null}
              <TrustMark trust={m.trust} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** The headline fact, e.g. "✓ 214 active days": sage when checked, and named when it isn't. */
export function HighlightChip({ label, trust, onPhoto }: { label: string; trust: MilestoneTrust; onPhoto?: boolean }) {
  const t = useTheme();
  const checked = trust === 'checked';
  const text = checked ? label : `${label} · ${MILESTONE_TRUST_LABEL[trust]}`;
  return (
    <View
      accessible
      accessibilityLabel={`${label}. ${MILESTONE_TRUST_LABEL[trust]}`}
      style={[
        styles.chip,
        checked ? { backgroundColor: TONE.reward.soft, borderColor: 'rgba(163,221,180,0.32)' } : null,
        onPhoto ? { backgroundColor: 'rgba(14,15,18,0.66)', borderColor: checked ? 'rgba(163,221,180,0.4)' : 'rgba(255,255,255,0.18)' } : null,
      ]}
    >
      <Icon name={TRUST_ICON[trust]} size={13} color={trustInk(trust)} />
      <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: checked ? TONE.reward.ink : INK.body }}>
        {text}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------- safety

const SUPPORT_TOPICS = /eat|food|anorex|bulim|binge|purg|starv|weight|body image|mental|depress|anxi|panic|suicid|self[- ]?harm|grief|trauma|ptsd|addict|alcohol|burnout/i;

/** Notes about eating, weight or mental health get a way to find support. */
export const needsSupportLink = (note: string) => SUPPORT_TOPICS.test(note);

export function openSupport() {
  void WebBrowser.openBrowserAsync(SUPPORT_URL).catch(() => undefined);
}

/** The author's content note, shown before the story, in the warning colour, with support when it helps. */
export function ContentNote({ note }: { note: string }) {
  const t = useTheme();
  const support = needsSupportLink(note);
  return (
    <View accessibilityRole="summary" style={styles.note}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ paddingTop: 2 }}>
          <Icon name="alert" size={18} color={t.colors.warning} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.semibold, color: t.colors.warning }}>Content note</Text>
          <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>{note}</Text>
        </View>
      </View>
      {support ? (
        <PressableScale accessibilityRole="link" accessibilityLabel="Support near you. Opens a list of free helplines in your country" onPress={openSupport} haptic="selection" style={styles.supportLink}>
          <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: ACCENT.ink }}>Support near you</Text>
          <Icon name="arrowUpRight" size={15} color={ACCENT.ink} />
        </PressableScale>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- what helped

const HELPED_ICON: Record<LifeStoryHelped['type'], IconName> = {
  club: 'users',
  challenge: 'swords',
  personal_challenge: 'target',
  course: 'play',
  pact: 'handshake',
  marathon: 'trophy',
};
const HELPED_ACTION: Record<LifeStoryHelped['type'], string> = {
  club: 'Join',
  challenge: 'Join',
  personal_challenge: 'Join',
  course: 'Start',
  pact: 'Open',
  marathon: 'Join',
};

export function helpedHref(h: LifeStoryHelped): Href {
  switch (h.type) {
    case 'club':
      return `/clubs/${h.slug ?? h.id}`;
    case 'challenge':
      return `/challenges/${h.slug ?? h.id}`;
    case 'personal_challenge':
      return `/challenges/join/${h.id}`;
    case 'course':
      return `/courses/${h.slug ?? h.id}`;
    case 'pact':
      return `/pacts/${h.id}`;
    case 'marathon':
      return `/challenges/marathon/${h.id}`;
  }
}

/** One thing that helped: what it is, whether the author finished it, and a way in. */
export function HelpedRow({ h, action = true }: { h: LifeStoryHelped; action?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const verb = HELPED_ACTION[h.type];
  return (
    <View style={{ minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
      <View style={styles.well}>
        <Icon name={HELPED_ICON[h.type]} size={20} color={INK.muted} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
          {h.title}
        </Text>
        {h.subtitle ? (
          <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>
            {h.subtitle}
          </Text>
        ) : null}
        {h.finished ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Icon name="check" size={13} color={TONE.reward.ink} />
            <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: TONE.reward.ink }}>Finished</Text>
          </View>
        ) : null}
      </View>
      {action ? <NeuButton label={verb} height={44} accessibilityLabel={`${verb}: ${h.title}`} onPress={() => router.push(helpedHref(h))} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- lists and hero

/** Rows straight on the page with hairlines between them. */
export function HairlineList({ children, style }: { children: ReactNode[]; style?: StyleProp<ViewStyle> }) {
  const rows = children.filter(Boolean);
  return (
    <View style={style}>
      {rows.map((row, i) => (
        <View key={i} style={i ? { borderTopWidth: 1, borderTopColor: HAIRLINE } : null}>
          {row}
        </View>
      ))}
    </View>
  );
}

/** A story's cover, or a quiet book mark when there is none. */
export function StoryThumb({ uri, width = 64, height = 80 }: { uri: string | null; width?: number; height?: number }) {
  return (
    <View style={{ width, height, borderRadius: 16, overflow: 'hidden', backgroundColor: TILE, alignItems: 'center', justifyContent: 'center' }}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} accessibilityIgnoresInvertColors /> : <Icon name="book" size={22} color={INK.faint} />}
    </View>
  );
}

/** One story in a list: cover, title, author and reading time, one line of summary. */
export function StoryRow({ s, onPress }: { s: LifeStoryCard; onPress: () => void }) {
  const t = useTheme();
  const meta = `${s.author.displayName} · ${readTime(s.readMinutes)}${s.isDemo ? ' · Sample' : ''}`;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${s.title}. ${meta}. ${s.summary}`}
      accessibilityHint="Opens the story"
      onPress={onPress}
      scaleTo={0.985}
      haptic="light"
      style={{ minHeight: 104, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}
    >
      <StoryThumb uri={s.coverUrl} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text numberOfLines={2} style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>
          {keepUnits(s.title)}
        </Text>
        {/* Two lines, so "Sample" is never cut off. */}
        <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>
          {meta}
        </Text>
        {s.summary ? (
          <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 19, color: INK.muted }}>
            {s.summary}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}

export function StoryList({ items, onOpen }: { items: LifeStoryCard[]; onOpen: (s: LifeStoryCard) => void }) {
  return <HairlineList>{items.map((s) => <StoryRow key={s.id} s={s} onPress={() => onOpen(s)} />)}</HairlineList>;
}

/** Story of the week: the cover at 4:5 fading into the words, the author, one quote and the headline fact. */
export function StoryHero({ s, onPress, label = 'Story of the week' }: { s: LifeStoryCard; onPress: () => void; label?: string }) {
  const t = useTheme();
  const meta = `${LIFE_STORY_THEME_LABEL[s.theme]} · ${readTime(s.readMinutes)}`;
  const who = authorLine(s);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${s.title}. ${meta}. By ${who}.${s.quote ? ` "${s.quote}"` : ''}${s.highlight ? ` ${s.highlight.label}, ${MILESTONE_TRUST_LABEL[s.highlight.trust]}.` : ''}${s.isDemo ? ' Sample story.' : ''}`}
      accessibilityHint="Opens the story"
      onPress={onPress}
      scaleTo={0.985}
      haptic="light"
    >
      <View style={{ aspectRatio: 4 / 5, borderRadius: 32, overflow: 'hidden', backgroundColor: '#1C1E23', borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' }}>
        {s.coverUrl ? (
          <Image source={{ uri: s.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} accessibilityIgnoresInvertColors />
        ) : (
          <LinearGradient colors={['#2A2D34', '#1C1E23']} style={StyleSheet.absoluteFill} />
        )}
        <LinearGradient colors={['rgba(14,15,18,0.45)', 'rgba(14,15,18,0)', 'rgba(14,15,18,0.55)', 'rgba(14,15,18,0.94)']} locations={[0, 0.22, 0.52, 1]} style={StyleSheet.absoluteFill} />
        <View style={{ position: 'absolute', top: 16, left: 16, right: 16, flexDirection: 'row', gap: 8 }}>
          <View style={styles.photoPill}>
            <Icon name="book" size={13} color={TONE.social.ink} />
            <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.semibold, color: INK.title }}>{label}</Text>
          </View>
          {s.isDemo ? (
            <View style={styles.photoPill}>
              <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.body }}>Sample</Text>
            </View>
          ) : null}
        </View>
        <View style={{ position: 'absolute', left: 20, right: 20, bottom: 20, gap: 10 }}>
          <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.body }}>{meta}</Text>
          <Text numberOfLines={3} style={{ fontSize: 26, lineHeight: 31, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: INK.title }}>
            {keepUnits(s.title)}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Avatar name={s.author.displayName} url={s.author.avatarUrl} size={28} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, lineHeight: 19, color: INK.body }}>
              {who}
            </Text>
          </View>
          {s.quote ? (
            <Text numberOfLines={2} style={{ fontSize: 15, lineHeight: 22, color: INK.title }}>
              “{s.quote}”
            </Text>
          ) : null}
          {s.highlight ? <HighlightChip label={s.highlight.label} trust={s.highlight.trust} onPhoto /> : null}
        </View>
      </View>
    </PressableScale>
  );
}

// ---------------------------------------------------------------- your story

interface MineLook {
  icon: IconName;
  title: string;
  body?: string;
  action?: string;
  href: Href;
}

/** What to say about your own story, by its state. Null when there is nothing to offer. */
export function mineLook(m: MyLifeStoryStatus): MineLook | null {
  const editHref: Href = m.storyId ? { pathname: '/real-stories/write', params: { id: m.storyId } } : '/real-stories/write';
  switch (m.state) {
    case 'none': {
      if (!m.eligible) return { icon: 'book', title: 'Share your story', body: 'How FitCraft changed your life, in your words.', href: '/real-stories/write' };
      const since = sinceMonth(m.since);
      return {
        icon: 'book',
        title: 'Your story could help someone start',
        body: since ? `You've moved on ${m.activeDays.toLocaleString()} days since ${since}. Your story could help someone start.` : `You've moved on ${m.activeDays.toLocaleString()} days. Your story could help someone start.`,
        action: 'Start writing',
        href: '/real-stories/write',
      };
    }
    case 'draft':
      return { icon: 'edit', title: 'Continue your story', body: savedAgo(m.updatedAt).replace(/^s/, 'S'), href: editHref };
    case 'in_review':
      return { icon: 'clock', title: 'With our team', body: 'Usually within 2 days', href: '/real-stories/mine' };
    case 'needs_changes':
      return { icon: 'info', title: "One change needed before it's published", action: 'Open', href: '/real-stories/mine' };
    case 'published':
      return { icon: 'book', title: 'Your story', body: `${m.reads.toLocaleString()} ${m.reads === 1 ? 'read' : 'reads'} · ${m.helpedCount.toLocaleString()} found it helpful`, href: '/real-stories/mine' };
    case 'removed':
      return { icon: 'info', title: "Your story isn't shown", body: 'Our team removed it. Open to see your options.', href: '/real-stories/mine' };
  }
}

/** "Story of the week": a small mark in the stories colour, with its words. */
export function WeekMark() {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Icon name="award" size={14} color={TONE.social.ink} />
      <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: TONE.social.ink }}>Story of the week</Text>
    </View>
  );
}

/** "Your story": the invitation, the draft to continue, or how it is doing. `featured` adds the Story of the week mark. */
export function MyStoryRow({ m, featured }: { m: MyLifeStoryStatus; featured?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const look = mineLook(m);
  if (!look) return null;
  const week = !!featured && m.state === 'published';
  const go = () => router.push(look.href);
  const text = (
    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
      <Text style={{ fontSize: 16, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>{look.title}</Text>
      {week ? <WeekMark /> : null}
      {look.body ? <Text style={{ fontSize: look.action ? 15 : 13, lineHeight: look.action ? 21 : 17, color: look.action ? INK.body : INK.meta }}>{look.body}</Text> : null}
    </View>
  );
  const well = (
    <View style={[styles.well, { backgroundColor: TONE.social.soft }]}>
      <Icon name={look.icon} size={20} color={TONE.social.ink} />
    </View>
  );
  if (look.action) {
    return (
      <View style={{ gap: 14, paddingVertical: 6 }}>
        <View style={{ flexDirection: 'row', gap: 14 }}>
          {well}
          {text}
        </View>
        <NeuButton label={look.action} icon={m.state === 'none' ? 'edit' : 'arrowRight'} iconAfter={m.state !== 'none'} wellIcon height={52} accessibilityLabel={`${look.action}: ${look.title}`} onPress={go} />
      </View>
    );
  }
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={[look.title, week ? 'Story of the week' : null, look.body].filter(Boolean).join('. ')} onPress={go} scaleTo={0.985} haptic="light" style={{ minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
      {well}
      {text}
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  node: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 11, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.04)', alignSelf: 'flex-start' },
  note: { gap: 6, padding: 16, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,122,69,0.28)', backgroundColor: 'rgba(255,122,69,0.06)' },
  supportLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginLeft: 28 },
  well: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  photoPill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 11, borderRadius: 15, backgroundColor: 'rgba(14,15,18,0.66)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
});
