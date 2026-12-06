import { env } from './env';
import { getAccessToken, supabase } from './supabase';

/** A failed API call, normalised from `{ error: { code, message, details } }`, a network failure or a timeout. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** No response reached us (offline, DNS, refused, timeout). Safe to retry with the same idempotency key. */
  get isNetwork(): boolean {
    return this.status === 0;
  }

  /** Server-side or connectivity problem that a retry may fix. */
  get isRetryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }

  /** Zod issues from a 400 response, keyed by the first path segment. */
  get fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    if (this.status !== 400 || !Array.isArray(this.details)) return out;
    for (const issue of this.details as { path?: (string | number)[]; message?: string }[]) {
      const key = issue.path?.join('.') ?? '';
      if (key && issue.message && !out[key]) out[key] = issue.message;
    }
    return out;
  }
}

/** Plain-language message for any thrown value, safe to show to members. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'timeout') return 'The server took too long to respond. Check your connection and try again.';
    if (err.isNetwork) return "Can't reach FitCraft. Check your connection and try again.";
    if (err.status === 429) return 'Too many requests. Please wait a moment and try again.';
    if (err.status === 503) return err.message || 'This service is temporarily unavailable. Your logs are safe.';
    if (err.status >= 500) return 'Something went wrong on our side. Please try again.';
    return err.message || 'Something went wrong.';
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}

type Query = Record<string, string | number | boolean | null | undefined>;

interface RequestOptions {
  query?: Query;
  body?: unknown;
  /** Milliseconds before the request is abandoned. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_TIMEOUT_MS = 20_000;

let onUnauthorized: (() => void) | null = null;
/** Registered by the auth provider: called once when the API rejects our token. */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export function buildUrl(path: string, query?: Query): string {
  const qs = query
    ? Object.entries(query)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  return `${env.apiUrl}/v1${path}${qs ? `?${qs}` : ''}`;
}

export async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort();
  opts.signal?.addEventListener('abort', abortFromCaller);

  let res: Response;
  try {
    const headers: Record<string, string> = { Accept: 'application/json', ...(await authHeaders()) };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    const timedOut = controller.signal.aborted && !opts.signal?.aborted;
    if (opts.signal?.aborted) throw new ApiError(0, 'aborted', 'Request cancelled');
    throw new ApiError(0, timedOut ? 'timeout' : 'network', e instanceof Error ? e.message : 'Network error');
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener('abort', abortFromCaller);
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let json: unknown = undefined;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
  }

  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
    const apiError = new ApiError(res.status, err?.code ?? `http_${res.status}`, err?.message ?? res.statusText, err?.details);
    if (res.status === 401) {
      onUnauthorized?.();
      // Make sure the stored session is cleared even if no handler is registered yet.
      void supabase.auth.signOut({ scope: 'local' });
    }
    throw apiError;
  }
  return json as T;
}

export const api = {
  get: <T>(path: string, query?: Query, opts?: Omit<RequestOptions, 'query' | 'body'>) =>
    request<T>('GET', path, { ...opts, query }),
  post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'body'>) =>
    request<T>('POST', path, { ...opts, body: body ?? {} }),
  patch: <T>(path: string, body: unknown, opts?: Omit<RequestOptions, 'body'>) => request<T>('PATCH', path, { ...opts, body }),
  put: <T>(path: string, body: unknown, opts?: Omit<RequestOptions, 'body'>) => request<T>('PUT', path, { ...opts, body }),
  delete: <T = void>(path: string, opts?: Omit<RequestOptions, 'body'>) => request<T>('DELETE', path, opts),
};
