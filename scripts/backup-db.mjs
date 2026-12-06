#!/usr/bin/env node
/**
 * Free backup of a Supabase database (no paid plan needed): roles, schema and
 * data, using the Supabase CLI's `db dump` (it runs pg_dump in Docker, so
 * Docker must be running). Read-only on the database.
 *
 *   node --env-file=backend/.env.cloud scripts/backup-db.mjs
 *
 * The connection string comes from DATABASE_URL in the env file and is never
 * printed. Backups go OUTSIDE the repo (they contain member data):
 *   D:/Fitcraft application/fitcraft-backups/<date-time>/{roles,schema,data}.sql
 * Restore (only if something goes wrong), into the same or a new project:
 *   psql "<db url>" -f roles.sql -f schema.sql -f data.sql   (see docs/DEPLOY.md)
 * Note: Storage files (photos, reels) are not in a database dump.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Run: node --env-file=backend/.env.cloud scripts/backup-db.mjs');
  process.exit(1);
}
let host = '';
try {
  host = new URL(url).hostname;
} catch {
  console.error('DATABASE_URL is not a valid URL.');
  process.exit(1);
}
const target = /^(127\.|localhost$)/.test(host) ? 'local' : host.endsWith('supabase.com') || host.endsWith('supabase.co') ? 'hosted Supabase' : 'other';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const dir = path.resolve(repo, '..', 'fitcraft-backups', stamp);
mkdirSync(dir, { recursive: true });
console.log(`Backing up the ${target} database to ${dir}`);

/**
 * The Supabase CLI, called directly (never through a shell: cmd.exe would
 * mangle `&` or `%` in the database URL). SUPABASE_BIN overrides; otherwise
 * the newest copy npx has cached; otherwise `supabase` on PATH.
 */
function findCli() {
  if (process.env.SUPABASE_BIN) return process.env.SUPABASE_BIN;
  const exe = process.platform === 'win32' ? 'supabase.exe' : 'supabase';
  const cache = process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx') : path.join(process.env.HOME || '', '.npm', '_npx');
  const found = [];
  if (existsSync(cache)) {
    for (const d of readdirSync(cache)) {
      const scope = path.join(cache, d, 'node_modules', '@supabase');
      if (!existsSync(scope)) continue;
      for (const pkg of readdirSync(scope)) {
        const bin = path.join(scope, pkg, 'bin', exe);
        if (existsSync(bin)) found.push({ bin, t: statSync(bin).mtimeMs });
      }
    }
  }
  found.sort((a, b) => b.t - a.t);
  return found[0]?.bin ?? 'supabase';
}
const cli = findCli();
const version = (spawnSync(cli, ['--version'], { encoding: 'utf8' }).stdout || '').trim();
if (!version) {
  console.error('Supabase CLI not found. Run `npx supabase --version` once (it downloads the CLI), or set SUPABASE_BIN.');
  process.exit(1);
}
// v3+ takes the URL as `--remote=<url>`; v2 used `--db-url <url>`.
const urlArgs = Number(version.split('.')[0]) >= 3 ? [`--remote=${url}`] : ['--db-url', url];
console.log(`Using Supabase CLI ${version}`);

const steps = [
  ['roles.sql', ['--role-only']],
  ['schema.sql', []],
  ['data.sql', ['--use-copy', '--data-only']],
];
let failed = false;
for (const [file, flags] of steps) {
  const out = path.join(dir, file);
  const r = spawnSync(cli, ['db', 'dump', ...urlArgs, '-f', out, ...flags], { cwd: repo, encoding: 'utf8' });
  // Never echo the command (it holds the URL); show only a short, scrubbed error.
  const err = `${r.stderr || ''}\n${r.stdout || ''}`
    .replaceAll(url, '<db url>')
    .split('\n')
    .filter((l) => l.trim() && !/npm warn/i.test(l))
    .slice(-2)
    .join(' | ')
    .slice(0, 300);
  let size = 0;
  try {
    size = statSync(out).size;
  } catch {}
  if (r.status === 0 && size > 0) console.log(`  ${file.padEnd(11)} ok   ${(size / 1024).toFixed(0)} KB`);
  else {
    failed = true;
    console.log(`  ${file.padEnd(11)} FAILED ${err}`);
  }
}
console.log(failed ? 'Backup incomplete: fix the error above before migrating.' : 'Backup complete. Keep this folder safe; it contains member data.');
process.exit(failed ? 1 : 0);
