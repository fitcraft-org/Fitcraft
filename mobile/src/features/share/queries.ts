import type {
  ChatMessage,
  ConversationDetail,
  ConversationPatch,
  ConversationSummary,
  CreateConversationInput,
  InboxFilter,
  MovingNow,
  Page,
  Reaction,
  ShareRef,
  UnreadCounts,
} from '@fitcraft/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';

import { useMeData } from '@/features/me/queries';
import { api } from '@/lib/api';

/**
 * Share: private chats. Lists and messages come from the API; new messages,
 * reads and typing arrive on the chat stream (`stream.ts`), which patches
 * these caches so screens update without polling.
 */

export const shareKeys = {
  all: ['share'] as const,
  inbox: (filter: InboxFilter) => ['share', 'inbox', filter] as const,
  inboxAll: ['share', 'inbox'] as const,
  unread: ['share', 'unread'] as const,
  moving: ['share', 'moving'] as const,
  conversation: (id: string) => ['share', 'conversation', id] as const,
  messages: (id: string) => ['share', 'messages', id] as const,
};

type MessagePages = InfiniteData<Page<ChatMessage>, string | null>;

export function useInbox(filter: InboxFilter) {
  return useInfiniteQuery({
    queryKey: shareKeys.inbox(filter),
    queryFn: ({ pageParam }) =>
      api.get<Page<ConversationSummary>>('/conversations', {
        filter,
        cursor: pageParam ?? undefined,
        limit: 30,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 15_000,
  });
}

export function useUnreadCounts(enabled = true) {
  return useQuery({
    queryKey: shareKeys.unread,
    queryFn: () => api.get<UnreadCounts>('/conversations/unread'),
    staleTime: 30_000,
    enabled,
  });
}

export function useMovingNow() {
  return useQuery({
    queryKey: shareKeys.moving,
    queryFn: () => api.get<MovingNow[]>('/conversations/moving'),
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}

export function useConversation(id: string) {
  return useQuery({
    queryKey: shareKeys.conversation(id),
    queryFn: () => api.get<ConversationDetail>(`/conversations/${id}`),
    enabled: !!id,
  });
}

export function useMessages(id: string) {
  return useInfiniteQuery({
    queryKey: shareKeys.messages(id),
    queryFn: ({ pageParam }) =>
      api.get<Page<ChatMessage>>(`/conversations/${id}/messages`, {
        before: pageParam ?? undefined,
        limit: 40,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: !!id,
  });
}

// ---------------------------------------------------------------- cache patching (also used by the stream)

/** Puts a message at the newest end of a chat, replacing the optimistic copy with the same clientId. */
export function upsertMessage(qc: QueryClient, m: ChatMessage) {
  qc.setQueryData<MessagePages>(shareKeys.messages(m.conversationId), (data) => {
    if (!data) return data;
    let found = false;
    const pages = data.pages.map((p) => ({
      ...p,
      items: p.items.map((x) => {
        if (x.id === m.id || (m.clientId && x.clientId === m.clientId)) {
          found = true;
          return m;
        }
        return x;
      }),
    }));
    if (!found && pages[0]) pages[0] = { ...pages[0], items: [m, ...pages[0].items] };
    return { ...data, pages };
  });
}

export function replaceMessage(qc: QueryClient, m: ChatMessage) {
  qc.setQueryData<MessagePages>(shareKeys.messages(m.conversationId), (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((p) => ({
            ...p,
            items: p.items.map((x) => (x.id === m.id ? m : x)),
          })),
        }
      : data,
  );
}

function patchMessage(
  qc: QueryClient,
  conversationId: string,
  id: string,
  fn: (m: ChatMessage) => ChatMessage,
) {
  qc.setQueryData<MessagePages>(shareKeys.messages(conversationId), (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((p) => ({
            ...p,
            items: p.items.map((x) => (x.id === id ? fn(x) : x)),
          })),
        }
      : data,
  );
}

function removeMessage(qc: QueryClient, conversationId: string, id: string) {
  qc.setQueryData<MessagePages>(shareKeys.messages(conversationId), (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((p) => ({ ...p, items: p.items.filter((x) => x.id !== id) })),
        }
      : data,
  );
}

/** Marks a chat read in every inbox list (the unread total follows from the server's `unread` event). */
export function clearUnread(qc: QueryClient, conversationId: string) {
  qc.setQueriesData<InfiniteData<Page<ConversationSummary>>>(
    { queryKey: shareKeys.inboxAll },
    (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((p) => ({
              ...p,
              items: p.items.map((c) => (c.id === conversationId ? { ...c, unread: 0 } : c)),
            })),
          }
        : data,
  );
}

// ---------------------------------------------------------------- sending

/** Messages still on their way, by clientId: shown with a soft clock, or "Not sent" with a retry. */
const failed = new Set<string>();
export const isFailed = (clientId: string | null) => !!clientId && failed.has(clientId);

export interface Outgoing {
  kind: 'text' | 'photo' | 'share';
  body?: string;
  photoKeys?: string[];
  /** Local photo URIs shown while the upload finishes. */
  localPhotos?: string[];
  share?: ShareRef;
  replyTo?: ChatMessage | null;
}

export function useSendMessage(conversationId: string) {
  const qc = useQueryClient();
  const me = useMeData();
  return useMutation({
    mutationFn: ({ clientId, out }: { clientId: string; out: Outgoing }) =>
      api.post<ChatMessage>(`/conversations/${conversationId}/messages`, {
        clientId,
        kind: out.kind,
        body: out.body ?? '',
        photoKeys: out.photoKeys ?? [],
        share: out.share ?? null,
        replyToId: out.replyTo?.id ?? null,
      }),
    onMutate: ({ clientId, out }) => {
      failed.delete(clientId);
      upsertMessage(qc, {
        id: `local-${clientId}`,
        conversationId,
        clientId,
        sender: {
          id: me.id,
          handle: me.handle,
          displayName: me.displayName,
          avatarUrl: me.avatarUrl,
          isVerifiedExpert: me.isVerifiedExpert,
        },
        kind: out.kind,
        body: out.body ?? '',
        photoUrls: out.localPhotos ?? [],
        share: null,
        replyTo: out.replyTo
          ? {
              id: out.replyTo.id,
              senderName: out.replyTo.sender?.displayName ?? 'FitCraft',
              preview: out.replyTo.body.slice(0, 120) || 'Photo',
            }
          : null,
        reactions: [],
        editedAt: null,
        deletedAt: null,
        fromBlocked: false,
        mine: true,
        createdAt: new Date().toISOString(),
      });
    },
    onSuccess: (m) => {
      upsertMessage(qc, m);
      void qc.invalidateQueries({ queryKey: shareKeys.inboxAll });
    },
    onError: (_e, { clientId }) => {
      failed.add(clientId);
      patchMessage(qc, conversationId, `local-${clientId}`, (m) => ({ ...m }));
    },
  });
}

export const newClientId = () => randomUUID();

/** Sends one shared card to several chats at once (the Send sheet). */
export function useSendShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      conversationIds,
      share,
      note,
    }: {
      conversationIds: string[];
      share: ShareRef;
      note?: string;
    }) => {
      for (const id of conversationIds) {
        await api.post<ChatMessage>(`/conversations/${id}/messages`, {
          clientId: randomUUID(),
          kind: 'share',
          body: note ?? '',
          photoKeys: [],
          share,
          replyToId: null,
        });
      }
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: shareKeys.all }),
  });
}

export function useEditMessage(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      api.patch<ChatMessage>(`/conversations/${conversationId}/messages/${id}`, { body }),
    onSuccess: (m) => replaceMessage(qc, m),
  });
}

export function useDeleteMessage(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/conversations/${conversationId}/messages/${id}`),
    onMutate: (id) => {
      if (id.startsWith('local-')) removeMessage(qc, conversationId, id);
      else
        patchMessage(qc, conversationId, id, (m) => ({
          ...m,
          body: '',
          photoUrls: [],
          share: null,
          deletedAt: new Date().toISOString(),
        }));
    },
  });
}

export function useReact(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reaction, on }: { id: string; reaction: Reaction; on: boolean }) =>
      on
        ? api.put<ChatMessage>(`/conversations/${conversationId}/messages/${id}/reaction`, {
            reaction,
          })
        : api.delete<ChatMessage>(`/conversations/${conversationId}/messages/${id}/reaction`),
    onMutate: ({ id, reaction, on }) =>
      patchMessage(qc, conversationId, id, (m) => {
        const rest = m.reactions
          .map((r) => (r.mine ? { ...r, count: r.count - 1, mine: false } : r))
          .filter((r) => r.count > 0);
        if (!on) return { ...m, reactions: rest };
        const hit = rest.find((r) => r.reaction === reaction);
        return {
          ...m,
          reactions: hit
            ? rest.map((r) =>
                r.reaction === reaction ? { ...r, count: r.count + 1, mine: true } : r,
              )
            : [...rest, { reaction, count: 1, mine: true }],
        };
      }),
    onSuccess: (m) => {
      if (m && typeof m === 'object' && 'id' in m) replaceMessage(qc, m);
    },
  });
}

export function useMarkRead(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (messageId: string) =>
      api.post<void>(`/conversations/${conversationId}/read`, { messageId }),
    onMutate: () => clearUnread(qc, conversationId),
    onSettled: () => void qc.invalidateQueries({ queryKey: shareKeys.unread }),
  });
}

let lastTyping = 0;
/** Tells the others you're typing, at most once every 3 seconds. */
export function sendTyping(conversationId: string) {
  const now = Date.now();
  if (now - lastTyping < 3000) return;
  lastTyping = now;
  void api.post<void>(`/conversations/${conversationId}/typing`).catch(() => undefined);
}

// ---------------------------------------------------------------- conversations

export function useCreateConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateConversationInput) =>
      api.post<ConversationSummary>('/conversations', input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: shareKeys.inboxAll }),
  });
}

export function usePatchConversation(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ConversationPatch) =>
      api.patch<ConversationDetail>(`/conversations/${id}`, patch),
    onMutate: (patch) => {
      qc.setQueryData<ConversationDetail>(shareKeys.conversation(id), (c) =>
        c
          ? {
              ...c,
              ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
              ...(patch.muted !== undefined ? { muted: patch.muted } : {}),
              ...(patch.title ? { title: patch.title } : {}),
            }
          : c,
      );
    },
    onSuccess: (c) => qc.setQueryData(shareKeys.conversation(id), c),
    onSettled: () => void qc.invalidateQueries({ queryKey: shareKeys.inboxAll }),
  });
}

export function useAnswerRequest(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (accept: boolean) => {
      if (accept) await api.post<ConversationSummary>(`/conversations/${id}/accept`);
      else await api.delete<void>(`/conversations/${id}`);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: shareKeys.all });
    },
  });
}

export function useLeaveConversation(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>(`/conversations/${id}/members/me`),
    onSettled: () => void qc.invalidateQueries({ queryKey: shareKeys.all }),
  });
}

export function useAddMembers(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userIds: string[]) =>
      api.post<ConversationDetail>(`/conversations/${id}/members`, { userIds }),
    onSuccess: (c) => qc.setQueryData(shareKeys.conversation(id), c),
  });
}

export function useReportMessage(conversationId: string) {
  return useMutation({
    mutationFn: (id: string) =>
      api.post<void>(`/conversations/${conversationId}/messages/${id}/report`),
  });
}
