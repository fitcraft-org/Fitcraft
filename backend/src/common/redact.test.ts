import { describe, expect, it } from 'vitest';
import { isPrivateRoute, loggablePath, loggableStack } from './redact';

describe('log redaction', () => {
  it('never keeps a query string or fragment', () => {
    expect(loggablePath('/v1/awareness/search?q=hair%20fall')).toBe('/v1/awareness/search');
    expect(loggablePath('/v1/awareness/search#q=x')).toBe('/v1/awareness/search');
    expect(loggablePath('/v1/clubs/home')).toBe('/v1/clubs/home');
  });

  it('knows the Awareness search is private, with or without the prefix and query', () => {
    expect(isPrivateRoute('/v1/awareness/search')).toBe(true);
    expect(isPrivateRoute('/v1/awareness/search/?q=rash')).toBe(true);
    expect(isPrivateRoute('awareness/search')).toBe(true);
    expect(isPrivateRoute('/v1/awareness/home')).toBe(false);
    expect(isPrivateRoute('/v1/awareness/searches')).toBe(false);
  });

  it('knows the Explore search is private, but not the people search or other routes', () => {
    expect(isPrivateRoute('/v1/search?q=knee%20pain')).toBe(true);
    expect(isPrivateRoute('/v1/search/')).toBe(true);
    expect(isPrivateRoute('search')).toBe(true);
    expect(isPrivateRoute('/v1/search/users?q=asha')).toBe(false);
    expect(isPrivateRoute('/v1/reels/search')).toBe(false);
  });

  it('withholds the error message on private routes, keeping the name and stack frames', () => {
    const err = new TypeError('Failed query: select 1\nparams: my private rash');
    const stack = loggableStack(err, '/v1/awareness/search')!;
    expect(stack).not.toContain('private rash');
    expect(stack).not.toContain('Failed query');
    expect(stack.split('\n')[0]).toBe('TypeError: [message withheld on a private route]');
    expect(stack).toMatch(/\n\s+at /);
    // Other routes keep the full stack.
    expect(loggableStack(err, '/v1/clubs/home')).toBe(err.stack);
    expect(loggableStack('not an error', '/v1/awareness/search')).toBeUndefined();
  });
});
