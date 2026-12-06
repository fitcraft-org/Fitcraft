import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * On-device database for data that must survive a crash or being offline:
 * in-progress GPS recordings and the upload outbox. Server state lives in
 * TanStack Query, not here.
 */
let db: SQLiteDatabase | null = null;

const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE IF NOT EXISTS recording (
    id TEXT PRIMARY KEY NOT NULL,
    sport TEXT NOT NULL,
    time_zone TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    state TEXT NOT NULL,              -- 'recording' | 'paused'
    paused_total_ms INTEGER NOT NULL DEFAULT 0,
    paused_at INTEGER,
    mode TEXT NOT NULL DEFAULT 'background' -- 'background' | 'foreground'
  );
  CREATE TABLE IF NOT EXISTS recording_point (
    recording_id TEXT NOT NULL,
    t INTEGER NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    alt REAL,
    acc REAL,
    PRIMARY KEY (recording_id, t)
  );
  CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY NOT NULL,     -- the idempotency key
    kind TEXT NOT NULL,               -- 'activity'
    payload TEXT NOT NULL,            -- JSON request body
    label TEXT NOT NULL,
    state TEXT NOT NULL,              -- 'pending' | 'failed' | 'done'
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    server_id TEXT,
    created_at INTEGER NOT NULL,
    next_attempt_at INTEGER NOT NULL DEFAULT 0
  );
  `,
  // v2: queued uploads belong to the member who saved them.
  `ALTER TABLE outbox ADD COLUMN owner_id TEXT;`,
  // v3: heart rate from a connected Bluetooth device during a recording.
  `
  CREATE TABLE IF NOT EXISTS recording_hr (
    recording_id TEXT NOT NULL,
    t INTEGER NOT NULL,
    bpm INTEGER NOT NULL,
    PRIMARY KEY (recording_id, t)
  );
  ALTER TABLE recording ADD COLUMN device_name TEXT;
  `,
  // v4: live recordings without GPS (indoor and timed sports), sensor samples and logged sets.
  `
  ALTER TABLE recording ADD COLUMN kind TEXT NOT NULL DEFAULT 'gps';
  ALTER TABLE recording ADD COLUMN steps INTEGER;
  CREATE TABLE IF NOT EXISTS recording_sample (
    recording_id TEXT NOT NULL,
    t INTEGER NOT NULL,
    speed REAL,
    cadence REAL,
    power REAL,
    distance REAL,
    PRIMARY KEY (recording_id, t)
  );
  CREATE TABLE IF NOT EXISTS recording_set (
    recording_id TEXT NOT NULL,
    set_no INTEGER NOT NULL,
    exercise TEXT NOT NULL,
    reps INTEGER,
    weight_kg REAL,
    t INTEGER NOT NULL,
    PRIMARY KEY (recording_id, set_no)
  );
  `,
];

export function getDb(): SQLiteDatabase {
  if (db) return db;
  db = openDatabaseSync('fitcraft.db');
  db.execSync('PRAGMA journal_mode = WAL;');
  const row = db.getFirstSync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version]!;
    db.withTransactionSync(() => {
      db!.execSync(sql);
    });
    version += 1;
    db.execSync(`PRAGMA user_version = ${version}`);
  }
  return db;
}
