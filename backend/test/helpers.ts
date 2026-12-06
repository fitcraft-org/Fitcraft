import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { AppModule } from '../src/app.module';
import { env } from '../src/config/env';
import { appOptions, configureApp, createAdapter } from '../src/setup';

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, createAdapter(), { ...appOptions, logger: ['error'] });
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

/** Signs an access token the way Supabase Auth does (HS256 test secret). */
export async function tokenFor(userId: string, email = `${userId.slice(0, 8)}@test.fitcraft.app`) {
  const secret = env().SUPABASE_JWT_SECRET;
  if (!secret) throw new Error('E2E tests need SUPABASE_JWT_SECRET');
  return new SignJWT({ email, role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(`${env().SUPABASE_URL.replace(/\/$/, '')}/auth/v1`)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(secret));
}

export interface Member {
  id: string;
  token: string;
  call: <T = unknown>(method: string, url: string, body?: unknown) => Promise<{ status: number; body: T }>;
}

export async function member(app: NestFastifyApplication): Promise<Member> {
  const id = randomUUID();
  const token = await tokenFor(id);
  const call = async <T>(method: string, url: string, body?: unknown) => {
    const res = await app.inject({
      method: method as 'GET',
      url: `/v1${url}`,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      payload: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.statusCode, body: (res.body ? JSON.parse(res.body) : null) as T };
  };
  return { id, token, call };
}

export async function onboard(m: Member, handle: string) {
  const res = await m.call('POST', '/me/onboarding', {
    displayName: handle,
    handle,
    timeZone: 'Asia/Kolkata',
    units: 'metric',
    goal: 'build_consistency',
    experience: 'beginner',
    movementPrefs: ['home', 'walking'],
    minutesPerDay: 20,
    dietPref: 'vegetarian',
    birthYear: 1995,
  });
  if (res.status !== 200) throw new Error(`onboarding failed: ${JSON.stringify(res.body)}`);
}

export const key = () => randomUUID();
export const uniq = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
