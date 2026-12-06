import type {
  ChatStreamEvent,
  ConversationDetail,
  UnreadCounts,
  UserSummary,
} from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { getEventStream } from '@/lib/sse';

import { replaceMessage, shareKeys, upsertMessage } from './queries';

/**
 * The chat stream: one long-lived connection to our own server
 * (`GET /me/stream`) while the app is open. Events patch the query caches.
 * It closes in the background (push takes over) and reconnects with backoff.
 */

// ---------------------------------------------------------------- small stores

type Listener = () => void;

function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => value,
    set: (next: T) => {
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe: (l: Listener) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

/** Who is typing where, until when (ms). */
const typing = store<Record<string, { user: UserSummary; until: number }[]>>({});
/** Whether the stream is connected (shown as a quiet "Connecting…" line when it isn't). */
const connected = store(false);
/** The chat on screen right now, so a push for it isn't shown as a banner. */
let openChat: string | null = null;

export const setOpenChat = (id: string | null) => {
  openChat = id;
};
export const getOpenChat = () => openChat;

/**
 * Messages that arrived or were sent in the last few seconds, by list key
 * (`c-<clientId>` or the message id). Only these animate in, so opening a
 * chat or scrolling back through it never replays the entrance.
 */
const arrivals = new Map<string, number>();
const FRESH_MS = 4000;

export const messageKey = (m: { id: string; clientId: string | null }) =>
  m.clientId ? `c-${m.clientId}` : m.id;

export function markFresh(key: string) {
  const now = Date.now();
  arrivals.set(key, now);
  for (const [k, at] of arrivals) if (now - at > FRESH_MS) arrivals.delete(k);
}

export function isFresh(key: string) {
  const at = arrivals.get(key);
  return at !== undefined && Date.now() - at < FRESH_MS;
}

export function useTyping(conversationId: string): UserSummary[] {
  const all = useSyncExternalStore(typing.subscribe, typing.get);
  return (all[conversationId] ?? []).map((x) => x.user);
}

export function useStreamConnected() {
  return useSyncExternalStore(connected.subscribe, connected.get);
}

function noteTyping(conversationId: string, user: UserSummary) {
  const all = { ...typing.get() };
  const now = Date.now();
  all[conversationId] = [
    ...(all[conversationId] ?? []).filter((x) => x.user.id !== user.id && x.until > now),
    { user, until: now + 5000 },
  ];
  typing.set(all);
  // Expired entries are pruned here, so readers never need the clock.
  setTimeout(() => {
    const at = Date.now();
    const next: Record<string, { user: UserSummary; until: number }[]> = {};
    for (const [k, v] of Object.entries(typing.get())) {
      const keep = v.filter((x) => x.until > at);
      if (keep.length) next[k] = keep;
    }
    typing.set(next);
  }, 5100);
}

function clearTyping(conversationId: string, userId: string) {
  const all = typing.get();
  if (!all[conversationId]?.some((x) => x.user.id === userId)) return;
  typing.set({
    ...all,
    [conversationId]: all[conversationId]!.filter((x) => x.user.id !== userId),
  });
}

// ---------------------------------------------------------------- the connection

const BACKOFF = [1000, 2000, 5000, 10_000, 30_000];

export function useChatStream(signedIn: boolean) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!signedIn) return;
    let stopped = false;
    let controller: AbortController | null = null;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inboxTimer: ReturnType<typeof setTimeout> | null = null;

    const refreshInbox = () => {
      if (inboxTimer) return;
      inboxTimer = setTimeout(() => {
        inboxTimer = null;
        void qc.invalidateQueries({ queryKey: shareKeys.inboxAll });
      }, 400);
    };

    const handle = (e: ChatStreamEvent) => {
      switch (e.type) {
        case 'message':
          markFresh(messageKey(e.message));
          upsertMessage(qc, e.message);
          if (e.message.sender) clearTyping(e.message.conversationId, e.message.sender.id);
          refreshInbox();
          break;
        case 'message_updated':
          replaceMessage(qc, e.message);
          break;
        case 'read':
          qc.setQueryData<ConversationDetail>(shareKeys.conversation(e.conversationId), (c) =>
            c
              ? {
                  ...c,
                  readUpTo: [
                    ...c.readUpTo.filter((r) => r.userId !== e.userId),
                    { userId: e.userId, messageId: e.messageId, at: e.at },
                  ],
                }
              : c,
          );
          break;
        case 'typing':
          noteTyping(e.conversationId, e.user);
          break;
        case 'conversation':
          qc.setQueryData<ConversationDetail>(shareKeys.conversation(e.conversation.id), (c) =>
            c ? { ...c, ...e.conversation } : c,
          );
          refreshInbox();
          break;
        case 'conversation_removed':
          qc.removeQueries({ queryKey: shareKeys.conversation(e.conversationId) });
          qc.removeQueries({ queryKey: shareKeys.messages(e.conversationId) });
          refreshInbox();
          break;
        case 'unread':
          qc.setQueryData<UnreadCounts>(shareKeys.unread, e.counts);
          break;
      }
    };

    const connect = () => {
      if (stopped || AppState.currentState !== 'active') return;
      controller = new AbortController();
      const ctrl = controller;
      // Anything missed while away: refresh lists and open chats.
      if (attempt > 0) void qc.invalidateQueries({ queryKey: shareKeys.all });
      void getEventStream(
        '/me/stream',
        (ev) => {
          try {
            handle({ type: ev.event, ...(JSON.parse(ev.data) as object) } as ChatStreamEvent);
          } catch {
            // A malformed event is skipped; the next refresh catches up.
          }
        },
        ctrl.signal,
        () => {
          // Connected once the server answers; pings keep it open.
          attempt = 0;
          connected.set(true);
        },
      )
        .catch(() => undefined)
        .finally(() => {
          connected.set(false);
          if (stopped || ctrl.signal.aborted) return;
          const wait = BACKOFF[Math.min(attempt, BACKOFF.length - 1)]!;
          attempt += 1;
          timer = setTimeout(connect, wait);
        });
    };

    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        if (!controller || controller.signal.aborted) {
          attempt = Math.max(attempt, 1);
          connect();
        }
      } else {
        controller?.abort();
        connected.set(false);
      }
    });
    connect();

    return () => {
      stopped = true;
      sub.remove();
      controller?.abort();
      if (timer) clearTimeout(timer);
      if (inboxTimer) clearTimeout(inboxTimer);
      connected.set(false);
    };
  }, [signedIn, qc]);
}
