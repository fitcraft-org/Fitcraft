// Cross-platform dev runner: TypeScript watch build + Node watch restart.
// (The Nest CLI needs a newer Node; tsx/esbuild cannot emit decorator metadata.)
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const run = (cmd, args) =>
  spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });

const tsc = run('npx', ['tsc', '-p', 'tsconfig.build.json', '--watch', '--preserveWatchOutput']);

const wait = setInterval(() => {
  if (!existsSync('dist/main.js')) return;
  clearInterval(wait);
  const node = run('node', [
    '--env-file-if-exists=.env',
    '--enable-source-maps',
    '--watch-path=dist',
    'dist/main.js',
  ]);
  const stop = () => {
    tsc.kill();
    node.kill();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}, 500);
