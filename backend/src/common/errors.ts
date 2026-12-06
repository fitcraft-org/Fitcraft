import { HttpException, HttpStatus } from '@nestjs/common';

/** Domain error with a stable machine-readable code. */
export class AppError extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super({ error: { code, message, details } }, status);
  }
}

/** 404 is also used for records the caller may not see, so existence is not leaked. */
export const notFound = (what = 'Resource') => new AppError(HttpStatus.NOT_FOUND, 'not_found', `${what} not found`);
export const forbidden = (message = 'You are not allowed to do this') =>
  new AppError(HttpStatus.FORBIDDEN, 'forbidden', message);
export const conflict = (code: string, message: string) => new AppError(HttpStatus.CONFLICT, code, message);
export const badRequest = (code: string, message: string, details?: unknown) =>
  new AppError(HttpStatus.BAD_REQUEST, code, message, details);
export const unavailable = (code: string, message: string) =>
  new AppError(HttpStatus.SERVICE_UNAVAILABLE, code, message);
