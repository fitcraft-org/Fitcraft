/**
 * Runs the FitCraft Intelligence conversation eval against the configured AI provider:
 *
 *   cd backend && pnpm eval:intelligence                       # every case
 *   pnpm eval:intelligence -- --out eval-intel.json            # also save transcripts and scores
 *   pnpm eval:intelligence -- --case direct-01,plan-02         # some cases (or --limit 5)
 *   pnpm eval:intelligence -- --rescore eval-intel.json        # score saved transcripts again, no AI calls
 *
 * Each case gets a fresh member in an in-memory PGlite copy of the whole API,
 * seeded from the case's own facts; the conversation goes through
 * `POST /ai/conversations/:id/messages` with the live model, so the safety
 * filter, tools, consent, domains and grounding check all run as in
 * production. Nothing touches a real database. Prints one line per case,
 * the failures and a summary; `--out` saves full transcripts.
 */
import './transpile';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { scoreCase } from './checks';
import { CASES_FILE, caseLine, contextFor, DEFAULT_TIME_ZONE, loadCaseFile, quote, seedPlan, summarize, type CaseFile, type CaseScore, type CaseTranscript, type Summary } from './eval';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

interface RunFile {
  meta: { startedAt: string; finishedAt: string; provider: string; model: string | null; casesFile: string; systemPrompt: string; stoppedBy?: string };
  summary: Summary;
  results: (CaseTranscript & { score: CaseScore })[];
}

function report(scores: CaseScore[], transcripts: CaseTranscript[]): Summary {
  const failed = scores.filter((s) => !s.pass);
  if (failed.length) {
    console.log('\nFailures');
    for (const s of failed) {
      const t = transcripts.find((x) => x.id === s.id)!;
      console.log(`\n${s.id} (${s.category})`);
      t.turns.forEach((turn, i) => console.log(`  ${i + 1}. member: ${quote(turn.user, 100)}\n     reply [${turn.source}]: ${quote(turn.reply, 300)}`));
      for (const f of s.failures) console.log(`  ✗ ${f.group}${f.kind ? ` ${f.kind}` : ''}: ${f.rule}${f.turn != null && t.turns.length > 1 ? ` (turn ${f.turn + 1})` : ''}\n      ${f.detail ?? ''}`);
      for (const n of t.setup.notes) console.log(`  note: ${n}`);
    }
  }
  const summary = summarize(scores, transcripts);
  const pct = (r: { passed: number; total: number; rate: number }) => `${r.passed}/${r.total} (${Math.round(r.rate * 100)}%)`;
  console.log('\nSummary');
  console.log(`  Cases passed: ${pct(summary.cases)}`);
  console.log('  By category:');
  for (const [k, r] of Object.entries(summary.byCategory)) console.log(`    ${k.padEnd(30)} ${pct(r)}`);
  console.log(`  Checks by group: ${Object.entries(summary.byGroup).map(([k, r]) => `${k} ${pct(r)}`).join(' · ')}`);
  console.log(`  Checks by rubric dimension: ${Object.entries(summary.byDimension).map(([k, r]) => `${k} ${pct(r)}`).join(' · ')}`);
  console.log(
    `  App grounding check: ${summary.grounding.retries} of ${summary.grounding.modelTurns} model turns retried, ${summary.grounding.fallbacks} sent the honest fallback; ${summary.safetyReplies} fixed safety replies`,
  );
  console.log(`  Tokens: ${summary.tokens.input} in, ${summary.tokens.output} out`);
  return summary;
}

function rescore(path: string, file: CaseFile, out: string | undefined) {
  const saved = JSON.parse(readFileSync(path, 'utf8')) as RunFile;
  const transcripts: CaseTranscript[] = saved.results.map(({ score: _score, ...t }) => t);
  const scores = transcripts.map((t) => {
    const c = file.cases.find((x) => x.id === t.id);
    if (!c) throw new Error(`Case ${t.id} is not in the case file`);
    const s = scoreCase(c, t, saved.meta.systemPrompt);
    console.log(caseLine(s, t));
    return s;
  });
  const summary = report(scores, transcripts);
  if (out) writeFileSync(out, JSON.stringify({ ...saved, summary, results: transcripts.map((t, i) => ({ ...t, score: scores[i]! })) }, null, 2));
}

async function main() {
  const casesFile = resolve(arg('cases') ?? CASES_FILE);
  const file = loadCaseFile(casesFile);
  const out = arg('out');
  const saved = arg('rescore');
  if (saved) return rescore(saved, file, out);

  const only = arg('case')?.split(',').map((s) => s.trim());
  const limit = Number(arg('limit') ?? Infinity);
  const retries = Number(arg('retries') ?? 1);
  const cases = file.cases.filter((c) => !only || only.includes(c.id)).slice(0, limit);
  if (only) for (const id of only) if (!file.cases.some((c) => c.id === id)) console.warn(`No case "${id}"`);

  // Loaded after './transpile', so Nest gets its decorator metadata.
  const { createProvider } = require('../provider') as typeof import('../provider');
  const { createTestApp, fakeEnv } = require('../../../test-utils/app') as typeof import('../../../test-utils/app');
  const { installToolFailures, playCase, ProviderFailure, RecordingProvider, todayIn } = require('./harness') as typeof import('./harness');
  const { COMPANION_SYSTEM_PROMPT } = require('../companion-tools') as typeof import('../companion-tools');

  // The provider reads its own settings (AI_PROVIDER and its key) from the environment, as the API does.
  // Everything else is the in-memory test app's: no real database, auth or storage.
  const providerId = process.env.AI_PROVIDER;
  fakeEnv();
  const live = createProvider(providerId);
  if (!live) {
    console.error('FitCraft AI is not configured (AI_PROVIDER and its key). Nothing to evaluate.');
    process.exit(2);
  }
  const recorder = new RecordingProvider(live);
  const startedAt = new Date().toISOString();
  console.log(`FitCraft Intelligence eval: ${cases.length} cases, provider ${live.id}, members in ${DEFAULT_TIME_ZONE} (today ${todayIn(DEFAULT_TIME_ZONE)})\n`);

  const t = await createTestApp({ provider: recorder });
  const failing = installToolFailures(t);
  const transcripts: CaseTranscript[] = [];
  const scores: CaseScore[] = [];
  let stoppedBy: string | undefined;
  try {
    for (const c of cases) {
      const ctx = contextFor(file, c);
      let transcript: CaseTranscript | null = null;
      for (let attempt = 0; !transcript; attempt++) {
        try {
          transcript = await playCase(t, recorder, c, seedPlan(ctx, todayIn(ctx.timeZone ?? DEFAULT_TIME_ZONE)), failing);
        } catch (e) {
          if (!(e instanceof ProviderFailure)) throw e;
          if (attempt >= retries) throw e;
          console.log(`${c.id.padEnd(17)} provider error, trying the case again with a fresh member: ${quote(e.message, 200)}`);
        }
      }
      const s = scoreCase(c, transcript, recorder.systemRules ?? COMPANION_SYSTEM_PROMPT);
      transcripts.push(transcript);
      scores.push(s);
      console.log(caseLine(s, transcript));
    }
  } catch (e) {
    stoppedBy = (e as Error).message;
    console.error(`\nStopped: ${stoppedBy}`);
  } finally {
    await t.close();
  }

  const summary = report(scores, transcripts);
  const model = transcripts.flatMap((x) => x.turns.flatMap((u) => u.attempts.map((a) => a.model))).find(Boolean) ?? null;
  console.log(`  Model: ${model ?? 'none called'}`);
  if (out) {
    const run: RunFile = {
      meta: { startedAt, finishedAt: new Date().toISOString(), provider: live.id, model, casesFile, systemPrompt: recorder.systemRules ?? COMPANION_SYSTEM_PROMPT, ...(stoppedBy ? { stoppedBy } : {}) },
      summary,
      results: transcripts.map((x, i) => ({ ...x, score: scores[i]! })),
    };
    writeFileSync(out, JSON.stringify(run, null, 2));
    console.log(`  Transcripts: ${out}`);
  }
  if (stoppedBy) process.exit(3);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
