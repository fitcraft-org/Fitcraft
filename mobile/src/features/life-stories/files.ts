import type { LifeStory, RemovedFiles, UpdateLifeStoryInput } from '@fitcraft/shared';
import { useEffect, useMemo, useRef } from 'react';

import { supabase } from '@/lib/supabase';

import { keyFromUrl } from './draft';

export type StoredFile = RemovedFiles['files'][number];

/**
 * Deletes stored files with the member's own token. Only keys in their own
 * folder (`users/{id}/…`) are touched, never a demo https URL. Never throws:
 * a file left behind is tidied later, and the member never sees an error for it.
 */
export async function removeOwnFiles(files: readonly StoredFile[] | null | undefined, userId: string): Promise<void> {
  if (!files?.length || !userId) return;
  const own = `users/${userId}/`;
  const byBucket = new Map<StoredFile['bucket'], string[]>();
  for (const f of files) {
    if (!f || typeof f.key !== 'string' || (f.bucket !== 'media' && f.bucket !== 'reels')) continue;
    if (!f.key.startsWith(own) || f.key.includes('..')) continue;
    byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.key]);
  }
  await Promise.all(
    [...byBucket].map(([bucket, keys]) =>
      supabase.storage
        .from(bucket)
        .remove([...new Set(keys)])
        .then(
          () => undefined,
          () => undefined,
        ),
    ),
  );
}

const media = (keys: string[]): StoredFile[] => keys.map((key) => ({ bucket: 'media', key }));

/** Every photo key a save sends (cover and section photos). */
export function keysInInput(input: Pick<UpdateLifeStoryInput, 'coverKey' | 'sections'>): string[] {
  const keys = [input.coverKey ?? null, ...(input.sections ?? []).flatMap((s) => (s.photos ?? []).map((p) => p.key))];
  return keys.filter((k): k is string => !!k);
}

/** Every photo key a saved story points at. */
export function keysInStory(s: Pick<LifeStory, 'coverUrl' | 'sections'>): string[] {
  const urls = [s.coverUrl, ...s.sections.flatMap((sec) => sec.photos.map((p) => p.url))];
  return urls.filter((u): u is string => !!u).map(keyFromUrl);
}

/**
 * Keeps Storage tidy while you write a story. A photo uploaded here and then
 * removed or replaced before it was ever saved is deleted at once; one the
 * server already holds is deleted after the next save that leaves it out (so
 * a published story never loses a photo it still shows); photos uploaded here
 * and never saved are deleted when you leave without saving.
 */
export function useComposerFiles(userId: string) {
  // One box of sets, changed in place and never replaced, so the leave-time cleanup sees the latest.
  const box = useRef({
    /** What the server holds now. */
    saved: new Set<string>(),
    /** Uploaded in this visit. */
    uploaded: new Set<string>(),
    /** On their way to the server in a save that hasn't answered yet. */
    sending: new Set<string>(),
    /** Let go of while a save was on its way: settled when it answers. */
    released: new Set<string>(),
    gone: false,
  });

  const api = useMemo(() => {
    const reset = (set: Set<string>, values: Iterable<string> = []) => {
      set.clear();
      for (const v of values) set.add(v);
    };
    const drop = (keys: string[]) => {
      if (!keys.length) return;
      keys.forEach((k) => box.current.uploaded.delete(k));
      void removeOwnFiles(media(keys), userId);
    };
    return {
      /** The story as the server holds it when the composer opens. */
      seed(story: Pick<LifeStory, 'coverUrl' | 'sections'> | null) {
        reset(box.current.saved, story ? keysInStory(story) : []);
      },
      /** A photo finished uploading; `wanted` is false when it was removed or replaced meanwhile. */
      uploaded(key: string, wanted: boolean) {
        if (!wanted || box.current.gone) drop([key]);
        else box.current.uploaded.add(key);
      },
      /** A photo or the cover left the draft. */
      release(key: string | null | undefined) {
        const b = box.current;
        if (!key || b.saved.has(key)) return;
        if (b.sending.has(key)) b.released.add(key);
        else drop([key]);
      },
      /** A save is on its way with these photos. */
      sending(input: Pick<UpdateLifeStoryInput, 'coverKey' | 'sections'>) {
        reset(box.current.sending, keysInInput(input));
      },
      /** The save answered: the server now holds exactly what it sent. `current` is what the draft shows now. */
      saved(input: Pick<UpdateLifeStoryInput, 'coverKey' | 'sections'>, current: string[]) {
        const b = box.current;
        const next = new Set(keysInInput(input));
        const keep = new Set(current);
        const stale = [...b.saved, ...b.released].filter((k) => !next.has(k) && !keep.has(k));
        reset(b.saved, next);
        reset(b.sending);
        reset(b.released);
        drop(stale);
      },
      /** The save failed: whatever was let go of meanwhile was never saved. */
      failed() {
        const b = box.current;
        const stale = [...b.released].filter((k) => !b.saved.has(k));
        reset(b.sending);
        reset(b.released);
        drop(stale);
      },
    };
  }, [userId]);

  // Leaving: photos uploaded here that the server never got are deleted.
  useEffect(() => {
    const b = box.current;
    b.gone = false;
    return () => {
      b.gone = true;
      const stale = [...b.uploaded].filter((k) => !b.saved.has(k) && !b.sending.has(k));
      if (stale.length) void removeOwnFiles(media(stale), userId);
    };
  }, [userId]);

  return api;
}
