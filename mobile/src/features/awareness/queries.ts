import type { AwarenessCatalogue, AwarenessHome, AwarenessItem, AwarenessSearch, AwarenessSection, AwarenessTopic } from '@fitcraft/shared';
import { normaliseConcern } from '@fitcraft/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { api } from '@/lib/api';
import Storage from '@/lib/kv';

/**
 * Awareness (Home → fourth dot): curated health knowledge. Searches are
 * private: the server matches a query but never keeps it, and recent
 * searches are stored only on this phone.
 */
export const awarenessKeys = {
  all: ['awareness'] as const,
  home: ['awareness', 'home'] as const,
  section: (s: AwarenessSection, topic: string | null) => ['awareness', 'section', s, topic] as const,
  search: (q: string) => ['awareness', 'search', normaliseConcern(q)] as const,
  topic: (slug: string) => ['awareness', 'topic', slug] as const,
  item: (id: string) => ['awareness', 'item', id] as const,
};

export function useAwarenessHome() {
  return useQuery({ queryKey: awarenessKeys.home, queryFn: () => api.get<AwarenessHome>('/awareness/home') });
}

/** One expert section, optionally narrowed to a topic; nothing runs for an unknown section. */
export function useAwarenessSection(section: AwarenessSection | null, topic: string | null) {
  return useQuery({
    queryKey: awarenessKeys.section(section ?? 'medicine', topic),
    queryFn: () => api.get<AwarenessCatalogue>(`/awareness/sections/${section}`, topic ? { topic } : undefined),
    enabled: !!section,
    placeholderData: keepPreviousData,
  });
}

/**
 * The submitted search ("Hair fall" → the curated hair-fall topic); nothing
 * runs for an empty query. A POST, so the concern travels in the body and
 * never sits in a URL that access logs keep.
 */
export function useAwarenessSearch(q: string) {
  const query = q.trim();
  return useQuery({
    queryKey: awarenessKeys.search(query),
    queryFn: () => api.post<AwarenessSearch>('/awareness/search', { q: query }),
    enabled: query.length > 0,
    staleTime: 5 * 60_000,
  });
}

export function useAwarenessTopic(slug: string) {
  return useQuery({ queryKey: awarenessKeys.topic(slug), queryFn: () => api.get<AwarenessTopic>(`/awareness/topics/${slug}`), enabled: !!slug });
}

export function useAwarenessItem(id: string) {
  return useQuery({ queryKey: awarenessKeys.item(id), queryFn: () => api.get<AwarenessItem>(`/awareness/items/${id}`), enabled: !!id });
}

// ---------------------------------------------------------------- recent searches (this phone only)

const RECENT_KEY = 'fitcraft.awarenessRecent';
const MAX_RECENT = 6;

function readRecent(): string[] {
  try {
    const v = JSON.parse(Storage.getItemSync(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/** Recent searches, kept only on this phone and clearable in one tap. */
export function useRecentSearches() {
  const [recent, setRecent] = useState<string[]>(readRecent);
  const remember = useCallback((q: string) => {
    const term = q.trim();
    if (!term) return;
    setRecent((r) => {
      const next = [term, ...r.filter((x) => normaliseConcern(x) !== normaliseConcern(term))].slice(0, MAX_RECENT);
      Storage.setItemSync(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    Storage.removeItemSync(RECENT_KEY);
    setRecent([]);
  }, []);
  return { recent, remember, clear };
}
