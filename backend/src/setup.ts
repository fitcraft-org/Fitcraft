import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { env } from './config/env';

export function createAdapter() {
  return new FastifyAdapter({
    trustProxy: true,
    // A 3-hour 1 Hz GPS track is ~1 MB of JSON; photos are compressed on the phone.
    bodyLimit: 12 * 1024 * 1024,
    // Never log request bodies or raw URLs (health data; an Awareness search is `?q=`). See common/redact.ts.
    logger: false,
  });
}

/** Nest must not register its own JSON parser; configureApp installs one. */
export const appOptions = { bodyParser: false } as const;

/** Shared by the server and the acceptance tests so both run the same stack. */
export async function configureApp(app: NestFastifyApplication) {
  const config = env();
  const fastify = app.getHttpAdapter().getInstance();

  // Clients commonly send `content-type: application/json` with no body on
  // DELETE and action POSTs; treat an empty body as "no body" instead of a 400.
  fastify.removeContentTypeParser('application/json');
  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = typeof body === 'string' ? body : body.toString();
    if (text.trim() === '') return done(null, undefined);
    try {
      done(null, JSON.parse(text));
    } catch {
      const err = new Error('Request body is not valid JSON') as Error & { statusCode: number };
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: config.CORS_ORIGINS.length ? config.CORS_ORIGINS : false,
    credentials: true,
    // @fastify/cors only allows simple methods by default; the API also uses PATCH, PUT and DELETE.
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE'],
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    // Per member when signed in, otherwise per IP.
    keyGenerator: (req) => {
      const auth = req.headers.authorization;
      return auth ? `t:${auth.slice(-24)}` : `ip:${req.ip}`;
    },
  });

  app.setGlobalPrefix('v1');
  app.enableShutdownHooks();
}
