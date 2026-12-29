import type { Command } from 'commander';
import { config } from '../../config/index.js';
import { GoogleDriveClient } from '../../drive/client.js';
import { DriveImageService } from '../../drive/service.js';
import type { DriveOutputTarget, DriveProcessOptions } from '../../drive/types.js';
import { DriveAuthError, DriveReadOnlyError, isAppError } from '../../utils/errors.js';
import {
  attachProcessingOptions,
  buildProcessOptionsFromFlags,
  parsePositiveInt,
  type ProcessingCliFlags,
} from '../options.js';
import { ProgressReporter, printSummary, type SummaryErrorItem } from '../progress.js';

export interface DriveCommandFlags extends ProcessingCliFlags {
  outputFolder?: string;
  outputDrive?: string;
  inPlace?: boolean;
  localOutput?: string;
  zipOutput?: string;
  recursive?: boolean;
  concurrency?: string | number;
  dryRun?: boolean;
  skipExisting?: boolean;
  overwrite?: boolean;
  suffix?: string;
}

function resolveDriveOutputTarget(flags: DriveCommandFlags): DriveOutputTarget {
  if (flags.zipOutput && flags.zipOutput.trim().length > 0) {
    return 'zip';
  }
  if (flags.localOutput && flags.localOutput.trim().length > 0) {
    return 'local';
  }
  return 'drive';
}

export function registerDriveCommand(program: Command): Command {
  const cmd = program
    .command('drive')
    .description('Proses gambar dari link folder atau file Google Drive')
    .argument('<driveUrl>', 'URL atau ID folder/file Google Drive sumber')
    .option('--output-folder <name>', 'Nama subfolder output di Drive (default: output)')
    .option('--output-drive <url>', 'URL atau ID folder Google Drive tujuan')
    .option('--in-place', 'Simpan hasil di folder yang sama dengan suffix')
    .option('--local-output <dir>', 'Simpan hasil ke direktori lokal')
    .option('--zip-output <path>', 'Simpan hasil sebagai arsip ZIP lokal')
    .option('--recursive', 'Pindai subfolder Drive secara rekursif')
    .option('--concurrency <n>', `Jumlah proses paralel (default: ${config.maxConcurrency})`)
    .option('--suffix <str>', 'Suffix tambahan sebelum ekstensi output')
    .option('--dry-run', 'Simulasikan proses tanpa mengunduh/menulis hasil')
    .option('--skip-existing', 'Lewati file output yang sudah ada')
    .option('--overwrite', 'Timpa file output yang sudah ada');

  attachProcessingOptions(cmd);

  cmd.action(async (driveUrl: string, flags: DriveCommandFlags) => {
    const reporter = new ProgressReporter();
    try {
      const processOptions = buildProcessOptionsFromFlags(flags);
      const outputTarget = resolveDriveOutputTarget(flags);
      const concurrency =
        flags.concurrency !== undefined
          ? parsePositiveInt(flags.concurrency, 'concurrency')
          : config.maxConcurrency;

      const driveOptions: DriveProcessOptions = {
        driveUrl,
        outputDriveUrl: flags.outputDrive,
        outputFolderName: flags.outputFolder,
        inPlace: flags.inPlace,
        suffix: flags.suffix,
        outputTarget,
        localOutputDir: flags.localOutput,
        zipOutputPath: flags.zipOutput,
        processOptions,
        recursive: flags.recursive,
        skipExisting: flags.skipExisting,
        overwrite: flags.overwrite,
        dryRun: flags.dryRun,
        concurrency,
      };

      const client = new GoogleDriveClient(config);
      const service = new DriveImageService(client);

      let summary;
      try {
        summary = await service.processDriveLink(driveOptions, (event) => {
          reporter.update(event.processed, event.total, event.currentFile);
        });
      } finally {
        reporter.done();
      }

      const errors: SummaryErrorItem[] = summary.files
        .filter((file) => file.status === 'failed')
        .map((file) => ({
          name: file.relativePath,
          message: file.error ?? 'Gagal diproses',
        }));

      printSummary({
        title: `Ringkasan Google Drive (${summary.sourceName})`,
        dryRun: summary.dryRun,
        total: summary.total,
        succeeded: summary.succeeded,
        skipped: summary.skipped,
        failed: summary.failed,
        totalInputBytes: summary.totalInputBytes,
        totalOutputBytes: summary.totalOutputBytes,
        savedBytes: summary.savedBytes,
        savedPercent: summary.savedPercent,
        durationMs: summary.durationMs,
        outputLocation: summary.outputLocation,
        outputWebViewLink: summary.outputWebViewLink,
        errors,
      });

      if (summary.failed > 0) {
        process.exitCode = 1;
      }
    } catch (err) {
      reporter.done();
      if (err instanceof DriveAuthError) {
        process.stderr.write(`Error Autentikasi Google Drive: ${err.message}\n`);
        process.stderr.write(
          'Saran: Atur GOOGLE_SERVICE_ACCOUNT_KEY_FILE / GOOGLE_SERVICE_ACCOUNT_JSON, atau kredensial OAuth2 (GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REFRESH_TOKEN), atau GOOGLE_DRIVE_API_KEY untuk baca publik.\n',
        );
        process.exitCode = 1;
        return;
      }

      if (err instanceof DriveReadOnlyError) {
        process.stderr.write(`Error Akses Google Drive Read-Only: ${err.message}\n`);
        process.stderr.write(
          'Saran: Gunakan --local-output <dir> atau --zip-output <path> untuk menyimpan hasil lokal, atau konfigurasikan Service Account / OAuth2 agar dapat menulis ke Drive.\n',
        );
        process.exitCode = 1;
        return;
      }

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
