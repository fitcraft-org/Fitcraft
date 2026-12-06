#!/usr/bin/env node
/**
 * FitCraft pre-deploy check. Local and read-only: it never touches a hosted
 * service or a database, and never prints an env value.
 *
 *   pnpm predeploy:check                          # target env file: backend/.env.cloud
 *   pnpm predeploy:check --env backend/.env       # check against another env file (names only)
 *   pnpm predeploy:check --skip web,lint          # skip steps by id (see --list)
 *   pnpm predeploy:check --list                   # list step ids
 *
 * Steps: build the shared packages, typecheck backend / packages / mobile,
 * backend tests, mobile lint, migrations journal, render.yaml and EAS env
 * coverage, target env file key names, and the web export build.
 * Each command's full output goes to a log file in the OS temp folder; only
 * the tail of a failing step is printed. Exit code 1 if any step fails.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOG_DIR = join(tmpdir(), 'fitcraft-predeploy');
const STEP_TIMEOUT_MS = 15 * 60_000;

// ------------------------------------------------------------------ args
const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const v = args[i + 1];
  if (!v || v.startsWith('--')) fail(`${name} needs a value`);
  return v;
};
function fail(msg) {
  console.error(`predeploy-check: ${msg}`);
  process.exit(2);
}
const envFileArg = argValue('--env') ?? 'backend/.env.cloud';
const skip = new Set((argValue('--skip') ?? '').split(',').map((s) => s.trim()).filter(Boolean));

// ------------------------------------------------------------------ env knowledge
/** Keys the backend schema declares (parsed from env.ts so this never drifts). */
function schemaKeys() {
  const src = readFileSync(join(ROOT, 'backend/src/config/env.ts'), 'utf8');
  const body = src.slice(src.indexOf('z.object({'), src.indexOf('});', src.indexOf('z.object({')));
  return [...body.matchAll(/^\s{2}([A-Z][A-Z0-9_]*):/gm)].map((m) => m[1]);
}
/** Must be in the deploy env (the API will not boot, or media/reel URLs break, without them). */
const REQUIRED = ['DATABASE_URL', 'SUPABASE_URL', 'MEDIA_BASE_URL'];
/** Expected for production; missing means a feature is off. */
const RECOMMENDED = {
  CORS_ORIGINS: 'website/admin cannot call the API from a browser',
  JOB_SECRET: 'weekly recap job routes answer 404',
  AI_PROVIDER: 'AI chat and meal photos are off (503)',
  NVIDIA_API_KEY: 'AI cannot run when AI_PROVIDER=nvidia',
};
/** Read by scripts, never by the running API. */
const SCRIPT_ONLY = ['SUPABASE_SERVICE_ROLE_KEY', 'E2E_SUPABASE_ANON_KEY', 'E2E_SUPABASE_SERVICE_ROLE_KEY'];
/** In env.ts but intentionally left out of render.yaml. */
const RENDER_OMITTED = { SUPABASE_JWT_SECRET: 'leave unset: tokens are verified with JWKS' };

/** Names only. Values are read by the parser but never kept or printed. */
function envFileNames(path) {
  const names = new Set();
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(raw);
    if (m && !raw.trimStart().startsWith('#')) names.add(m[1]);
  }
  return names;
}

// ------------------------------------------------------------------ helpers
function run(id, command, cwd = ROOT) {
  mkdirSync(LOG_DIR, { recursive: true });
  const logPath = join(LOG_DIR, `${id}.log`);
  const log = createWriteStream(logPath);
  return new Promise((done) => {
    const child = spawn(command, { cwd, shell: true, env: { ...process.env, CI: '1', FORCE_COLOR: '0' } });
    let tail = '';
    const onData = (d) => {
      log.write(d);
      tail = (tail + d.toString()).slice(-20_000);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const timer = setTimeout(() => child.kill(), STEP_TIMEOUT_MS);
    child.on('close', (code) => {
      clearTimeout(timer);
      log.end();
      done({ ok: code === 0, code, tail, logPath });
    });
  });
}

const lastLines = (text, n) =>
  text
    .replace(/\x1b\[[0-9;]*m/g, '')
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(-n)
    .join('\n');

// ------------------------------------------------------------------ steps
const exportDir = join(LOG_DIR, 'web-export');

/** Each step returns { status: 'PASS'|'FAIL'|'WARN'|'SKIP', note, detail? }. */
const STEPS = [
  {
    id: 'packages',
    label: 'Build shared packages',
    async run() {
      const r = await run('packages', 'pnpm turbo run build --filter "./packages/*"');
      return r.ok ? { status: 'PASS', note: 'shared, geo, nutrition, ui-tokens' } : cmdFail(r);
    },
  },
  {
    id: 'tsc-backend',
    label: 'Typecheck backend',
    async run() {
      return cmdResult(await run('tsc-backend', 'pnpm --filter @fitcraft/backend typecheck'));
    },
  },
  {
    id: 'tsc-packages',
    label: 'Typecheck shared packages',
    async run() {
      return cmdResult(await run('tsc-packages', 'pnpm --filter "./packages/*" typecheck'));
    },
  },
  {
    id: 'tsc-mobile',
    label: 'Typecheck mobile',
    async run() {
      return cmdResult(await run('tsc-mobile', 'pnpm --filter @fitcraft/mobile typecheck'));
    },
  },
  {
    id: 'tests',
    label: 'Backend tests (vitest)',
    async run() {
      const r = await run('tests', 'pnpm --filter @fitcraft/backend test');
      const clean = r.tail.replace(/\x1b\[[0-9;]*m/g, '');
      const files = /Test Files\s+([^\n]+)/.exec(clean)?.[1]?.trim();
      const tests = /\n\s*Tests\s+([^\n]+)/.exec(clean)?.[1]?.trim();
      const note = [files && `files: ${files}`, tests && `tests: ${tests}`].filter(Boolean).join('; ');
      return r.ok ? { status: 'PASS', note } : { ...cmdFail(r), note: note || 'see log' };
    },
  },
  {
    id: 'lint',
    label: 'Mobile lint',
    async run() {
      const r = await run('lint', 'pnpm --filter @fitcraft/mobile lint');
      const clean = r.tail.replace(/\x1b\[[0-9;]*m/g, '');
      const summary = /(\d+) problems? \((\d+) errors?, (\d+) warnings?\)/.exec(clean);
      if (!r.ok) return { ...cmdFail(r), note: summary ? summary[0] : 'see log' };
      return summary && Number(summary[3]) > 0 ? { status: 'WARN', note: `${summary[3]} warnings, 0 errors` } : { status: 'PASS', note: 'no problems' };
    },
  },
  {
    id: 'journal',
    label: 'Migrations journal',
    async run() {
      const dir = join(ROOT, 'backend/drizzle');
      const journal = JSON.parse(readFileSync(join(dir, 'meta/_journal.json'), 'utf8'));
      const entries = journal.entries ?? [];
      const sqlFiles = readdirSync(dir).filter((f) => f.endsWith('.sql'));
      const problems = [];
      const tags = new Set(entries.map((e) => e.tag));
      for (const e of entries) if (!sqlFiles.includes(`${e.tag}.sql`)) problems.push(`journal entry ${e.tag} has no ${e.tag}.sql`);
      for (const f of sqlFiles) if (!tags.has(f.replace(/\.sql$/, ''))) problems.push(`${f} is not in the journal`);
      entries.forEach((e, i) => {
        if (e.idx !== i) problems.push(`entry ${e.tag}: idx ${e.idx}, expected ${i}`);
        const prefix = Number(/^(\d+)_/.exec(e.tag)?.[1]);
        if (prefix !== e.idx) problems.push(`entry ${e.tag}: file number does not match idx ${e.idx}`);
        // drizzle's migrator only applies entries newer than the last applied one, so order matters.
        if (i > 0 && !(e.when > entries[i - 1].when)) problems.push(`entry ${e.tag}: timestamp is not after ${entries[i - 1].tag} (would be skipped on a migrated DB)`);
        if (!existsSync(join(dir, 'meta', `${String(e.idx).padStart(4, '0')}_snapshot.json`))) problems.push(`entry ${e.tag}: snapshot missing`);
      });
      if (problems.length) return { status: 'FAIL', note: `${problems.length} problem(s)`, detail: problems.join('\n') };
      return { status: 'PASS', note: `${entries.length} migrations, ${entries[0]?.tag.slice(0, 4)}..${entries.at(-1)?.tag}` };
    },
  },
  {
    id: 'render',
    label: 'render.yaml covers env.ts',
    async run() {
      const yaml = readFileSync(join(ROOT, 'render.yaml'), 'utf8');
      const listed = new Set([...yaml.matchAll(/^\s*-\s*key:\s*([A-Z0-9_]+)/gm)].map((m) => m[1]));
      const missing = schemaKeys().filter((k) => !listed.has(k) && !(k in RENDER_OMITTED));
      const extra = [...listed].filter((k) => !schemaKeys().includes(k));
      if (missing.length) return { status: 'FAIL', note: `not in render.yaml: ${missing.join(', ')}` };
      if (extra.length) return { status: 'WARN', note: `render.yaml keys the API does not read: ${extra.join(', ')}` };
      return { status: 'PASS', note: `${listed.size} keys; omitted on purpose: ${Object.keys(RENDER_OMITTED).join(', ')}` };
    },
  },
  {
    id: 'eas',
    label: 'EAS profiles env (names)',
    async run() {
      const eas = JSON.parse(readFileSync(join(ROOT, 'mobile/eas.json'), 'utf8'));
      const used = new Set();
      const walk = (d) => {
        for (const f of readdirSync(d, { withFileTypes: true })) {
          const p = join(d, f.name);
          if (f.isDirectory()) walk(p);
          else if (/\.(tsx?|jsx?)$/.test(f.name)) for (const m of readFileSync(p, 'utf8').matchAll(/process\.env\.(EXPO_PUBLIC_[A-Z0-9_]+)/g)) used.add(m[1]);
        }
      };
      walk(join(ROOT, 'mobile/src'));
      const problems = [];
      for (const profile of ['preview', 'production']) {
        const env = eas.build?.[profile]?.env ?? {};
        const missing = [...used].filter((k) => !(k in env));
        if (missing.length) problems.push(`${profile}: missing ${missing.join(', ')}`);
      }
      if (!eas.build?.production?.autoIncrement) problems.push('production: no autoIncrement');
      if (eas.cli?.appVersionSource !== 'remote') problems.push('cli.appVersionSource is not "remote"');
      if (problems.length) return { status: 'FAIL', note: problems.join('; ') };
      return { status: 'PASS', note: `${[...used].sort().join(', ')} in preview + production; autoIncrement on` };
    },
  },
  {
    id: 'env',
    label: `Env names in ${envFileArg}`,
    async run() {
      const path = resolve(ROOT, envFileArg);
      if (!existsSync(path)) return { status: 'FAIL', note: `${envFileArg} not found` };
      const names = envFileNames(path);
      const missing = REQUIRED.filter((k) => !names.has(k));
      const absent = Object.keys(RECOMMENDED).filter((k) => !names.has(k));
      const known = new Set([...schemaKeys(), ...SCRIPT_ONLY]);
      const unknown = [...names].filter((k) => !known.has(k));
      const notes = [`${names.size} keys`];
      if (missing.length) notes.push(`missing required: ${missing.join(', ')}`);
      if (absent.length) notes.push(`missing recommended: ${absent.join(', ')}`);
      if (unknown.length) notes.push(`unknown (typo?): ${unknown.join(', ')}`);
      const detail = absent.map((k) => `${k}: ${RECOMMENDED[k]}`).join('\n') || undefined;
      if (missing.length) return { status: 'FAIL', note: notes.join('; '), detail };
      return { status: absent.length || unknown.length ? 'WARN' : 'PASS', note: notes.join('; '), detail };
    },
  },
  {
    id: 'web',
    label: 'Web export build',
    async run() {
      rmSync(exportDir, { recursive: true, force: true });
      const r = await run('web', `pnpm --filter @fitcraft/mobile exec expo export --platform web --output-dir "${exportDir}"`);
      const ok = r.ok && existsSync(join(exportDir, 'index.html'));
      // The bundle has the EXPO_PUBLIC_* values inlined; don't leave it lying around.
      rmSync(exportDir, { recursive: true, force: true });
      if (!ok) return cmdFail(r);
      return { status: 'PASS', note: 'expo export --platform web (output discarded)' };
    },
  },
];

function cmdResult(r) {
  return r.ok ? { status: 'PASS', note: '' } : cmdFail(r);
}
function cmdFail(r) {
  return { status: 'FAIL', note: `exit ${r.code}; log: ${r.logPath}`, detail: lastLines(r.tail, 15) };
}

// ------------------------------------------------------------------ main
if (args.includes('--list')) {
  for (const s of STEPS) console.log(`${s.id.padEnd(14)} ${s.label}`);
  process.exit(0);
}
for (const id of skip) if (!STEPS.some((s) => s.id === id)) fail(`unknown step "${id}" (see --list)`);

console.log(`FitCraft pre-deploy check  (env file: ${relative(ROOT, resolve(ROOT, envFileArg)) || envFileArg}, names only)\n`);
const results = [];
for (const step of STEPS) {
  if (skip.has(step.id)) {
    results.push({ step, status: 'SKIP', note: 'skipped', ms: 0 });
    continue;
  }
  process.stdout.write(`  ${step.label} ... `);
  const t0 = Date.now();
  let res;
  try {
    res = await step.run();
  } catch (err) {
    res = { status: 'FAIL', note: String(err?.message ?? err) };
  }
  const ms = Date.now() - t0;
  console.log(res.status);
  results.push({ step, ...res, ms });
}

const w = Math.max(...results.map((r) => r.step.label.length));
const line = `+-${'-'.repeat(w)}-+------+--------+`;
console.log(`\n${line}\n| ${'Step'.padEnd(w)} | Res  | Time   | Note\n${line}`);
for (const r of results) {
  const t = r.ms ? `${(r.ms / 1000).toFixed(1)}s` : '-';
  console.log(`| ${r.step.label.padEnd(w)} | ${r.status.padEnd(4)} | ${t.padStart(6)} | ${r.note ?? ''}`);
}
console.log(line);

for (const r of results.filter((x) => x.detail && x.status !== 'PASS')) {
  console.log(`\n${r.status}: ${r.step.label}\n${r.detail.replace(/^/gm, '    ')}`);
}

const failed = results.filter((r) => r.status === 'FAIL').length;
const warned = results.filter((r) => r.status === 'WARN').length;
console.log(`\n${failed ? `FAILED: ${failed} step(s)` : 'All checks passed'}${warned ? `, ${warned} warning(s)` : ''}. Logs: ${LOG_DIR}`);
process.exit(failed ? 1 : 0);
