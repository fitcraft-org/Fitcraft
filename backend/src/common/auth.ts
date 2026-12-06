import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { env } from '../config/env';
import { type Database, InjectDb } from '../db/db.module';
import { users } from '../db/schema';
import { AppError } from './errors';

export interface AuthUser {
  id: string;
  email: string | null;
  role: UserRole;
  timeZone: string;
}

type AuthedRequest = FastifyRequest & { user?: AuthUser };

const IS_PUBLIC = 'isPublic';
const ROLES = 'roles';

/** Route needs no authentication. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Route needs one of these roles. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

/** The signed-in member. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
  if (!user) throw new AppError(HttpStatus.UNAUTHORIZED, 'unauthorized', 'Sign in required');
  return user;
});

const unauthorized = (message = 'Sign in required') => new AppError(HttpStatus.UNAUTHORIZED, 'unauthorized', message);

/**
 * Verifies Supabase access tokens (HS256 secret or the project's JWKS),
 * provisions the member row on first use, and enforces roles and suspension.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly issuer = `${env().SUPABASE_URL.replace(/\/$/, '')}/auth/v1`;
  private readonly jwks = env().SUPABASE_JWT_SECRET
    ? null
    : createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`));
  private readonly secret = env().SUPABASE_JWT_SECRET
    ? new TextEncoder().encode(env().SUPABASE_JWT_SECRET)
    : null;

  constructor(
    private readonly reflector: Reflector,
    @InjectDb() private readonly db: Database,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const handlers = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, handlers);
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();

    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) {
      if (isPublic) return true;
      throw unauthorized();
    }

    const payload = await this.verify(token).catch(() => null);
    if (!payload?.sub) {
      if (isPublic) return true;
      throw unauthorized('Your session has expired. Please sign in again.');
    }

    req.user = await this.loadOrProvision(payload.sub, (payload.email as string | undefined) ?? null);

    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES, handlers);
    if (roles && !roles.includes(req.user.role)) {
      throw new AppError(HttpStatus.FORBIDDEN, 'forbidden', 'You do not have access to this area');
    }
    return true;
  }

  private async verify(token: string): Promise<JWTPayload> {
    const opts = { issuer: this.issuer, audience: 'authenticated' };
    const { payload } = this.secret
      ? await jwtVerify(token, this.secret, opts)
      : await jwtVerify(token, this.jwks!, opts);
    return payload;
  }

  private async loadOrProvision(id: string, email: string | null): Promise<AuthUser> {
    let [row] = await this.db
      .select({ id: users.id, role: users.role, timeZone: users.timeZone, suspendedAt: users.suspendedAt, deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, id));

    if (!row) {
      // Temporary handle until onboarding; collisions are practically impossible but handled.
      const handle = `member_${id.replace(/-/g, '').slice(0, 10)}`;
      const displayName = email?.split('@')[0]?.slice(0, 60) || 'New member';
      await this.db.insert(users).values({ id, handle, displayName }).onConflictDoNothing();
      [row] = await this.db
        .select({ id: users.id, role: users.role, timeZone: users.timeZone, suspendedAt: users.suspendedAt, deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, id));
    }
    if (!row || row.deletedAt) throw unauthorized('This account has been deleted');
    if (row.suspendedAt) throw new AppError(HttpStatus.FORBIDDEN, 'suspended', 'This account is suspended');
    return { id: row.id, email, role: row.role, timeZone: row.timeZone };
  }
}
