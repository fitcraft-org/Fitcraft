import type { Activity, CreateActivityInput, Visibility } from '@fitcraft/shared';
import { AppState } from 'react-native';

// The route photo's upload and post are the same steps the post sheet uses (without the media library, which loads with the screens).
import { deleteRoutePhoto, postRoutePhoto, routePhotoExists } from '@/components/route-photo/posting';

import { api, ApiError, errorMessage } from './api';
import { getDb } from './db';
import { supabase } from './supabase';

/**
 * A durable queue of writes that must reach the server exactly once, even if
 * the app is killed or offline. Each item's id IS its idempotency key, so a
 * retry after an unknown outcome replays the same create (200 on replay).
 */
export type OutboxState = 'pending' | 'failed' | 'done';

/**
 * A route photo made before saving, posted once its activity is up:
 * `waiting` for the activity, `pending` (posting, or retrying soon), `done`,
 * or `gave_up` after a few tries (the photo stays on the phone).
 */
export type RoutePhotoState = 'waiting' | 'pending' | 'done' | 'gave_up';

export interface OutboxRoutePhoto {
  state: RoutePhotoState;
  attempts: number;
  postId: string | null;
}

export interface OutboxItem {
  id: string;
  kind: 'activity';
  label: string;
  state: OutboxState;
  attempts: number;
  lastError: string | null;
  serverId: string | null;
  createdAt: number;
  /** The route photo going up with this activity, if one was made before saving. */
  routePhoto?: OutboxRoutePhoto | null;
}

/** A route photo kept on the phone after posting it didn't work. */
export interface KeptRoutePhoto {
  outboxId: string;
  uri: string;
  caption: string;
  visibility: Visibility;
}

interface Row {
  id: string;
  kind: 'activity';
  payload: string;
  label: string;
  state: OutboxState;
  attempts: number;
  last_error: string | null;
  server_id: string | null;
  created_at: number;
  next_attempt_at: number;
  owner_id: string | null;
}

/** An outbox row as listed, with its route photo (if any). */
type ListRow = Omit<Row, 'payload' | 'owner_id'> & { photo_state: RoutePhotoState | null; photo_attempts: number | null; photo_post_id: string | null };

interface PhotoRow {
  outbox_id: string;
  uri: string;
  caption: string;
  visibility: Visibility;
  owner_id: string | null;
  state: RoutePhotoState;
  activity_id: string | null;
  media_key: string | null;
  unsure: number;
  attempts: number;
  last_error: string | null;
  post_id: string | null;
  created_at: number;
  next_attempt_at: number;
}

/** A route photo gets a few tries (15 s, 45 s, 2¼ min apart), then waits on the phone for the member. */
const PHOTO_TRIES = 4;
const PHOTO_BACKOFF_MS = 15_000;

let photoTable = false;
/** The route photo table, created the first time it is needed (idempotent, like the others). */
function ensurePhotoTable() {
  if (photoTable) return;
  getDb().execSync(`
    CREATE TABLE IF NOT EXISTS route_photo_post (
      outbox_id TEXT PRIMARY KEY NOT NULL, -- the activity's outbox row
      uri TEXT NOT NULL,                   -- the photo, kept in the app's documents
      caption TEXT NOT NULL,
      visibility TEXT NOT NULL,
      owner_id TEXT,
      state TEXT NOT NULL,                 -- 'waiting' | 'pending' | 'done' | 'gave_up'
      activity_id TEXT,                    -- set once the activity is uploaded
      media_key TEXT,                      -- set once the photo is in storage
      unsure INTEGER NOT NULL DEFAULT 0,   -- the last try got no answer: the post may exist
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      post_id TEXT,
      created_at INTEGER NOT NULL,
      next_attempt_at INTEGER NOT NULL DEFAULT 0
    );
  `);
  photoTable = true;
}

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

type Listener = () => void;
const listeners = new Set<Listener>();
let snapshot: OutboxItem[] = [];
let processing = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let onUploaded: ((activity: Activity) => void) | null = null;
/** Member whose items are shown and uploaded (set on each processing pass). */
let currentOwner: string | null = null;

function toItem(r: ListRow): OutboxItem {
  return {
    id: r.id,
    kind: r.kind,
    label: r.label,
    state: r.state,
    attempts: r.attempts,
    lastError: r.last_error,
    serverId: r.server_id,
    createdAt: r.created_at,
    routePhoto: r.photo_state ? { state: r.photo_state, attempts: r.photo_attempts ?? 0, postId: r.photo_post_id } : null,
  };
}

function refresh() {
  ensurePhotoTable();
  const rows = getDb().getAllSync<ListRow>(
    `SELECT o.id, o.kind, o.label, o.state, o.attempts, o.last_error, o.server_id, o.created_at, o.next_attempt_at,
            p.state AS photo_state, p.attempts AS photo_attempts, p.post_id AS photo_post_id
     FROM outbox o LEFT JOIN route_photo_post p ON p.outbox_id = o.id
     WHERE (o.state != 'done' OR o.created_at > ?) AND (o.owner_id IS NULL OR o.owner_id = ?) ORDER BY o.created_at DESC`,
    Date.now() - 10 * 60_000,
    currentOwner ?? '',
  );
  snapshot = rows.map(toItem);
  listeners.forEach((l) => l());
}

export const outbox = {
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  getSnapshot(): OutboxItem[] {
    return snapshot;
  },
  get(id: string): OutboxItem | undefined {
    return snapshot.find((i) => i.id === id);
  },
  /** Called with the server record when an upload is confirmed (used to refresh queries). */
  setUploadedHandler(fn: ((activity: Activity) => void) | null) {
    onUploaded = fn;
  },

  /**
   * Store an activity upload on the phone. Synchronous, so it can share a
   * transaction with clearing the recording. `ownerId` is the signed-in member.
   */
  enqueueActivity(input: CreateActivityInput, label: string, ownerId: string | null) {
    if (ownerId) currentOwner = ownerId;
    getDb().runSync(
      `INSERT OR IGNORE INTO outbox (id, kind, payload, label, state, created_at, owner_id) VALUES (?, 'activity', ?, ?, 'pending', ?, ?)`,
      input.idempotencyKey,
      JSON.stringify(input),
      label,
      Date.now(),
      ownerId,
    );
    refresh();
  },

  /**
   * Post a route photo once this activity is uploaded (made on the save
   * screen, before the activity had an id). Synchronous, so it shares the
   * transaction that queues the activity. The photo must be in a durable
   * place; it is deleted once posted.
   */
  attachRoutePhoto(outboxId: string, photo: { uri: string; caption: string; visibility: Visibility }, ownerId: string | null) {
    ensurePhotoTable();
    getDb().runSync(
      `INSERT OR IGNORE INTO route_photo_post (outbox_id, uri, caption, visibility, owner_id, state, created_at) VALUES (?, ?, ?, ?, ?, 'waiting', ?)`,
      outboxId,
      photo.uri,
      photo.caption,
      photo.visibility,
      ownerId,
      Date.now(),
    );
  },

  /** Photos on the phone still waiting to be posted (so tidying never deletes them). */
  routePhotoUris(): string[] {
    ensurePhotoTable();
    return getDb()
      .getAllSync<{ uri: string }>(`SELECT uri FROM route_photo_post WHERE state != 'done'`)
      .map((r) => r.uri);
  },

  /** A route photo made before saving this activity that couldn't be posted, if it is still on the phone. */
  keptRoutePhoto(activityId: string): KeptRoutePhoto | null {
    ensurePhotoTable();
    const r = getDb().getFirstSync<PhotoRow>(`SELECT * FROM route_photo_post WHERE activity_id = ? AND state = 'gave_up' ORDER BY created_at DESC`, activityId);
    if (!r || !routePhotoExists(r.uri)) return null;
    return { outboxId: r.outbox_id, uri: r.uri, caption: r.caption, visibility: r.visibility };
  },

  /** The member posted a kept photo themselves (`postId`), or let it go (null): either way the file goes. */
  settleRoutePhoto(outboxId: string, postId: string | null) {
    ensurePhotoTable();
    const db = getDb();
    const r = db.getFirstSync<{ uri: string }>(`SELECT uri FROM route_photo_post WHERE outbox_id = ?`, outboxId);
    if (postId) db.runSync(`UPDATE route_photo_post SET state = 'done', post_id = ?, last_error = NULL WHERE outbox_id = ?`, postId, outboxId);
    else db.runSync(`DELETE FROM route_photo_post WHERE outbox_id = ?`, outboxId);
    deleteRoutePhoto(r?.uri);
    refresh();
  },

  retry(id: string) {
    getDb().runSync(`UPDATE outbox SET state = 'pending', next_attempt_at = 0 WHERE id = ?`, id);
    refresh();
    void outbox.process();
  },

  discard(id: string) {
    ensurePhotoTable();
    const db = getDb();
    const photo = db.getFirstSync<{ uri: string }>(`SELECT uri FROM route_photo_post WHERE outbox_id = ?`, id);
    db.runSync(`DELETE FROM outbox WHERE id = ?`, id);
    db.runSync(`DELETE FROM route_photo_post WHERE outbox_id = ?`, id);
    deleteRoutePhoto(photo?.uri);
    refresh();
  },

  /** Try every pending item whose back-off has elapsed. */
  async process(): Promise<void> {
    if (processing) return;
    processing = true;
    try {
      // Only upload while signed in, and only the signed-in member's own items.
      const userId = await currentUserId();
      currentOwner = userId;
      if (!userId) return;
      const due = getDb().getAllSync<Row>(
        `SELECT * FROM outbox WHERE state = 'pending' AND next_attempt_at <= ? AND (owner_id IS NULL OR owner_id = ?) ORDER BY created_at ASC`,
        Date.now(),
        userId,
      );
      for (const row of due) {
        await send(row);
      }
      // Route photos whose activity is up: straight after it, a retry, or after the app restarted.
      const photos = getDb().getAllSync<PhotoRow>(
        `SELECT * FROM route_photo_post WHERE state = 'pending' AND activity_id IS NOT NULL AND next_attempt_at <= ? AND (owner_id IS NULL OR owner_id = ?) ORDER BY created_at ASC`,
        Date.now(),
        userId,
      );
      for (const p of photos) {
        await sendRoutePhoto(p, userId);
        refresh();
      }
    } finally {
      processing = false;
      refresh();
      schedule();
    }
  },

  init() {
    refresh();
    // Posted photos are kept as rows for a week (the save screen reads them), then forgotten.
    getDb().runSync(`DELETE FROM route_photo_post WHERE state = 'done' AND created_at < ?`, Date.now() - 7 * 24 * 3600_000);
    void outbox.process();
    AppState.addEventListener('change', (s) => {
      if (s === 'active') void outbox.process();
    });
  },
};

async function send(row: Row) {
  const db = getDb();
  try {
    if (row.kind === 'activity') {
      // Large tracks need more time on slow networks.
      const activity = await api.post<Activity>('/activities', JSON.parse(row.payload), { timeoutMs: 120_000 });
      // The payload (with its GPS points) is no longer needed once the server has the record.
      // A route photo made before saving can go now (it is posted straight after, in the same pass).
      db.withTransactionSync(() => {
        db.runSync(`UPDATE outbox SET state = 'done', server_id = ?, payload = '{}', last_error = NULL WHERE id = ?`, activity.id, row.id);
        db.runSync(`UPDATE route_photo_post SET activity_id = ?, state = 'pending', next_attempt_at = 0 WHERE outbox_id = ? AND state = 'waiting'`, activity.id, row.id);
      });
      onUploaded?.(activity);
      // Show "Saved" now; the photo may take a few seconds more.
      refresh();
    }
  } catch (e) {
    const attempts = row.attempts + 1;
    const permanent = e instanceof ApiError && !e.isRetryable && e.status !== 401;
    // Exponential back-off: 5 s, 10 s, 20 s … capped at 10 min.
    const delay = Math.min(10 * 60_000, 5_000 * 2 ** Math.min(attempts - 1, 7));
    db.runSync(
      `UPDATE outbox SET state = ?, attempts = ?, last_error = ?, next_attempt_at = ? WHERE id = ?`,
      permanent ? 'failed' : 'pending',
      attempts,
      errorMessage(e),
      Date.now() + delay,
      row.id,
    );
  }
}

/**
 * Posts one route photo. Whatever happens here, the activity stays uploaded:
 * a photo that keeps failing is given up quietly after a few tries and kept
 * on the phone, so the member can post it from the activity later.
 */
async function sendRoutePhoto(p: PhotoRow, userId: string) {
  const db = getDb();
  if (!p.activity_id) return;
  if (!routePhotoExists(p.uri)) {
    db.runSync(`UPDATE route_photo_post SET state = 'gave_up', last_error = ? WHERE outbox_id = ?`, 'The photo is no longer on this phone.', p.outbox_id);
    return;
  }
  let key = p.media_key;
  try {
    const post = await postRoutePhoto({
      uri: p.uri,
      caption: p.caption,
      visibility: p.visibility,
      activityId: p.activity_id,
      userId,
      mediaKey: key,
      checkFirst: p.unsure === 1,
      keepUploadOnRetryableError: true,
      onUploaded: (k) => {
        key = k;
        db.runSync(`UPDATE route_photo_post SET media_key = ? WHERE outbox_id = ?`, k, p.outbox_id);
      },
    });
    db.runSync(`UPDATE route_photo_post SET state = 'done', post_id = ?, unsure = 0, last_error = NULL WHERE outbox_id = ?`, post.id, p.outbox_id);
    deleteRoutePhoto(p.uri);
  } catch (e) {
    const attempts = p.attempts + 1;
    const refused = e instanceof ApiError && !e.isRetryable && e.status !== 401;
    // No answer once the photo was up: the post may have been made, so the next try looks first.
    const unsure = p.unsure === 1 || (!!key && e instanceof ApiError && e.isNetwork) ? 1 : 0;
    if (refused || attempts >= PHOTO_TRIES) {
      db.runSync(
        `UPDATE route_photo_post SET state = 'gave_up', attempts = ?, last_error = ?, unsure = ?, media_key = ? WHERE outbox_id = ?`,
        attempts,
        errorMessage(e),
        unsure,
        refused ? null : key,
        p.outbox_id,
      );
    } else {
      db.runSync(
        `UPDATE route_photo_post SET attempts = ?, last_error = ?, unsure = ?, next_attempt_at = ? WHERE outbox_id = ?`,
        attempts,
        errorMessage(e),
        unsure,
        Date.now() + PHOTO_BACKOFF_MS * 3 ** (attempts - 1),
        p.outbox_id,
      );
    }
  }
}

function schedule() {
  if (timer) clearTimeout(timer);
  timer = null;
  const next = getDb().getFirstSync<{ at: number | null }>(
    `SELECT MIN(at) AS at FROM (
       SELECT next_attempt_at AS at FROM outbox WHERE state = 'pending'
       UNION ALL
       SELECT next_attempt_at AS at FROM route_photo_post WHERE state = 'pending' AND activity_id IS NOT NULL
     )`,
  );
  if (next?.at == null) return;
  timer = setTimeout(() => void outbox.process(), Math.max(1_000, next.at - Date.now()));
}
