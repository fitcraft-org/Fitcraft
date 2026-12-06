/**
 * The whole API over an in-memory PGlite database, for HTTP-level tests.
 * The DB provider is replaced, so nothing ever connects to a real database;
 * the environment below is fake and set before anything reads it.
 */
import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import { DB } from '../db/db.module';
import { AI_PROVIDER, type AiProvider } from '../modules/ai/provider';
import { createTestDb, type TestDb } from './pglite';

const SECRET = 'test-only-secret-not-used-anywhere-else-0123456789';
const SUPABASE_URL = 'https://fitcraft-test.invalid';

export function fakeEnv() {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://unused.invalid/none';
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_JWT_SECRET = SECRET;
  process.env.MEDIA_BASE_URL = 'https://cdn.fitcraft-test.invalid';
  delete process.env.AI_PROVIDER;
}

export interface TestApp {
  app: NestFastifyApplication;
  db: TestDb['db'];
  close: () => Promise<void>;
}

export async function createTestApp(
  opts: { provider?: AiProvider | null; /** Extra providers to replace, e.g. the maps fetch. */ overrides?: [token: unknown, value: unknown][] } = {},
): Promise<TestApp> {
  fakeEnv();
  // Imported after the environment is set.
  const { AppModule } = await import('../app.module');
  const { appOptions, configureApp, createAdapter } = await import('../setup');
  const testDb = await createTestDb();
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DB)
    .useValue(testDb.db)
    .overrideProvider(AI_PROVIDER)
    .useValue(opts.provider ?? null);
  for (const [token, value] of opts.overrides ?? []) builder = builder.overrideProvider(token).useValue(value);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(createAdapter(), { ...appOptions, logger: false });
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return {
    app,
    db: testDb.db,
    close: async () => {
      await app.close();
      await testDb.close();
    },
  };
}

export interface Caller {
  id: string;
  call: <T = any>(method: string, url: string, body?: unknown) => Promise<{ status: number; body: T; raw: string; headers: Record<string, unknown> }>;
}

/** A signed-in member (the row is created on first call by the auth guard). */
export async function caller(app: NestFastifyApplication, id: string = randomUUID()): Promise<Caller> {
  const token = await new SignJWT({ email: `${id.slice(0, 8)}@test.invalid`, role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(id)
    .setIssuer(`${SUPABASE_URL}/auth/v1`)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(SECRET));
  return {
    id,
    call: async (method, url, body) => {
      const res = await app.inject({
        method: method as 'GET',
        url: `/v1${url}`,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        payload: body === undefined ? undefined : JSON.stringify(body),
      });
      let parsed: any = null;
      try {
        parsed = res.body ? JSON.parse(res.body) : null;
      } catch {
        parsed = null;
      }
      return { status: res.statusCode, body: parsed, raw: res.body, headers: res.headers };
    },
  };
}
