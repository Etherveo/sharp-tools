import type { Dirent } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { config } from '../../config/index.js';
import { processImage } from '../../core/engine.js';
import type { ProcessImageOptions } from '../../core/types.js';
import { runWithConcurrency } from '../../utils/concurrency.js';
import { ValidationError, isAppError } from '../../utils/errors.js';
import {
  buildOutputFilename,
  detectImageFromMagicBytes,
  isSupportedImageExtension,
} from '../../utils/mime.js';
import {
  attachProcessingOptions,
  buildProcessOptionsFromFlags,
  inferTargetFormat,
  parsePositiveInt,
  type ProcessingCliFlags,
} from '../options.js';
import { ProgressReporter, printSummary, type SummaryErrorItem } from '../progress.js';

export interface BatchCommandFlags extends ProcessingCliFlags {
  recursive?: boolean;
  concurrency?: string | number;
  dryRun?: boolean;
  skipExisting?: boolean;
  overwrite?: boolean;
  suffix?: string;
}

export interface BatchExecutionFlags {
  recursive?: boolean;
  concurrency?: number;
  dryRun?: boolean;
  skipExisting?: boolean;
  overwrite?: boolean;
  suffix?: string;
}

interface ScannedFile {
  fullPath: string;
  relativePath: string;
}

interface BatchFileOutcome {
  status: 'succeeded' | 'skipped' | 'failed';
  relativePath: string;
  inputBytes: number;
  outputBytes: number;
  errorMessage?: string;
}

function normalizeForCompare(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSameOrInside(parentDir: string, candidateDir: string): boolean {
  const parent = normalizeForCompare(parentDir);
  const candidate = normalizeForCompare(candidateDir);
  const rel = path.relative(parent, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function scanInputDirectory(
  inputDir: string,
  outputDir: string,
  recursive: boolean,
): Promise<ScannedFile[]> {
  const resolvedInput = path.resolve(inputDir);
  const resolvedOutput = path.resolve(outputDir);
  const outputNestedInsideInput =
    normalizeForCompare(resolvedOutput) !== normalizeForCompare(resolvedInput) &&
    isSameOrInside(resolvedInput, resolvedOutput);

  const collected: ScannedFile[] = [];

  const walk = async (currentDir: string): Promise<void> => {
    const entries: Dirent[] = await fsp.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (!recursive) {
          continue;
        }
        if (outputNestedInsideInput && isSameOrInside(resolvedOutput, fullPath)) {
          continue;
        }
        await walk(fullPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (!isSupportedImageExtension(entry.name)) {
        continue;
      }

      collected.push({
        fullPath,
        relativePath: path.relative(resolvedInput, fullPath),
      });
    }
  };

  await walk(resolvedInput);
  collected.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return collected;
}

export async function executeBatchDirectory(
  inputDirArg: string,
  outputDirArg: string,
  processOptions: ProcessImageOptions,
  flags: BatchExecutionFlags,
): Promise<{ succeeded: number; skipped: number; failed: number }> {
  const startTime = Date.now();
  const inputDir = path.resolve(inputDirArg);
  const outputDir = path.resolve(outputDirArg);

  let inputStat;
  try {
    inputStat = await fsp.stat(inputDir);
  } catch {
    throw new ValidationError(`Direktori input tidak ditemukan: "${inputDirArg}".`);
  }
  if (!inputStat.isDirectory()) {
    throw new ValidationError(`Path input bukan direktori: "${inputDirArg}".`);
  }

  const recursive = flags.recursive === true;
  const dryRun = flags.dryRun === true;
  const overwrite = flags.overwrite === true;
  const skipExisting = flags.skipExisting === true;
  const concurrency = Math.max(1, Math.floor(flags.concurrency ?? config.maxConcurrency));

  const files = await scanInputDirectory(inputDir, outputDir, recursive);

  if (!dryRun && files.length > 0) {
    await fsp.mkdir(outputDir, { recursive: true });
  }

  const reporter = new ProgressReporter();
  let completed = 0;

  let outcomes: BatchFileOutcome[] = [];
  try {
    const runResult = await runWithConcurrency<ScannedFile, BatchFileOutcome>(
      files,
      concurrency,
      async (file) => {
        try {
          const stat = await fsp.stat(file.fullPath);
          const relSubdir = path.dirname(file.relativePath);
          const targetDir = relSubdir === '.' ? outputDir : path.join(outputDir, relSubdir);
          const inputBuffer = await fsp.readFile(file.fullPath);
          const detected = detectImageFromMagicBytes(inputBuffer);
          const targetFormat = inferTargetFormat(
            file.fullPath,
            processOptions,
            detected?.format ?? null,
          );
          const outputName = buildOutputFilename(
            path.basename(file.fullPath),
            targetFormat,
            flags.suffix,
          );
          const targetPath = path.join(targetDir, outputName);
          const exists = await fileExists(targetPath);

          if (exists) {
            if (skipExisting) {
              return {
                status: 'skipped',
                relativePath: file.relativePath,
                inputBytes: stat.size,
                outputBytes: 0,
              };
            }
            if (!overwrite) {
              return {
                status: 'failed',
                relativePath: file.relativePath,
                inputBytes: stat.size,
                outputBytes: 0,
                errorMessage: `File output sudah ada (${outputName}). Gunakan --overwrite atau --skip-existing.`,
              };
            }
          }

          if (dryRun) {
            return {
              status: 'succeeded',
              relativePath: file.relativePath,
              inputBytes: stat.size,
              outputBytes: 0,
            };
          }

          const processed = await processImage(inputBuffer, processOptions);
          await fsp.mkdir(targetDir, { recursive: true });
          await fsp.writeFile(targetPath, processed.buffer);

          return {
            status: 'succeeded',
            relativePath: file.relativePath,
            inputBytes: processed.metadata.inputBytes,
            outputBytes: processed.metadata.outputBytes,
          };
        } catch (err) {
          const message = isAppError(err)
            ? err.message
            : err instanceof Error
              ? err.message
              : String(err);
          return {
            status: 'failed',
            relativePath: file.relativePath,
            inputBytes: 0,
            outputBytes: 0,
            errorMessage: message,
          };
        }
      },
      (info) => {
        completed = info.completed;
        reporter.update(completed, info.total, info.item.relativePath);
      },
    );

    outcomes = runResult.results.map((entry) => entry.value);
  } finally {
    reporter.done();
  }

  let succeeded = 0;
  let skipped = 0;
  let failed = 0;
  let totalInputBytes = 0;
  let totalOutputBytes = 0;
  const errors: SummaryErrorItem[] = [];

  for (const outcome of outcomes) {
    if (outcome.status === 'succeeded') {
      succeeded += 1;
      totalInputBytes += outcome.inputBytes;
      totalOutputBytes += outcome.outputBytes;
    } else if (outcome.status === 'skipped') {
      skipped += 1;
    } else {
      failed += 1;
      errors.push({
        name: outcome.relativePath,
        message: outcome.errorMessage ?? 'Gagal diproses',
      });
    }
  }

  printSummary({
    title: 'Ringkasan Batch Processing',
    dryRun,
    total: files.length,
    succeeded,
    skipped,
    failed,
    totalInputBytes,
    totalOutputBytes,
    durationMs: Date.now() - startTime,
    outputLocation: outputDir,
    errors,
  });

  if (failed > 0) {
    process.exitCode = 1;
  }

  return { succeeded, skipped, failed };
}

export function registerBatchCommand(program: Command): Command {
  const cmd = program
    .command('batch')
    .description('Proses banyak gambar dalam satu direktori')
    .argument('<inputDir>', 'Direktori sumber gambar')
    .argument('<outputDir>', 'Direktori tujuan hasil')
    .option('--recursive', 'Pindai subdirektori secara rekursif')
    .option('--concurrency <n>', `Jumlah proses paralel (default: ${config.maxConcurrency})`)
    .option('--suffix <str>', 'Suffix tambahan sebelum ekstensi output')
    .option('--dry-run', 'Simulasikan proses tanpa menulis file output')
    .option('--skip-existing', 'Lewati file yang sudah ada di output')
    .option('--overwrite', 'Timpa file yang sudah ada di output');

  attachProcessingOptions(cmd);

  cmd.action(async (inputDir: string, outputDir: string, flags: BatchCommandFlags) => {
    try {
      const processOptions = buildProcessOptionsFromFlags(flags);
      const concurrency =
        flags.concurrency !== undefined
          ? parsePositiveInt(flags.concurrency, 'concurrency')
          : config.maxConcurrency;

      await executeBatchDirectory(inputDir, outputDir, processOptions, {
        recursive: flags.recursive,
        concurrency,
        dryRun: flags.dryRun,
        skipExisting: flags.skipExisting,
        overwrite: flags.overwrite,
        suffix: flags.suffix,
      });
    } catch (err) {
      const message = isAppError(err)
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err);
      process.stderr.write(`Error: ${message}\n`);
      process.exitCode = 1;
    }
  });

  return cmd;
}
