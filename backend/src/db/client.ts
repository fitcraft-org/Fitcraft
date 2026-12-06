import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

export function createDb(url: string): { db: Database; close: () => Promise<void> } {
  const client = postgres(url, {
    max: 10,
    idle_timeout: 30,
    // Supabase's transaction pooler does not support prepared statements.
    prepare: !url.includes(':6543'),
  });
  return { db: drizzle(client, { schema }), close: () => client.end({ timeout: 5 }) };
}
