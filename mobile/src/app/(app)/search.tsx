import type { LifeStoryCard, Reel } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, TextInput, View, useWindowDimensions, type TextStyle } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { mmss } from '@/components/media/ClockPlayer';
import { PersonRow } from '@/components/PersonRow';
import { EmptyState, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { Hairline } from '@/components/vault/VaultUi';
import { SEARCH_MIN_CHARS, SEARCH_TOPICS, useDebounced, useExploreSearch, useRecentSearches, type SearchPerson } from '@/features/search/queries';

const TILE = '#16171B';
const GAP = 8;
const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const firstName = (name: string) => name.split(' ')[0] ?? name;

/** The one field: people, real stories and reels. */
function SearchField({ value, onChange, onSubmit, busy }: { value: string; onChange: (v: string) => void; onSubmit: () => void; busy: boolean }) {
  const [focused, setFocused] = useState(true);
  return (
    <View style={[styles.field, focused ? { borderColor: 'rgba(141,187,255,0.55)' } : null]}>
      <Icon name="search" size={18} color={focused ? ACCENT.ink : INK.muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus
        placeholder="People, stories and reels"
        placeholderTextColor={INK.faint}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Search people, real stories and reels"
        style={[{ flex: 1, minWidth: 0, fontSize: 16, fontFamily: font.family.regular, color: INK.title }, noWebOutline]}
      />
      {busy ? <ActivityIndicator size="small" color={INK.meta} /> : null}
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear the search" hitSlop={10} onPress={() => onChange('')} style={styles.clear}>
          <Icon name="close" size={14} color={INK.title} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** A wrap of quiet chips; each one starts a search. */
function Chips({ items, onPick }: { items: string[]; onPick: (q: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {items.map((q) => (
        <Pressable
          key={q}
          accessibilityRole="button"
          accessibilityLabel={`Search ${q}`}
          hitSlop={{ top: 4, bottom: 4 }}
          onPress={() => onPick(q)}
          style={({ pressed }) => [styles.chip, pressed ? { backgroundColor: 'rgba(255,255,255,0.08)' } : null]}
        >
          <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: font.family.regular, color: INK.body }}>{q}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** With nothing typed: recent searches (this phone only) and topics to try. */
function Suggestions({ recent, onPick, onClear }: { recent: string[]; onPick: (q: string) => void; onClear: () => void }) {
  return (
    <View style={{ gap: 32 }}>
      {recent.length ? (
        <Enter>
          <View style={{ gap: 14 }}>
            <SectionLabel
              title="Recent"
              style={{ marginHorizontal: 2 }}
              right={
                <Pressable accessibilityRole="button" accessibilityLabel="Clear recent searches" hitSlop={14} onPress={onClear} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: font.family.medium, color: ACCENT.ink }}>Clear</Text>
                </Pressable>
              }
            />
            <Chips items={recent} onPick={onPick} />
          </View>
        </Enter>
      ) : null}
      <Enter index={1}>
        <View style={{ gap: 14 }}>
          <SectionLabel title="Topics" style={{ marginHorizontal: 2 }} />
          <Chips items={SEARCH_TOPICS} onPick={onPick} />
        </View>
      </Enter>
      <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 2 }}>
        <Icon name="lock" size={14} color={INK.meta} />
        <Text style={{ flex: 1, fontSize: 13, lineHeight: 19, fontFamily: font.family.regular, color: INK.meta }}>Searches are never saved to your account. Recent searches stay on this phone.</Text>
      </View>
    </View>
  );
}

/** Loading: a few rows in the shape of the real ones. */
function ResultsSkeleton() {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Searching" style={{ gap: 20, paddingTop: 4 }}>
      <Skeleton width="34%" height={20} radius={8} />
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Skeleton width={50} height={50} radius={25} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="48%" height={16} />
            <Skeleton width="30%" height={13} />
          </View>
        </View>
      ))}
      <Skeleton width="40%" height={20} radius={8} style={{ marginTop: 12 }} />
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <Skeleton width={64} height={80} radius={16} />
        <View style={{ flex: 1, gap: 8, justifyContent: 'center' }}>
          <Skeleton height={16} />
          <Skeleton width="55%" height={13} />
        </View>
      </View>
    </SkeletonOut>
  );
}

/** A real story: its cover, title, and who wrote it. */
function StoryRow({ s, onPress }: { s: LifeStoryCard; onPress: () => void }) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${s.title}. Real story by ${s.author.displayName}, ${s.readMinutes} minute read${s.isDemo ? '. Sample story' : ''}`}
      onPress={onPress}
      scaleTo={0.985}
      haptic="light"
      style={styles.storyRow}
    >
      <View style={styles.cover}>
        {s.coverUrl ? (
          <Image source={{ uri: s.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={s.id} accessibilityIgnoresInvertColors />
        ) : (
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.social.soft }]}>
            <Icon name="book" size={22} color={TONE.social.ink} />
          </View>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text numberOfLines={2} style={{ fontFamily: font.family.semibold, fontSize: 17, lineHeight: 22, color: INK.title }}>
          {s.title}
        </Text>
        {/* Two lines, so "Sample" is never cut off. */}
        <Text numberOfLines={2} style={styles.meta}>
          {s.author.displayName} · {s.readMinutes} min read{s.isDemo ? ' · Sample' : ''}
        </Text>
      </View>
    </PressableScale>
  );
}

/** A reel as a 9:16 poster with its length; a small check when its stats passed the checks. */
function ReelTile({ r, width, onPress }: { r: Reel; width: number; onPress: () => void }) {
  const checked = !!r.stats?.checksPassed;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`Reel by ${r.author.displayName}, ${Math.round(r.video.durationSeconds)} seconds${r.caption ? `. ${r.caption}` : ''}${checked ? '. Stats checked' : ''}${r.isDemo ? '. Sample' : ''}`}
      onPress={onPress}
      scaleTo={0.97}
      haptic="light"
      style={{ width, gap: 6 }}
    >
      <View style={[styles.poster, { width, height: Math.round((width * 16) / 9) }]}>
        {r.video.posterUrl ? (
          <Image source={{ uri: r.video.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={r.id} accessibilityIgnoresInvertColors />
        ) : (
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <Icon name="reel" size={22} color={INK.muted} />
          </View>
        )}
        <View style={styles.duration}>
          <Text style={{ fontFamily: font.family.metric, fontSize: 13, lineHeight: 16, color: INK.title, fontVariant: ['tabular-nums'] }}>{mmss(Math.round(r.video.durationSeconds))}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text numberOfLines={1} style={[styles.meta, { flexShrink: 1 }]}>
          {firstName(r.author.displayName)}
          {r.isDemo ? ' · Sample' : ''}
        </Text>
        {checked ? <Icon name="check" size={13} color={TONE.reward.ink} /> : null}
      </View>
    </PressableScale>
  );
}

function Group({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <SectionLabel title={title} right={String(count)} style={{ marginHorizontal: 2 }} />
      {children}
    </View>
  );
}

/** Search: people, real stories and reels in one field, grouped by kind. */
export default function Search() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [text, setText] = useState('');
  const term = useDebounced(text.trim(), 300);
  const q = useExploreSearch(term);
  const { recent, remember, clear } = useRecentSearches();
  const typed = text.trim();
  const tile = Math.floor((Math.min(width, 560) - 40 - GAP * 2) / 3);

  const pick = (value: string) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setText(value);
    remember(value);
  };
  const open = (href: string) => {
    remember(typed);
    router.push(href);
  };

  let body: React.ReactNode;
  if (!typed) {
    body = <Suggestions recent={recent} onPick={pick} onClear={clear} />;
  } else if (typed.length < SEARCH_MIN_CHARS) {
    body = <Text style={{ marginHorizontal: 2, fontSize: 15, lineHeight: 22, fontFamily: font.family.regular, color: INK.muted }}>Type at least 2 letters to search.</Text>;
  } else if (q.isError && !q.isFetching) {
    body = <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't search right now" />;
  } else if (!q.data) {
    body = <ResultsSkeleton />;
  } else {
    const people = q.data.people as SearchPerson[];
    const { stories, reels } = q.data;
    const total = people.length + stories.length + reels.length;
    const parts = [people.length ? plural(people.length, 'person', 'people') : null, stories.length ? plural(stories.length, 'story', 'stories') : null, reels.length ? plural(reels.length, 'reel', 'reels') : null].filter(Boolean);
    body = !total ? (
      <EmptyState icon="search" title={`No results for “${term}”`} body="Try a first name, a sport like running, or a word from someone's story." />
    ) : (
      <View style={{ gap: 34 }}>
        <Text accessibilityLiveRegion="polite" style={[styles.meta, { marginHorizontal: 2, marginBottom: -20 }]}>
          {parts.join(' · ')}
        </Text>
        {people.length ? (
          <Enter>
            <Group title="People" count={people.length}>
              <View>
                {people.map((p, i) => (
                  <View key={p.id}>
                    {i ? <Hairline inset={62} /> : null}
                    <PersonRow
                      person={p}
                      line={p.isVerifiedExpert ? 'Verified expert' : null}
                      status={p.followStatus === undefined ? undefined : p.followStatus}
                      right={p.followStatus === undefined ? <Icon name="chevronRight" size={16} color={INK.faint} /> : undefined}
                    />
                  </View>
                ))}
              </View>
            </Group>
          </Enter>
        ) : null}
        {stories.length ? (
          <Enter index={1}>
            <Group title="Real stories" count={stories.length}>
              <View>
                {stories.map((s, i) => (
                  <View key={s.id}>
                    {i ? <Hairline /> : null}
                    <StoryRow s={s} onPress={() => open(`/real-stories/${s.id}`)} />
                  </View>
                ))}
              </View>
            </Group>
          </Enter>
        ) : null}
        {reels.length ? (
          <Enter index={2}>
            <Group title="Reels" count={reels.length}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, rowGap: 16, paddingTop: 8 }}>
                {reels.map((r) => (
                  <ReelTile key={r.id} r={r} width={tile} onPress={() => open(`/reels/${r.id}`)} />
                ))}
              </View>
            </Group>
          </Enter>
        ) : null}
      </View>
    );
  }

  return (
    <FrostPage scene="explore" title="Search" fallback="/explore" keyboard contentStyle={{ gap: 28 }}>
      <SearchField value={text} onChange={setText} onSubmit={() => remember(typed)} busy={q.isFetching && typed.length >= SEARCH_MIN_CHARS} />
      {body}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  field: { height: 52, borderRadius: 26, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)' },
  clear: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  chip: { height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.03)' },
  meta: { fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.meta },
  storyRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 104, paddingVertical: 12 },
  cover: { width: 64, height: 80, borderRadius: 16, overflow: 'hidden', backgroundColor: TILE },
  poster: { borderRadius: 16, overflow: 'hidden', backgroundColor: TILE },
  duration: { position: 'absolute', left: 6, bottom: 6, paddingHorizontal: 6, height: 22, borderRadius: 7, justifyContent: 'center', backgroundColor: 'rgba(14,15,18,0.7)' },
});
