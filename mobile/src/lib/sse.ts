import { fetch as expoFetch } from 'expo/fetch';

import { ApiError, authHeaders, buildUrl } from './api';

export interface SseEvent {
  /** `event:` field, "message" when absent. */
  event: string;
  data: string;
}

/**
 * POSTs JSON and reads a `text/event-stream` response incrementally using
 * `expo/fetch` (whose response body is a readable stream on iOS and Android).
 */
export async function postEventStream(
  path: string,
  body: unknown,
  onEvent: (e: SseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await expoFetch(buildUrl(path), {
    method: 'POST',
    headers: {
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
      ...(await authHeaders()),
    },
    body: JSON.stringify(body),
    signal,
  }).catch((e: unknown) => {
    if (signal?.aborted) throw new ApiError(0, 'aborted', 'Request cancelled');
    throw new ApiError(0, 'network', e instanceof Error ? e.message : 'Network error');
  });

  if (!res.ok) {
    let code = `http_${res.status}`;
    let message = res.statusText;
    try {
      const json = (await res.json()) as { error?: { code?: string; message?: string } };
      code = json.error?.code ?? code;
      message = json.error?.message ?? message;
    } catch {
      // Body was not JSON.
    }
    throw new ApiError(res.status, code, message);
  }
  await readEvents(res, onEvent);
}

/**
 * Opens a long-lived `GET` event stream (the chat stream) and calls `onEvent`
 * for each event until the server closes it or `signal` aborts.
 */
export async function getEventStream(
  path: string,
  onEvent: (e: SseEvent) => void,
  signal?: AbortSignal,
  onOpen?: () => void,
): Promise<void> {
  const res = await expoFetch(buildUrl(path), {
    method: 'GET',
    headers: { Accept: 'text/event-stream', ...(await authHeaders()) },
    signal,
  }).catch((e: unknown) => {
    if (signal?.aborted) throw new ApiError(0, 'aborted', 'Request cancelled');
    throw new ApiError(0, 'network', e instanceof Error ? e.message : 'Network error');
  });
  if (!res.ok) throw new ApiError(res.status, `http_${res.status}`, res.statusText);
  onOpen?.();
  await readEvents(res, onEvent);
}

async function readEvents(
  res: Awaited<ReturnType<typeof expoFetch>>,
  onEvent: (e: SseEvent) => void,
) {
  if (!res.body) throw new ApiError(0, 'stream', 'Streaming is not supported on this device');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const flush = (block: string) => {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (!line || line.startsWith(':')) continue;
      const idx = line.indexOf(':');
      const field = idx === -1 ? line : line.slice(0, idx);
      const value = idx === -1 ? '' : line.slice(idx + 1).replace(/^ /, '');
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length) onEvent({ event, data: data.join('\n') });
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: RegExpMatchArray | null;
    while ((sep = buffer.match(/\r?\n\r?\n/)) && sep.index !== undefined) {
      const block = buffer.slice(0, sep.index);
      buffer = buffer.slice(sep.index + sep[0].length);
      flush(block);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) flush(buffer);
}
