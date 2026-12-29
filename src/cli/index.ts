#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { isAppError } from '../utils/errors.js';
import { registerBatchCommand } from './commands/batch.js';
import { registerDriveCommand } from './commands/drive.js';
import { registerPresetCommand } from './commands/preset.js';
import { registerServeCommand } from './commands/serve.js';
import { registerSingleCommand } from './commands/single.js';

export function createCliProgram(): Command {
  const program = new Command();

  program
    .name('imgtool')
    .version('1.0.0')
    .description(
      'CLI pemrosesan gambar modular berbasis Sharp (single, batch, Google Drive, preset, dan REST API server)',
    );

  registerSingleCommand(program);
  registerBatchCommand(program);
  registerDriveCommand(program);
  registerPresetCommand(program);
  registerServeCommand(program);

  return program;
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
  const program = createCliProgram();
  program.parseAsync(process.argv).catch((err: unknown) => {
    const message = isAppError(err)
      ? err.message
      : err instanceof Error
        ? err.message
        : String(err);
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  });
}
