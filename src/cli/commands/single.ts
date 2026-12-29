import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { processImage } from '../../core/engine.js';
import type { ProcessImageOptions } from '../../core/types.js';
import { ValidationError, isAppError } from '../../utils/errors.js';
import { buildOutputFilename, detectImageFromMagicBytes } from '../../utils/mime.js';
import {
  attachProcessingOptions,
  buildProcessOptionsFromFlags,
  formatBytes,
  inferTargetFormat,
  type ProcessingCliFlags,
} from '../options.js';
import { printSummary } from '../progress.js';

export interface SingleCommandFlags extends ProcessingCliFlags {
  suffix?: string;
  dryRun?: boolean;
  skipExisting?: boolean;
  overwrite?: boolean;
}

export interface SingleExecutionFlags {
  suffix?: string;
  dryRun?: boolean;
  skipExisting?: boolean;
  overwrite?: boolean;
}

async function pathStatOrNull(targetPath: string) {
  try {
    return await fsp.stat(targetPath);
  } catch {
    return null;
  }
}

async function resolveSingleOutputPath(
  inputPath: string,
  outputArg: string,
  options: ProcessImageOptions,
  inputBuffer: Buffer,
  suffix?: string,
): Promise<{ targetPath: string; isDirectoryTarget: boolean }> {
  const outputStat = await pathStatOrNull(outputArg);
  const hasExtension = path.extname(outputArg).length > 0;
  const isDirectoryTarget =
    (outputStat !== null && outputStat.isDirectory()) || (outputStat === null && !hasExtension);

  if (!isDirectoryTarget) {
    return { targetPath: path.resolve(outputArg), isDirectoryTarget: false };
  }

  const detected = detectImageFromMagicBytes(inputBuffer);
  const targetFormat = inferTargetFormat(inputPath, options, detected?.format ?? null);
  const outputName = buildOutputFilename(path.basename(inputPath), targetFormat, suffix);
  return {
    targetPath: path.resolve(outputArg, outputName),
    isDirectoryTarget: true,
  };
}

export async function executeSingleFile(
  inputArg: string,
  outputArg: string,
  processOptions: ProcessImageOptions,
  flags: SingleExecutionFlags,
): Promise<{ succeeded: number; skipped: number; failed: number }> {
  const startTime = Date.now();
  const inputPath = path.resolve(inputArg);
  const inputStat = await pathStatOrNull(inputPath);
  if (!inputStat || !inputStat.isFile()) {
    throw new ValidationError(`File input tidak ditemukan atau bukan file: "${inputArg}".`);
  }

  const dryRun = flags.dryRun === true;
  const overwrite = flags.overwrite === true;
  const skipExisting = flags.skipExisting === true;

  const inputBuffer = await fsp.readFile(inputPath);
  const { targetPath } = await resolveSingleOutputPath(
    inputPath,
    outputArg,
    processOptions,
    inputBuffer,
    flags.suffix,
  );

  const existingOut = await pathStatOrNull(targetPath);
  if (existingOut !== null) {
    if (skipExisting) {
      printSummary({
        title: 'Ringkasan Single Image',
        dryRun,
        total: 1,
        succeeded: 0,
        skipped: 1,
        failed: 0,
        totalInputBytes: 0,
        totalOutputBytes: 0,
        savedBytes: 0,
        savedPercent: 0,
        durationMs: Date.now() - startTime,
        outputLocation: `${targetPath} (dilewati karena sudah ada)`,
      });
      return { succeeded: 0, skipped: 1, failed: 0 };
    }

    if (!overwrite) {
      throw new ValidationError(
        `File output sudah ada: "${targetPath}". Gunakan --overwrite untuk menimpa atau --skip-existing untuk melewati.`,
      );
    }
  }

  if (dryRun) {
    const detected = detectImageFromMagicBytes(inputBuffer);
    const targetFormat = inferTargetFormat(inputPath, processOptions, detected?.format ?? null);
    process.stdout.write(
      `[DRY RUN] Rencana: ${inputPath} (${formatBytes(inputBuffer.length)}) -> ${targetPath} (mode: ${processOptions.mode}, format: ${targetFormat})\n`,
    );
    printSummary({
      title: 'Ringkasan Single Image',
      dryRun: true,
      total: 1,
      succeeded: 1,
      skipped: 0,
      failed: 0,
      totalInputBytes: inputBuffer.length,
      totalOutputBytes: 0,
      durationMs: Date.now() - startTime,
      outputLocation: targetPath,
    });
    return { succeeded: 1, skipped: 0, failed: 0 };
  }

  const result = await processImage(inputBuffer, processOptions);
  await fsp.mkdir(path.dirname(targetPath), { recursive: true });
  await fsp.writeFile(targetPath, result.buffer);

  printSummary({
    title: 'Ringkasan Single Image',
    dryRun: false,
    total: 1,
    succeeded: 1,
    skipped: 0,
    failed: 0,
    totalInputBytes: result.metadata.inputBytes,
    totalOutputBytes: result.metadata.outputBytes,
    savedBytes: result.metadata.savedBytes,
    savedPercent: result.metadata.savedPercent,
    durationMs: result.metadata.durationMs,
    outputLocation: `${targetPath} (${result.metadata.inputWidth}x${result.metadata.inputHeight} -> ${result.metadata.outputWidth}x${result.metadata.outputHeight}, ${result.metadata.inputFormat} -> ${result.metadata.outputFormat})`,
  });

  return { succeeded: 1, skipped: 0, failed: 0 };
}

export function registerSingleCommand(program: Command): Command {
  const cmd = program
    .command('single')
    .description('Proses satu file gambar')
    .argument('<input>', 'Path file gambar input')
    .argument('<output>', 'Path file output atau direktori output')
    .option('--suffix <str>', 'Suffix tambahan sebelum ekstensi output')
    .option('--dry-run', 'Simulasikan proses tanpa menulis file output')
    .option('--skip-existing', 'Lewati jika file output sudah ada')
    .option('--overwrite', 'Timpa jika file output sudah ada');

  attachProcessingOptions(cmd);

  cmd.action(async (input: string, output: string, flags: SingleCommandFlags) => {
    try {
      const processOptions = buildProcessOptionsFromFlags(flags);
      await executeSingleFile(input, output, processOptions, {
        suffix: flags.suffix,
        dryRun: flags.dryRun,
        skipExisting: flags.skipExisting,
        overwrite: flags.overwrite,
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
