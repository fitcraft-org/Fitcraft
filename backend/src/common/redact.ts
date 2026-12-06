/**
 * What request logging may write. Health searches are sensitive: the
 * Awareness search (`POST /v1/awareness/search`, the concern in the body so
 * access logs never see it) must never reach the logs. So a logged URL never
 * carries its query string, bodies are never logged, and for private routes
 * the error message is left out as well (a database error can quote its
 * parameters); only the stack frames remain.
 *
 * Fastify's own request logging is off (see setup.ts). If it is ever turned
 * on, log `loggablePath(req.url)`, never the raw URL.
 */

/** Routes whose requests carry private input: the Awareness search (health) and the Explore search (`GET /v1/search?q=`). */
const PRIVATE_ROUTES: readonly RegExp[] = [/(^|\/)awareness\/search\/?$/, /^(?:\/v1)?\/?search\/?$/];

/** "/v1/awareness/search?q=hair%20fall" → "/v1/awareness/search": the path only, never the query or fragment. */
export function loggablePath(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** True for routes whose input must never be logged (the Awareness search). */
export function isPrivateRoute(url: string): boolean {
  const path = loggablePath(url);
  return PRIVATE_ROUTES.some((r) => r.test(path));
}

/**
 * The stack to log for a failed request. On private routes the message lines
 * are replaced, keeping the error's name and its stack frames.
 */
export function loggableStack(err: unknown, url: string): string | undefined {
  const stack = err instanceof Error ? err.stack : undefined;
  if (!stack || !isPrivateRoute(url)) return stack;
  const name = err instanceof Error && err.name ? err.name : 'Error';
  const frames = stack.split('\n').filter((line) => /^\s+at /.test(line));
  return [`${name}: [message withheld on a private route]`, ...frames].join('\n');
}
