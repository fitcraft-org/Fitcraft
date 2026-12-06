/**
 * Applies SQL migrations from ./drizzle. Extensions are created first because
 * the schema depends on PostGIS (routes) and pg_trgm (food search).
 */
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from './client';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const { db, close } = createDb(url);
  try {
    // Supabase keeps extensions in the `extensions` schema (on the default search_path).
    const res = await db.execute<{ exists: boolean }>(
      sql`select exists (select 1 from pg_namespace where nspname = 'extensions') as exists`,
    );
    const schema = [...res][0]?.exists ? sql.raw(' with schema extensions') : sql.raw('');
    await db.execute(sql`create extension if not exists postgis${schema}`);
    await db.execute(sql`create extension if not exists pg_trgm${schema}`);
    await migrate(db, { migrationsFolder: './drizzle' });
    console.log('Migrations applied.');
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
