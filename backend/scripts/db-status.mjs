#!/usr/bin/env node
/**
 * Read-only status of the database in DATABASE_URL: which kind of host it is,
 * which migrations are applied, and a few row counts. Never prints the URL.
 *
 *   node --env-file=.env.cloud scripts/db-status.mjs     (hosted)
 *   node --env-file=.env scripts/db-status.mjs           (local)
 */
import { readFileSync } from 'node:fs';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set (pass --env-file=...).');
  process.exit(1);
}
const host = new URL(url).hostname;
const kind = /^(127\.|localhost$)/.test(host) ? 'local' : /supabase\.(com|co)$/.test(host) ? 'hosted Supabase' : 'other';
const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8')).entries;

const db = postgres(url, { max: 1, prepare: false, idle_timeout: 5, connect_timeout: 20 });
try {
  const [{ exists }] = await db`select to_regclass('drizzle.__drizzle_migrations') is not null as exists`;
  const applied = exists ? await db`select created_at from drizzle.__drizzle_migrations order by created_at` : [];
  const last = applied.length ? Number(applied[applied.length - 1].created_at) : null;
  const lastEntry = journal.filter((e) => e.when <= (last ?? 0)).pop();
  const pending = journal.filter((e) => e.when > (last ?? 0));
  console.log(`Database: ${kind}`);
  console.log(`Applied migrations: ${applied.length}; latest: ${lastEntry ? lastEntry.tag : 'none'}`);
  console.log(`Pending: ${pending.length ? pending.map((e) => e.tag.slice(0, 4)).join(', ') : 'none'}`);
  const counts = {};
  for (const t of ['users', 'foods', 'posts', 'reels', 'life_stories', 'routes', 'food_entries']) {
    const [{ reg }] = await db`select to_regclass(${'public.' + t}) is not null as reg`;
    if (!reg) {
      counts[t] = 'no table';
      continue;
    }
    const [{ n }] = await db.unsafe(`select count(*)::int as n from public."${t}"`);
    counts[t] = n;
  }
  const [{ demo }] = await db`select count(*)::int as demo from public.users where is_demo`;
  counts['users (sample)'] = demo;
  console.log('Rows: ' + Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · '));
  const buckets = await db`select id from storage.buckets where id in ('media','reels') order by id`.catch(() => []);
  console.log(`Storage buckets: ${buckets.map((b) => b.id).join(', ') || 'none'}`);
} finally {
  await db.end({ timeout: 5 });
}
