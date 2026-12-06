/**
 * In-memory Postgres for service tests. Applies every migration in ./drizzle
 * to a fresh PGlite database, so tests run against the real schema without a
 * server. PGlite has no PostGIS: the one geography column becomes text (no test
 * reads routes). Never used by the app itself; excluded from builds.
 */
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from '../db/client';
import * as schema from '../db/schema';
import { users } from '../db/schema';

const MIGRATIONS = join(__dirname, '..', '..', 'drizzle');

export interface TestDb {
  db: Database;
  close: () => Promise<void>;
}

export async function createTestDb(): Promise<TestDb> {
  // A computed specifier: the backend's Node10 type resolution can't see this
  // subpath export, but the test runner resolves it normally.
  const contrib: string = '@electric-sql/pglite/contrib/pg_trgm';
  const { pg_trgm } = (await import(contrib)) as { pg_trgm: unknown };
  const client = new PGlite({ extensions: { pg_trgm } as never });
  await client.exec('create extension if not exists pg_trgm;');
  const files = readdirSync(MIGRATIONS)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort();
  for (const file of files) {
    const text = readFileSync(join(MIGRATIONS, file), 'utf8').replace(/geography\(LineString,\s*4326\)/g, 'text');
    for (const statement of text.split('--> statement-breakpoint')) {
      if (statement.trim()) await client.exec(statement);
    }
  }
  const db = drizzle(client, { schema }) as unknown as Database;
  return { db, close: () => client.close() };
}

/** A member row with a time zone; returns its id. */
export async function addUser(db: Database, over: Partial<typeof users.$inferInsert> = {}): Promise<string> {
  const id = over.id ?? randomUUID();
  await db.insert(users).values({ id, handle: `m_${id.replace(/-/g, '').slice(0, 12)}`, displayName: 'Member', ...over });
  return id;
}
