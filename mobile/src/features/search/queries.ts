import { LIFE_STORY_THEME_LABEL, REEL_TOPIC_LABEL, type ExploreSearchResult, type FollowStatus, type UserSummary } from '@fitcraft/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';

import { api } from '@/lib/api';
import Storage from '@/lib/kv';

/**
 * Search (`/search`): one search across people, real stories and reels.
 * Searches are private: the server answers a query but never keeps it, and
 * recent searches stay only on this phone.
 */

/** The server needs at least this many characters. */
export const SEARCH_MIN_CHARS = 2;

/** A person in the results; `followStatus` is there when the server sends it. */
export type SearchPerson = UserSummary & { followStatus?: FollowStatus | null };

const normalise = (q: string) => q.trim().replace(/\s+/g, ' ').toLowerCase();

export const searchKeys = {
  all: ['explore-search'] as const,
  query: (q: string) => ['explore-search', normalise(q)] as const,
};

/** Waits until typing pauses before a value changes. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** `GET /search?q=`; nothing runs under two characters. Earlier results stay up while the next ones load. */
export function useExploreSearch(q: string) {
  const term = q.trim().replace(/\s+/g, ' ');
  return useQuery({
    queryKey: searchKeys.query(term),
    queryFn: ({ signal }) => api.get<ExploreSearchResult>('/search', { q: term }, { signal }),
    enabled: term.length >= SEARCH_MIN_CHARS,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

/** What to try when the field is empty: reel topics and story themes, once each. */
export const SEARCH_TOPICS: string[] = Array.from(new Set([...Object.values(REEL_TOPIC_LABEL), ...Object.values(LIFE_STORY_THEME_LABEL)]));

// ---------------------------------------------------------------- recent searches (this phone only)

const RECENT_KEY = 'fitcraft.searchRecent';
const MAX_RECENT = 8;

function readRecent(): string[] {
  try {
    const v = JSON.parse(Storage.getItemSync(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function writeRecent(list: string[]) {
  try {
    if (list.length) Storage.setItemSync(RECENT_KEY, JSON.stringify(list));
    else Storage.removeItemSync(RECENT_KEY);
  } catch {
    // Not saved: recent searches are a convenience.
  }
}

/** Recent searches, kept only on this phone and cleared in one tap. */
export function useRecentSearches() {
  const [recent, setRecent] = useState<string[]>(readRecent);
  const remember = useCallback((q: string) => {
    const term = q.trim().replace(/\s+/g, ' ');
    if (term.length < SEARCH_MIN_CHARS) return;
    setRecent((r) => {
      const next = [term, ...r.filter((x) => normalise(x) !== normalise(term))].slice(0, MAX_RECENT);
      writeRecent(next);
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    writeRecent([]);
    setRecent([]);
  }, []);
  return { recent, remember, clear };
}
