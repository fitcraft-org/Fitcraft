#!/usr/bin/env node
/**
 * FitCraft post-deploy smoke test. Read-only: it makes unauthenticated
 * requests only, writes nothing and needs no secrets.
 *
 *   node scripts/smoke.mjs https://fitcraft-api.onrender.com
 *   node scripts/smoke.mjs <apiBaseUrl> --supabase https://<ref>.supabase.co --origin https://<website domain>
 *
 * apiBaseUrl is the backend URL without /v1. The Supabase URL and publishable
 * key default to the `production` profile in mobile/eas.json (both are public
 * by design: they ship inside the app); the key is never printed.
 * Exit code 1 if any check fails.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const positional = args.filter((a, i) => !a.startsWith('--') && !['--supabase', '--origin', '--anon-key'].includes(args[i - 1]));
const apiArg = positional[0];
if (!apiArg || !/^https?:\/\//.test(apiArg)) {
  console.error('Usage: node scripts/smoke.mjs <apiBaseUrl> [--supabase <https://ref.supabase.co>] [--origin <https://website>]');
  process.exit(2);
}
const API = `${apiArg.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1`;

let easEnv = {};
try {
  easEnv = JSON.parse(readFileSync(join(ROOT, 'mobile/eas.json'), 'utf8')).build?.production?.env ?? {};
} catch {
  /* no eas.json: storage checks need --supabase */
}
const SUPABASE = (flag('--supabase') ?? easEnv.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
// The eas.json key belongs to the eas.json project: only use it when the URL came from there too.
const ANON = flag('--anon-key') ?? (flag('--supabase') ? undefined : easEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY);
const ORIGIN = flag('--origin');

// ------------------------------------------------------------------ http
async function http(url, init = {}, timeoutMs = 20_000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, redirect: 'manual' });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, headers: res.headers, text, json };
  } finally {
    clearTimeout(t);
  }
}

// ------------------------------------------------------------------ checks
const checks = [
  {
    name: 'GET /v1/health',
    async run() {
      // Render's free plan sleeps when idle; the first request can take ~1 minute to wake it.
      let last;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          last = await http(`${API}/health`, {}, 75_000);
          if (last.status === 200) break;
        } catch (err) {
          last = { status: 0, text: String(err?.cause?.code ?? err?.name ?? err) };
        }
        await new Promise((r) => setTimeout(r, 5_000));
      }
      if (last.status !== 200) return ['FAIL', `HTTP ${last.status} ${last.text.slice(0, 80)}`];
      const { status, db } = last.json ?? {};
      if (status !== 'ok' || db !== 'ok') return ['FAIL', `status=${status} db=${db} (database unreachable?)`];
      return ['PASS', 'status ok, db ok'];
    },
  },
  {
    name: 'Security headers',
    async run() {
      const r = await http(`${API}/health`);
      const nosniff = r.headers.get('x-content-type-options') === 'nosniff';
      const hsts = r.headers.has('strict-transport-security');
      if (!nosniff) return ['FAIL', 'x-content-type-options missing (helmet not active?)'];
      return [hsts ? 'PASS' : 'WARN', hsts ? 'nosniff + HSTS' : 'nosniff; no HSTS (fine over plain http only)'];
    },
  },
  {
    name: 'GET /v1/reels without sign-in',
    async run() {
      const r = await http(`${API}/reels`);
      return r.status === 401 ? ['PASS', '401 (auth guard on, Explore routes mounted)'] : ['FAIL', `expected 401, got ${r.status}`];
    },
  },
  {
    name: 'GET /v1/me with a bad token',
    async run() {
      const r = await http(`${API}/me`, { headers: { Authorization: 'Bearer not-a-real-token' } });
      return r.status === 401 ? ['PASS', '401'] : ['FAIL', `expected 401, got ${r.status}`];
    },
  },
  {
    name: 'Unknown route',
    async run() {
      const r = await http(`${API}/smoke-test-no-such-route`);
      return r.status === 404 ? ['PASS', '404'] : ['FAIL', `expected 404, got ${r.status}`];
    },
  },
  {
    name: 'POST /v1/enquiries (invalid body)',
    async run() {
      // An empty body fails validation before any write. Uses 1 of the 5-per-10-minutes allowance.
      const r = await http(`${API}/enquiries`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      if (r.status === 400) return ['PASS', '400 validation (nothing written)'];
      if (r.status === 429) return ['WARN', '429 rate limited (run again in 10 minutes)'];
      return ['FAIL', `expected 400, got ${r.status}`];
    },
  },
  {
    name: 'POST /v1/internal/jobs/weekly-recap',
    async run() {
      const r = await http(`${API}/internal/jobs/weekly-recap`, { method: 'POST' });
      if (r.status === 403) return ['PASS', '403 without secret (JOB_SECRET is set)'];
      if (r.status === 404) return ['WARN', '404: JOB_SECRET not set, weekly recaps are off'];
      return ['FAIL', `expected 403, got ${r.status}`];
    },
  },
  {
    name: 'CORS preflight',
    async run() {
      if (!ORIGIN) return ['SKIP', 'pass --origin https://<website domain> to check'];
      const r = await http(`${API}/health`, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'GET' } });
      const allowed = r.headers.get('access-control-allow-origin');
      return allowed === ORIGIN ? ['PASS', `${ORIGIN} allowed`] : ['FAIL', `${ORIGIN} not in CORS_ORIGINS (got ${allowed ?? 'none'})`];
    },
  },
  ...['media', 'reels'].map((bucket) => ({
    name: `Storage bucket "${bucket}"`,
    async run() {
      if (!SUPABASE) return ['SKIP', 'no Supabase URL (pass --supabase)'];
      // A missing object in an existing public bucket says "Object not found"; a missing bucket says "Bucket not found".
      const r = await http(`${SUPABASE}/storage/v1/object/public/${bucket}/smoke-check/does-not-exist.mp4`);
      const msg = `${r.json?.message ?? r.json?.error ?? r.text}`.toLowerCase();
      if (r.status === 200) return ['PASS', 'public URL serves'];
      if (msg.includes('bucket not found')) return ['FAIL', `bucket missing${bucket === 'reels' ? ' (migration 0020 not applied?)' : ' (migration 0003 not applied?)'}`];
      if (msg.includes('object not found') || msg.includes('not_found')) return ['PASS', 'bucket exists and is public'];
      return ['WARN', `could not tell (HTTP ${r.status})`];
    },
  })),
  {
    name: 'Supabase Data API locked',
    async run() {
      if (!SUPABASE || !ANON) return ['SKIP', 'needs the Supabase URL and publishable key'];
      const r = await http(`${SUPABASE}/rest/v1/users?select=id&limit=1`, { headers: { apikey: ANON } });
      if (r.status === 200) return ['FAIL', 'users table readable with the publishable key (0001 lock-down missing)'];
      const body = r.text.toLowerCase();
      if (body.includes('permission denied') || body.includes('42501')) return ['PASS', `permission denied (HTTP ${r.status})`];
      if (r.status === 404 || body.includes('pgrst106') || body.includes('pgrst205')) return ['PASS', `public schema not exposed (HTTP ${r.status})`];
      if (body.includes('invalid api key') || body.includes('no api key')) return ['WARN', 'publishable key rejected; pass --anon-key'];
      return ['WARN', `refused, reason unclear (HTTP ${r.status})`];
    },
  },
];

// ------------------------------------------------------------------ main
console.log(`FitCraft smoke test\n  API:      ${API}\n  Supabase: ${SUPABASE || '(none)'}\n`);
const results = [];
for (const c of checks) {
  let status, note;
  try {
    [status, note] = await c.run();
  } catch (err) {
    [status, note] = ['FAIL', String(err?.cause?.code ?? err?.message ?? err)];
  }
  results.push({ name: c.name, status, note });
}
const w = Math.max(...results.map((r) => r.name.length));
const line = `+-${'-'.repeat(w)}-+------+`;
console.log(`${line}\n| ${'Check'.padEnd(w)} | Res  | Note\n${line}`);
for (const r of results) console.log(`| ${r.name.padEnd(w)} | ${r.status.padEnd(4)} | ${r.note}`);
console.log(line);
const failed = results.filter((r) => r.status === 'FAIL').length;
console.log(failed ? `\nFAILED: ${failed} check(s)` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
