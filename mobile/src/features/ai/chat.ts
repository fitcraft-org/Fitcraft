import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Storage from '@/lib/kv';
import { useCallback, useEffect, useRef, useState } from 'react';

import { api, ApiError, errorMessage } from '@/lib/api';
import { qk } from '@/lib/queryClient';
import { postEventStream, type SseEvent } from '@/lib/sse';

/*
 * docs/API.md describes the conversation endpoints but not their payloads
 * ("messages and pending actions", "text/event-stream"). These types and the
 * normalisers below accept the likely field spellings and ignore anything else.
 */
export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  basedOn: string[];
  createdAt: string | null;
}

export interface AiPendingAction {
  id: string;
  kind: string;
  title: string;
  summary: string | null;
  state: 'pending' | 'confirmed' | 'rejected';
}

export interface AiConversation {
  id: string;
  messages: AiMessage[];
  pendingActions: AiPendingAction[];
}

type Loose = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function normaliseMessage(m: Loose, i: number): AiMessage {
  const role = str(m.role) === 'user' ? 'user' : 'assistant';
  return {
    id: str(m.id) ?? `m-${i}`,
    role,
    text: str(m.text) ?? str(m.content) ?? str(m.body) ?? '',
    basedOn: strArr(m.basedOn ?? m.based_on ?? m.context),
    createdAt: str(m.createdAt) ?? str(m.created_at),
  };
}

export function normaliseAction(a: Loose): AiPendingAction | null {
  const id = str(a.id);
  if (!id) return null;
  const state = str(a.state) ?? str(a.status) ?? 'pending';
  return {
    id,
    kind: str(a.kind) ?? str(a.type) ?? 'action',
    title: str(a.title) ?? str(a.label) ?? 'Suggested action',
    summary: str(a.summary) ?? str(a.description) ?? null,
    state: state === 'confirmed' || state === 'rejected' ? state : 'pending',
  };
}

function normaliseConversation(id: string, raw: unknown): AiConversation {
  const r = (raw ?? {}) as Loose;
  const msgs = Array.isArray(r.messages) ? (r.messages as Loose[]) : [];
  const acts = Array.isArray(r.pendingActions) ? (r.pendingActions as Loose[]) : Array.isArray(r.actions) ? (r.actions as Loose[]) : [];
  return {
    id,
    messages: msgs.map(normaliseMessage).filter((m) => m.text.length > 0),
    pendingActions: acts.map(normaliseAction).filter((a): a is AiPendingAction => a !== null),
  };
}

// ---------------------------------------------------------------- conversation id

const KEY = 'fitcraft.ai.conversationId';

export function useConversationId() {
  const [id, setIdState] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void Storage.getItem(KEY).then((v) => setIdState(v ?? null));
  }, []);
  const setId = useCallback((v: string | null) => {
    setIdState(v);
    if (v) void Storage.setItem(KEY, v);
    else void Storage.removeItem(KEY);
  }, []);
  return [id, setId] as const;
}

export function useConversation(id: string | null | undefined) {
  return useQuery({
    queryKey: qk.conversation(id ?? ''),
    queryFn: async () => normaliseConversation(id!, await api.get<unknown>(`/ai/conversations/${id}`)),
    enabled: !!id,
  });
}

/** A new conversation; with an insight, it starts from that observation and its numbers. */
export function useCreateConversation() {
  return useMutation({ mutationFn: (insightId?: string | null) => api.post<{ id: string }>('/ai/conversations', insightId ? { insightId } : {}) });
}

export function useDeleteConversation() {
  return useMutation({ mutationFn: (id: string) => api.delete(`/ai/conversations/${id}`) });
}

export function useActionDecision(conversationId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ actionId, confirm }: { actionId: string; confirm: boolean }) =>
      api.post<unknown>(`/ai/actions/${actionId}/${confirm ? 'confirm' : 'reject'}`),
    onSuccess: (_r, { confirm }) => {
      if (conversationId) void qc.invalidateQueries({ queryKey: qk.conversation(conversationId) });
      if (confirm) {
        // A confirmed action may have written a food entry, enrolment or reminder.
        void qc.invalidateQueries({ queryKey: ['day'] });
        void qc.invalidateQueries({ queryKey: qk.journey });
        void qc.invalidateQueries({ queryKey: qk.clubs });
      }
      void qc.invalidateQueries({ queryKey: qk.aiStatus });
    },
  });
}

// ---------------------------------------------------------------- streaming

export interface StreamingReply {
  text: string;
  basedOn: string[];
  actions: AiPendingAction[];
}

function parseData(data: string): Loose | string {
  try {
    const v: unknown = JSON.parse(data);
    return v && typeof v === 'object' ? (v as Loose) : String(v);
  } catch {
    return data;
  }
}

/** Sends a message and exposes the assistant's reply as it streams in. */
export function useSendMessage(conversationId: string | null | undefined) {
  const qc = useQueryClient();
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [reply, setReply] = useState<StreamingReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const send = useCallback(
    async (text: string) => {
      if (!conversationId || streaming) return;
      setError(null);
      setPendingUserText(text);
      setReply({ text: '', basedOn: [], actions: [] });
      setStreaming(true);
      const controller = new AbortController();
      abort.current = controller;

      const onEvent = (e: SseEvent) => {
        const d = parseData(e.data);
        if (e.data === '[DONE]') return;
        const type = e.event !== 'message' ? e.event : typeof d === 'object' ? (str(d.type) ?? 'delta') : 'delta';
        setReply((prev) => {
          const r = prev ?? { text: '', basedOn: [], actions: [] };
          if (type === 'error') {
            setError(typeof d === 'object' ? (str(d.message) ?? 'The assistant could not reply.') : d);
            return r;
          }
          if (type === 'based_on' || type === 'basedOn' || type === 'context') {
            const items = typeof d === 'object' ? strArr(d.basedOn ?? d.based_on ?? d.items ?? d.chips) : [d];
            return { ...r, basedOn: [...r.basedOn, ...items] };
          }
          if (type === 'action' || type === 'pending_action' || type === 'proposal') {
            const a = typeof d === 'object' ? normaliseAction((d.action as Loose | undefined) ?? d) : null;
            return a ? { ...r, actions: [...r.actions, a] } : r;
          }
          if (type === 'done' || type === 'end' || type === 'message_stop') return r;
          const chunk = typeof d === 'object' ? (str(d.text) ?? str(d.delta) ?? str(d.content) ?? '') : d;
          return { ...r, text: r.text + chunk };
        });
      };

      let failed = false;
      try {
        await postEventStream(`/ai/conversations/${conversationId}/messages`, { text }, onEvent, controller.signal);
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'aborted')) {
          failed = true;
          setError(errorMessage(e));
        }
      } finally {
        setStreaming(false);
        abort.current = null;
        try {
          // The server's copy of the conversation is the source of truth once the stream ends.
          await qc.refetchQueries({ queryKey: qk.conversation(conversationId) });
          setPendingUserText(null);
          setReply(null);
        } catch {
          // Keep the streamed text on screen if the conversation could not be reloaded.
        }
        if (failed) setPendingUserText(null);
        void qc.invalidateQueries({ queryKey: qk.aiStatus });
      }
    },
    [conversationId, qc, streaming],
  );

  const stop = useCallback(() => abort.current?.abort(), []);

  return { send, stop, streaming, pendingUserText, reply, error, clearError: () => setError(null) };
}
