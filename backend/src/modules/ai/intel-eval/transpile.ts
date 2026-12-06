import Module from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/**
 * Imported first by the eval runner, for its side effect. Nest resolves
 * constructor dependencies from decorator metadata, which tsx (esbuild)
 * cannot emit, so the whole app could not start under `--import tsx`. This
 * compiles the backend's own .ts files with TypeScript itself (the compiler
 * the build uses, with the backend tsconfig) as they are required; tsx still
 * resolves modules and handles everything in node_modules. Not used by the
 * app or the tests (vitest emits the metadata itself).
 */

type CompileHook = (mod: { _compile(code: string, file: string): void }, file: string) => void;

const TSCONFIG = join(__dirname, '..', '..', '..', '..', 'tsconfig.json');
const parsed = ts.getParsedCommandLineOfConfigFile(TSCONFIG, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined });
const options: ts.CompilerOptions = {
  ...parsed?.options,
  module: ts.ModuleKind.CommonJS,
  experimentalDecorators: true,
  emitDecoratorMetadata: true,
  sourceMap: false,
  inlineSourceMap: true,
  inlineSources: true,
  declaration: false,
  noEmit: false,
};

const extensions = (Module as unknown as { _extensions: Record<string, CompileHook> })._extensions;
const fallback = extensions['.ts'];
extensions['.ts'] = (mod, file) => {
  if (fallback && /[\\/]node_modules[\\/]/.test(file)) return fallback(mod, file);
  const out = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: options });
  mod._compile(out.outputText, file);
};
