import type { OnModuleDestroy } from '@nestjs/common';
import type { ChatStreamEvent } from '@fitcraft/shared';

/** Nest token for the `ChatHub` in use. */
export const CHAT_HUB = Symbol('CHAT_HUB');

export const MAX_CONNECTIONS_PER_USER = 5;
export const PING_INTERVAL_MS = 25_000;

/** One open `GET /me/stream` response. */
export interface HubConnection {
  /** Writes a raw SSE frame. */
  write(frame: string): void;
  /** Ends the response (used when a newer connection pushes out the oldest). */
  close(): void;
}

export interface Delivery {
  userId: string;
  /** Already built from that member's point of view. */
  event: ChatStreamEvent;
}

/**
 * Where chat events go. Today everything runs in this server process. A
 * Postgres LISTEN/NOTIFY version would `NOTIFY` each delivery on publish and
 * write it to local connections when it arrives, behind the same three methods.
 */
export interface ChatHub {
  /** Registers a connection; returns a function that removes it (safe to call twice). */
  connect(userId: string, conn: HubConnection): () => void;
  /** Sends each event to every open stream of its member; members without one are skipped. */
  publish(deliveries: readonly Delivery[]): void;
  /** Whether the member may have an open stream, so building their view is worth it. */
  isListening(userId: string): boolean;
}

/** `event: <type>` and `data: <the event as JSON>`, then a blank line. */
export function sseFrame(event: ChatStreamEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

export const PING_FRAME = ': ping\n\n';

/**
 * In-process hub: `Map<userId, Set<connection>>`, at most 5 streams per
 * member (a sixth pushes out the oldest, usually a phone that lost its
 * network without closing), and one `: ping` comment to every stream each
 * 25 seconds so proxies keep them open.
 */
export class InProcessChatHub implements ChatHub, OnModuleDestroy {
  private readonly conns = new Map<string, Set<HubConnection>>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly opts: { maxPerUser: number; pingMs: number } = { maxPerUser: MAX_CONNECTIONS_PER_USER, pingMs: PING_INTERVAL_MS }) {}

  connect(userId: string, conn: HubConnection): () => void {
    let set = this.conns.get(userId);
    if (!set) {
      set = new Set();
      this.conns.set(userId, set);
    }
    // A Set keeps insertion order, so the first entry is the oldest.
    while (set.size >= this.opts.maxPerUser) {
      const oldest = set.values().next().value as HubConnection;
      set.delete(oldest);
      safely(() => oldest.close());
    }
    set.add(conn);
    this.startPing();
    return () => this.remove(userId, conn);
  }

  publish(deliveries: readonly Delivery[]): void {
    for (const d of deliveries) {
      const set = this.conns.get(d.userId);
      if (!set?.size) continue;
      const frame = sseFrame(d.event);
      for (const c of [...set]) {
        if (!safely(() => c.write(frame))) this.remove(d.userId, c);
      }
    }
  }

  isListening(userId: string): boolean {
    return (this.conns.get(userId)?.size ?? 0) > 0;
  }

  /** Open streams for one member, or for everyone. */
  connectionCount(userId?: string): number {
    if (userId) return this.conns.get(userId)?.size ?? 0;
    let n = 0;
    for (const set of this.conns.values()) n += set.size;
    return n;
  }

  /** Sends the keep-alive comment to every stream. */
  ping(): void {
    for (const [userId, set] of this.conns) {
      for (const c of [...set]) if (!safely(() => c.write(PING_FRAME))) this.remove(userId, c);
    }
  }

  onModuleDestroy(): void {
    for (const set of this.conns.values()) for (const c of set) safely(() => c.close());
    this.conns.clear();
    this.stopPing();
  }

  private remove(userId: string, conn: HubConnection) {
    const set = this.conns.get(userId);
    if (!set?.delete(conn)) return;
    if (!set.size) this.conns.delete(userId);
    if (!this.conns.size) this.stopPing();
  }

  private startPing() {
    if (this.timer) return;
    this.timer = setInterval(() => this.ping(), this.opts.pingMs);
    // Never keeps the process alive on its own.
    this.timer.unref?.();
  }

  private stopPing() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

function safely(fn: () => void): boolean {
  try {
    fn();
    return true;
  } catch {
    return false;
  }
}
