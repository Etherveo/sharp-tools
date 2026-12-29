import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGuiServerArgs, startGuiServer } from './server.js';

export type LauncherDecision =
  | { mode: 'gui'; args: string[] }
  | { mode: 'cli'; argv: string[] };

export function decideLauncherMode(rawArgs: readonly string[]): LauncherDecision {
  if (rawArgs.length === 0) {
    return { mode: 'gui', args: [] };
  }
  if (rawArgs[0] === 'gui') {
    return { mode: 'gui', args: rawArgs.slice(1) };
  }
  return { mode: 'cli', argv: ['node', 'imgtool', ...rawArgs] };
}

async function main(): Promise<void> {
  const decision = decideLauncherMode(process.argv.slice(2));

  if (decision.mode === 'gui') {
    const guiOpts = parseGuiServerArgs(decision.args);
    await startGuiServer(guiOpts);
    return;
  }

  const { createCliProgram } = await import('../src/cli/index.js');
  const program = createCliProgram();
  await program.parseAsync(decision.argv);
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  const currentFile = path.resolve(fileURLToPath(import.meta.url));
  const invokedFile = path.resolve(entry);
  if (process.platform === 'win32') {
    return currentFile.toLowerCase() === invokedFile.toLowerCase();
  }
  return currentFile === invokedFile;
}

if (isExecutedDirectly()) {
  void main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  });
}
