import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { loggablePath, loggableStack } from './redact';

/** Normalises every error to `{ error: { code, message, details? } }` and never leaks internals. */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpError');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const req = ctx.getRequest<FastifyRequest>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null && 'error' in body) {
        return reply.status(status).send(body);
      }
      const message =
        typeof body === 'string' ? body : ((body as { message?: string | string[] }).message ?? exception.message);
      return reply.status(status).send({
        error: { code: codeForStatus(status), message: Array.isArray(message) ? message.join('; ') : message },
      });
    }

    // Fastify errors (body too large, invalid JSON, rate limit) carry a statusCode.
    const fastifyStatus = (exception as { statusCode?: number })?.statusCode;
    if (fastifyStatus && fastifyStatus >= 400 && fastifyStatus < 500) {
      return reply.status(fastifyStatus).send({
        error: { code: codeForStatus(fastifyStatus), message: (exception as Error).message },
      });
    }

    // Log method and route only — never bodies or query strings, which can contain health data
    // (an Awareness search is `?q=`); on private routes the error message is withheld too.
    const path = loggablePath(req.routeOptions?.url ?? req.url);
    this.logger.error(`${req.method} ${path} failed`, loggableStack(exception, path));
    return reply.status(500).send({ error: { code: 'internal', message: 'Something went wrong. Please try again.' } });
  }
}

function codeForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'bad_request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 409:
      return 'conflict';
    case 413:
      return 'payload_too_large';
    case 429:
      return 'rate_limited';
    default:
      return status >= 500 ? 'internal' : 'error';
  }
}
