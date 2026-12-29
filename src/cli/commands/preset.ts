import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { config } from '../../config/index.js';
import { listPresetsSummary } from '../../core/presets.js';
import { ValidationError, isAppError } from '../../utils/errors.js';
import {
  attachProcessingOptions,
  buildProcessOptionsFromFlags,
  parsePositiveInt,
  type ProcessingCliFlags,
} from '../options.js';
import { executeBatchDirectory } from './batch.js';
import { executeSingleFile } from './single.js';

interface PresetApplyFlags extends ProcessingCliFlags {
  suffix?: string;
  dryRun?: boolean;
  skipExisting?: boolean;
  overwrite?: boolean;
  recursive?: boolean;
  concurrency?: string | number;
}

function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((header, colIdx) => {
    let max = header.length;
    for (const row of rows) {
      const cell = row[colIdx] ?? '';
      if (cell.length > max) {
        max = cell.length;
      }
    }
    return max;
  });

  const renderRow = (cells: string[]) =>
    cells.map((cell, colIdx) => cell.padEnd(widths[colIdx] ?? 0)).join('  ');

  const separator = widths.map((w) => '-'.repeat(w)).join('  ');
  return [renderRow(headers), separator, ...rows.map(renderRow)].join('\n');
}

export function registerPresetCommand(program: Command): Command {
  const presetCmd = program
    .command('preset')
    .description('Lihat dan terapkan preset resolusi atau pemrosesan gambar');

  presetCmd
    .command('list')
    .description('Tampilkan daftar preset resolusi dan preset pemrosesan')
    .option('--json', 'Tampilkan output dalam format JSON')
    .action((options: { json?: boolean }) => {
      const summary = listPresetsSummary();

      if (options.json) {
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        return;
      }

      const resRows = summary.resolutionPresets.map((p) => [
        p.name,
        `${p.width}x${p.height}`,
        p.label,
      ]);

      const procRows = summary.processingPresets.map((p) => {
        const resText =
          p.options.resolution?.preset ??
          p.options.resolution?.size ??
          (p.options.resolution?.width || p.options.resolution?.height
            ? `${p.options.resolution?.width ?? '?'}x${p.options.resolution?.height ?? '?'}`
            : 'asli');
        return [
          p.name,
          p.options.mode,
          p.options.format ?? 'original',
          resText,
          p.options.quality !== undefined ? String(p.options.quality) : '-',
          p.description,
        ];
      });

      const lines = [
        'Preset Resolusi:',
        formatTable(['Nama', 'Dimensi', 'Label'], resRows),
        '',
        'Preset Pemrosesan (Workflow):',
        formatTable(['Nama', 'Mode', 'Format', 'Resolusi', 'Kualitas', 'Deskripsi'], procRows),
        '',
        `Mode didukung   : ${summary.modes.join(', ')}`,
        `Format didukung : original, ${summary.formats.join(', ')}`,
        `Fit didukung    : ${summary.fits.join(', ')}`,
        `Posisi didukung : ${summary.positions.join(', ')}`,
        '',
      ];

      process.stdout.write(lines.join('\n'));
    });

  const applyCmd = presetCmd
    .command('apply')
    .description('Terapkan preset ke satu file gambar atau direktori')
    .argument('<presetName>', 'Nama preset resolusi atau pemrosesan')
    .argument('<input>', 'Path file atau direktori input')
    .argument('<output>', 'Path file output atau direktori output')
    .option('--suffix <str>', 'Suffix tambahan sebelum ekstensi output')
    .option('--dry-run', 'Simulasikan proses tanpa menulis file output')
    .option('--skip-existing', 'Lewati file output yang sudah ada')
    .option('--overwrite', 'Timpa file output yang sudah ada')
    .option('--recursive', 'Pindai subdirektori secara rekursif (mode direktori)')
    .option('--concurrency <n>', `Jumlah proses paralel untuk direktori (default: ${config.maxConcurrency})`);

  attachProcessingOptions(applyCmd);

  applyCmd.action(
    async (
      presetName: string,
      input: string,
      output: string,
      flags: PresetApplyFlags,
    ) => {
      try {
        const mergedFlags: ProcessingCliFlags = {
          ...flags,
          preset: presetName,
        };
        const processOptions = buildProcessOptionsFromFlags(mergedFlags);

        let stat;
        try {
          stat = await fsp.stat(path.resolve(input));
        } catch {
          throw new ValidationError(`Path input tidak ditemukan: "${input}".`);
        }

        if (stat.isDirectory()) {
          const concurrency =
            flags.concurrency !== undefined
              ? parsePositiveInt(flags.concurrency, 'concurrency')
              : config.maxConcurrency;
          await executeBatchDirectory(input, output, processOptions, {
            recursive: flags.recursive,
            concurrency,
            dryRun: flags.dryRun,
            skipExisting: flags.skipExisting,
            overwrite: flags.overwrite,
            suffix: flags.suffix,
          });
          return;
        }

        if (stat.isFile()) {
          await executeSingleFile(input, output, processOptions, {
            suffix: flags.suffix,
            dryRun: flags.dryRun,
            skipExisting: flags.skipExisting,
            overwrite: flags.overwrite,
          });
          return;
        }

        throw new ValidationError(`Path input harus berupa file atau direktori: "${input}".`);
      } catch (err) {
        const message = isAppError(err)
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err);
        process.stderr.write(`Error: ${message}\n`);
        process.exitCode = 1;
      }
    },
  );

  return presetCmd;
}
