import { collectionSchema, type Reel, type ReelCollection } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { InlineMessage, PressableScale, Skeleton, Text } from '@/components/ui';
import { useCreateCollection, useReelCollections, useSaveReel, useUnsaveReel } from '@/features/reels/queries';
import { errorMessage } from '@/lib/api';

export const COLLECTION_NAME_MAX = 40;

/** "12 reels", "1 reel". */
export const reelCount = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'reel' : 'reels'}`;

/** A small 3:4 cover for a collection row, or a quiet bookmark when it has none yet. */
export function CollectionCover({ uri, icon = 'bookmark', size = 52 }: { uri: string | null | undefined; icon?: IconName; size?: number }) {
  return (
    <View style={[styles.cover, { width: size, height: Math.round(size * 1.3) }]} accessible={false}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} accessible={false} /> : <Icon name={icon} size={20} color={INK.muted} />}
    </View>
  );
}

/** One collection in a list: cover, name and count, opening it. */
export function CollectionRow({ cover, icon, title, body, onPress, hint }: { cover: string | null | undefined; icon?: IconName; title: string; body?: string | null; onPress: () => void; hint?: string }) {
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={[title, body].filter(Boolean).join('. ')} accessibilityHint={hint} onPress={onPress} haptic="light" scaleTo={0.985} style={styles.row}>
      <CollectionCover uri={cover} icon={icon} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={1} style={{ fontFamily: font.family.semibold, fontSize: 17, lineHeight: 22, color: INK.title }}>
          {title}
        </Text>
        {body ? (
          <Text numberOfLines={1} style={{ fontFamily: font.family.meta, fontSize: 14, lineHeight: 19, color: INK.muted, fontVariant: ['tabular-nums'] }}>
            {body}
          </Text>
        ) : null}
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/** A row you tick: "All saved" or one of your collections. */
function CheckRow({ cover, icon, title, body, checked, busy, onPress }: { cover: string | null | undefined; icon?: IconName; title: string; body?: string | null; checked: boolean; busy?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, busy: !!busy }}
      accessibilityLabel={[title, body].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed }) => [styles.checkRow, pressed ? { backgroundColor: 'rgba(255,255,255,0.05)' } : null]}
    >
      <CollectionCover uri={cover} icon={icon} size={44} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: INK.title }}>
          {title}
        </Text>
        {body ? (
          <Text numberOfLines={2} style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 18, color: INK.meta, fontVariant: ['tabular-nums'] }}>
            {body}
          </Text>
        ) : null}
      </View>
      <View style={[styles.tick, checked ? { backgroundColor: TONE.action.ink, borderColor: TONE.action.ink } : null]}>{checked ? <Icon name="check" size={15} color="#0B0C0F" /> : null}</View>
    </Pressable>
  );
}

/** The name field for a new or renamed collection, with its counter. */
export function NameField({ value, onChange, onSubmit, autoFocus }: { value: string; onChange: (v: string) => void; onSubmit?: () => void; autoFocus?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.field}>
        <TextInput
          value={value}
          onChangeText={(v) => onChange(v.slice(0, COLLECTION_NAME_MAX))}
          placeholder="For example, Squat form"
          placeholderTextColor={INK.faint}
          maxLength={COLLECTION_NAME_MAX}
          autoFocus={autoFocus}
          returnKeyType="done"
          onSubmitEditing={onSubmit}
          accessibilityLabel={`Collection name, ${COLLECTION_NAME_MAX - value.length} characters left`}
          style={[styles.input, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
        />
      </View>
      <Text style={{ alignSelf: 'flex-end', marginRight: 6, fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.meta, fontVariant: ['tabular-nums'] }}>
        {value.length} / {COLLECTION_NAME_MAX}
      </Text>
    </View>
  );
}

/** Name a new collection, or rename one. */
export function CollectionNameSheet({
  title,
  initial = '',
  action,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  title: string;
  initial?: string;
  action: string;
  pending: boolean;
  error: unknown;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const valid = collectionSchema.safeParse({ name }).success;
  const submit = () => {
    if (valid && !pending) onSubmit(name.trim());
  };
  return (
    <FrostSheet visible onClose={onClose} title={title} footer={<NeuButton label={pending ? 'Saving…' : action} icon="check" wellIcon height={54} disabled={!valid || pending} onPress={submit} />}>
      <View style={{ gap: 12, paddingHorizontal: 6, paddingTop: 4 }}>
        <NameField value={name} onChange={setName} onSubmit={submit} autoFocus />
        {error ? <InlineMessage text={errorMessage(error)} /> : null}
      </View>
    </FrostSheet>
  );
}

/**
 * "Save to": the reel is in All saved as soon as you tap Save; here you can
 * also put it in your collections, start a new one, or take it out again.
 * Changes apply as you tap.
 */
export function SaveSheet({ reel, onClose }: { reel: Reel; onClose: () => void }) {
  const collections = useReelCollections();
  const save = useSaveReel();
  const unsave = useUnsaveReel();
  const createCol = useCreateCollection();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const ids = reel.collectionIds ?? [];
  const list = collections.data ?? [];
  const failed = save.error ?? unsave.error;

  const toggle = (c: ReelCollection) => {
    const on = ids.includes(c.id);
    save.mutate({ reel, collectionIds: on ? ids.filter((x) => x !== c.id) : [...ids, c.id] });
  };
  const toggleAll = () => (reel.isSaved ? unsave.mutate({ reel }) : save.mutate({ reel }));
  const valid = collectionSchema.safeParse({ name }).success;
  const createAndAdd = () => {
    if (!valid || createCol.isPending) return;
    createCol.mutate(
      { name: name.trim() },
      {
        onSuccess: (c) => {
          setName('');
          setNaming(false);
          save.mutate({ reel, collectionIds: [...ids.filter((x) => x !== c.id), c.id] });
        },
      },
    );
  };

  return (
    <FrostSheet visible onClose={onClose} title="Save to" footer={<NeuButton label="Done" height={52} onPress={onClose} />}>
      <CheckRow
        cover={reel.video.posterUrl}
        title="All saved"
        body={reel.isSaved ? (ids.length ? 'Unticking also takes it out of your collections' : 'Every reel you save') : 'Not saved'}
        checked={reel.isSaved}
        onPress={toggleAll}
      />
      <View style={styles.hair} />
      {collections.isLoading ? (
        <View style={{ gap: 10, padding: 8 }}>
          {[0, 1].map((i) => (
            <Skeleton key={i} height={52} radius={14} />
          ))}
        </View>
      ) : collections.isError ? (
        <View style={{ gap: 10, paddingHorizontal: 6 }}>
          <InlineMessage tone="warning" text="Your collections couldn’t load. The reel is still in All saved." />
          <NeuButton label="Try again" icon="refresh" onPress={() => void collections.refetch()} style={{ alignSelf: 'flex-start' }} />
        </View>
      ) : (
        list.map((c) => <CheckRow key={c.id} cover={c.coverUrl} title={c.name} body={reelCount(c.count)} checked={ids.includes(c.id)} onPress={() => toggle(c)} />)
      )}
      {naming ? (
        <View style={{ gap: 10, paddingHorizontal: 6, paddingTop: 6 }}>
          <NameField value={name} onChange={setName} onSubmit={createAndAdd} autoFocus />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NeuButton label="Cancel" style={{ flex: 1 }} onPress={() => (setNaming(false), setName(''))} />
            <NeuButton label={createCol.isPending ? 'Creating…' : 'Create and save'} icon="plus" style={{ flex: 1 }} disabled={!valid || createCol.isPending} onPress={createAndAdd} />
          </View>
          {createCol.isError ? <InlineMessage text={errorMessage(createCol.error)} /> : null}
        </View>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="New collection" onPress={() => setNaming(true)} style={({ pressed }) => [styles.checkRow, pressed ? { backgroundColor: 'rgba(255,255,255,0.05)' } : null]}>
          <View style={[styles.cover, { width: 44, height: 57, backgroundColor: TONE.action.soft }]}>
            <Icon name="plus" size={20} color={TONE.action.ink} />
          </View>
          <Text style={{ flex: 1, fontFamily: font.family.medium, fontSize: 16, lineHeight: 21, color: TONE.action.ink }}>New collection</Text>
        </Pressable>
      )}
      {failed ? <InlineMessage text={errorMessage(failed)} /> : null}
    </FrostSheet>
  );
}

const styles = StyleSheet.create({
  cover: { borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#1C1E23', borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 84, paddingVertical: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 16 },
  tick: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.28)' },
  hair: { height: 1, marginHorizontal: 8, backgroundColor: 'rgba(255,255,255,0.06)' },
  rowHair: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  field: { borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.04)', paddingHorizontal: 16, minHeight: 52, justifyContent: 'center' },
  input: { fontFamily: font.family.regular, fontSize: 16, lineHeight: 22, color: '#F4F8FC', paddingVertical: 12 },
});

/**
 * Explore › Reels › Saved: "All saved" first, then your collections (cover
 * and count), then "New collection". Each opens its own list.
 */
export function SavedCollections({ allCover, allBody, onOpen }: { allCover: string | null | undefined; allBody: string | null; onOpen: (collectionId: string | null) => void }) {
  const collections = useReelCollections();
  const createCol = useCreateCollection();
  const [naming, setNaming] = useState(false);
  const list = collections.data ?? [];
  return (
    <View style={{ gap: 14 }}>
      <View>
        <CollectionRow cover={allCover} title="All saved" body={allBody ?? 'Every reel you save'} onPress={() => onOpen(null)} hint="Opens your saved reels" />
        {collections.isLoading ? (
          <View style={[styles.rowHair, { paddingVertical: 14 }]}>
            <Skeleton height={60} radius={14} />
          </View>
        ) : (
          list.map((c) => (
            <View key={c.id} style={styles.rowHair}>
              <CollectionRow cover={c.coverUrl} title={c.name} body={reelCount(c.count)} onPress={() => onOpen(c.id)} hint="Opens this collection" />
            </View>
          ))
        )}
        <View style={styles.rowHair}>
          <PressableScale accessibilityRole="button" accessibilityLabel="New collection" accessibilityHint="Name a collection for saved reels" onPress={() => setNaming(true)} haptic="light" scaleTo={0.985} style={styles.row}>
            <View style={[styles.cover, { width: 52, height: 68, backgroundColor: TONE.action.soft }]}>
              <Icon name="plus" size={20} color={TONE.action.ink} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ fontFamily: font.family.semibold, fontSize: 17, lineHeight: 22, color: TONE.action.ink }}>New collection</Text>
              <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>Group reels, like Squat form or Morning runs</Text>
            </View>
          </PressableScale>
        </View>
      </View>
      {collections.isError ? (
        <View style={{ gap: 10 }}>
          <InlineMessage tone="warning" text="Your collections couldn’t load." />
          <NeuButton label="Try again" icon="refresh" onPress={() => void collections.refetch()} style={{ alignSelf: 'flex-start' }} />
        </View>
      ) : null}
      <Text style={{ marginHorizontal: 2, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>Only you can see your saved reels and collections.</Text>
      {naming ? (
        <CollectionNameSheet
          title="New collection"
          action="Create"
          pending={createCol.isPending}
          error={createCol.error}
          onSubmit={(name) => createCol.mutate({ name }, { onSuccess: () => setNaming(false) })}
          onClose={() => {
            createCol.reset();
            setNaming(false);
          }}
        />
      ) : null}
    </View>
  );
}
