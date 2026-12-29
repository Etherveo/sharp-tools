import { spawn } from 'node:child_process';
import type { Dirent } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { sendSuccess } from '../src/api/middleware.js';
import { processFieldsSchema, toProcessImageOptions } from '../src/api/schemas.js';
import { executeBatchDirectory } from '../src/cli/commands/batch.js';
import { executeSingleFile } from '../src/cli/commands/single.js';
import type { AppConfig } from '../src/config/index.js';
import { SecurityError, ValidationError } from '../src/utils/errors.js';
import { isSupportedImageExtension } from '../src/utils/mime.js';

export interface LocalBridgeOptions {
  appConfig: AppConfig;
  allowOpenFolder?: boolean;
}

export interface DirectoryEntryInfo {
  name: string;
  path: string;
}

export interface SampleImageInfo {
  name: string;
  size: number;
}

export interface ScannedImagePreview {
  relativePath: string;
  size: number;
}

const WINDOWS_ROOTS_TOKEN = '__ROOTS__';
const MAX_SAMPLE_IMAGES = 12;
const MAX_SCAN_PREVIEW_FILES = 200;

const TRUE_STRINGS = new Set(['true', '1', 'yes', 'on']);
const FALSE_STRINGS = new Set(['false', '0', 'no', 'off']);

const optionalBoolean = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === '') return undefined;
    if (TRUE_STRINGS.has(trimmed)) return true;
    if (FALSE_STRINGS.has(trimmed)) return false;
  }
  return value;
}, z.boolean().optional());

const optionalString = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return value;
}, z.string().min(1).optional());

const optionalConcurrency = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    const parsed = Number(trimmed);
    return Number.isNaN(parsed) ? value : parsed;
  }
  return value;
}, z.number().int().min(1).max(64).optional());

const browseDirBodySchema = z.object({
  dirPath: z.string().optional(),
});

const scanFolderBodySchema = z.object({
  inputDir: z.string().trim().min(1, 'Field "inputDir" is required.'),
  recursive: optionalBoolean,
  outputDir: optionalString,
});

const singleFileBodySchema = z.object({
  inputPath: z.string().trim().min(1, 'Field "inputPath" is required.'),
  outputPath: z.string().trim().min(1, 'Field "outputPath" is required.'),
  suffix: optionalString,
  dryRun: optionalBoolean,
  skipExisting: optionalBoolean,
  overwrite: optionalBoolean,
});

const batchFolderBodySchema = z.object({
  inputDir: z.string().trim().min(1, 'Field "inputDir" is required.'),
  outputDir: z.string().trim().min(1, 'Field "outputDir" is required.'),
  recursive: optionalBoolean,
  concurrency: optionalConcurrency,
  suffix: optionalString,
  dryRun: optionalBoolean,
  skipExisting: optionalBoolean,
  overwrite: optionalBoolean,
});

const openFolderBodySchema = z.object({
  folderPath: z.string().trim().min(1, 'Field "folderPath" is required.'),
});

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

function isWindowsDriveRoot(dirPath: string): boolean {
  return /^[a-zA-Z]:[\\/]?$/.test(dirPath);
}

async function assertExistingDirectory(rawPath: string, label: string): Promise<string> {
  const resolved = path.resolve(rawPath);
  let stats;
  try {
    stats = await fsp.stat(resolved);
  } catch {
    throw new ValidationError(`${label} does not exist or cannot be accessed: "${rawPath}".`);
  }
  if (!stats.isDirectory()) {
    throw new ValidationError(`${label} is not a directory: "${rawPath}".`);
  }
  return resolved;
}

async function listWindowsDriveRoots(): Promise<DirectoryEntryInfo[]> {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const checks = await Promise.all(
    letters.map(async (letter): Promise<DirectoryEntryInfo | null> => {
      const rootPath = `${letter}:\\`;
      try {
        await fsp.access(rootPath);
        return { name: rootPath, path: rootPath };
      } catch {
        return null;
      }
    }),
  );
  return checks.filter((entry): entry is DirectoryEntryInfo => entry !== null);
}

async function safeFileSize(filePath: string): Promise<number | null> {
  try {
    const stats = await fsp.stat(filePath);
    return stats.isFile() ? stats.size : null;
  } catch {
    return null;
  }
}

function spawnFolderOpener(folderPath: string): void {
  const command =
    process.platform === 'win32'
      ? 'explorer'
      : process.platform === 'darwin'
        ? 'open'
        : 'xdg-open';

  const child = spawn(command, [folderPath], {
    detached: true,
    stdio: 'ignore',
  });
  child.on('error', () => {
    // Ignore asynchronous spawn errors for detached OS opener.
  });
  child.unref();
}

export const localBridgeRoutes: FastifyPluginAsync<LocalBridgeOptions> = async (app, opts) => {
  const { appConfig } = opts;
  const allowOpenFolder = opts.allowOpenFolder ?? true;

  app.get('/api/v1/local/info', async (_request, reply) => {
    return sendSuccess(reply, {
      cwd: process.cwd(),
      defaultOutputDir: path.resolve(appConfig.outputDir),
      defaultSourceDir: path.resolve(appConfig.sourceDir),
      platform: process.platform,
      maxConcurrency: appConfig.maxConcurrency,
    });
  });

  app.post('/api/v1/local/browse-dir', async (request, reply) => {
    const body = browseDirBodySchema.parse(request.body ?? {});
    const requestedPath =
      body.dirPath && body.dirPath.trim().length > 0 ? body.dirPath.trim() : process.cwd();

    if (process.platform === 'win32' && requestedPath === WINDOWS_ROOTS_TOKEN) {
      const directories = await listWindowsDriveRoots();
      return sendSuccess(reply, {
        currentDir: WINDOWS_ROOTS_TOKEN,
        parentDir: null,
        directories,
        imageCount: 0,
        sampleImages: [] as SampleImageInfo[],
      });
    }

    const currentDir = await assertExistingDirectory(requestedPath, 'Directory');

    let entries: Dirent[];
    try {
      entries = await fsp.readdir(currentDir, { withFileTypes: true });
    } catch {
      throw new ValidationError(`Directory cannot be read: "${currentDir}".`);
    }

    const directories: DirectoryEntryInfo[] = [];
    const imageNames: string[] = [];

    for (const entry of entries) {
      if (entry.isDirectory()) {
        directories.push({
          name: entry.name,
          path: path.join(currentDir, entry.name),
        });
      } else if (entry.isFile() && isSupportedImageExtension(entry.name)) {
        imageNames.push(entry.name);
      }
    }

    directories.sort((a, b) => a.name.localeCompare(b.name));
    imageNames.sort((a, b) => a.localeCompare(b));

    const sampleImages: SampleImageInfo[] = [];
    for (const imageName of imageNames) {
      if (sampleImages.length >= MAX_SAMPLE_IMAGES) {
        break;
      }
      const size = await safeFileSize(path.join(currentDir, imageName));
      if (size !== null) {
        sampleImages.push({ name: imageName, size });
      }
    }

    let parentDir: string | null;
    if (process.platform === 'win32' && isWindowsDriveRoot(currentDir)) {
      parentDir = WINDOWS_ROOTS_TOKEN;
    } else {
      const computedParent = path.dirname(currentDir);
      parentDir = computedParent === currentDir ? null : computedParent;
    }

    return sendSuccess(reply, {
      currentDir,
      parentDir,
      directories,
      imageCount: imageNames.length,
      sampleImages,
    });
  });

  app.post('/api/v1/local/scan-folder', async (request, reply) => {
    const body = scanFolderBodySchema.parse(request.body ?? {});
    const resolvedInput = await assertExistingDirectory(body.inputDir, 'Input directory');
    const recursive = body.recursive === true;
    const resolvedOutput = body.outputDir ? path.resolve(body.outputDir) : null;
    const outputNestedInsideInput =
      resolvedOutput !== null &&
      normalizeForCompare(resolvedOutput) !== normalizeForCompare(resolvedInput) &&
      isSameOrInside(resolvedInput, resolvedOutput);

    const collected: ScannedImagePreview[] = [];
    let imageCount = 0;
    let totalBytes = 0;

    const walk = async (currentDir: string): Promise<void> => {
      let entries: Dirent[];
      try {
        entries = await fsp.readdir(currentDir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
          if (!recursive) {
            continue;
          }
          if (outputNestedInsideInput && resolvedOutput && isSameOrInside(resolvedOutput, fullPath)) {
            continue;
          }
          await walk(fullPath);
          continue;
        }

        if (!entry.isFile() || !isSupportedImageExtension(entry.name)) {
          continue;
        }

        const size = (await safeFileSize(fullPath)) ?? 0;
        imageCount += 1;
        totalBytes += size;
        collected.push({
          relativePath: path.relative(resolvedInput, fullPath),
          size,
        });
      }
    };

    await walk(resolvedInput);
    collected.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

    return sendSuccess(reply, {
      inputDir: resolvedInput,
      recursive,
      imageCount,
      totalBytes,
      files: collected.slice(0, MAX_SCAN_PREVIEW_FILES),
    });
  });

  app.post('/api/v1/local/single-file', async (request, reply) => {
    const rawBody = request.body ?? {};
    const meta = singleFileBodySchema.parse(rawBody);
    const parsedProcess = processFieldsSchema.parse(rawBody);
    const processOptions = toProcessImageOptions(parsedProcess);

    const startTime = Date.now();
    const previousExitCode = process.exitCode;
    let counts: { succeeded: number; skipped: number; failed: number };
    try {
      counts = await executeSingleFile(meta.inputPath, meta.outputPath, processOptions, {
        suffix: meta.suffix ?? parsedProcess.suffix,
        dryRun: meta.dryRun,
        skipExisting: meta.skipExisting,
        overwrite: meta.overwrite,
      });
    } finally {
      process.exitCode = previousExitCode;
    }

    return sendSuccess(reply, {
      ...counts,
      inputPath: path.resolve(meta.inputPath),
      outputPath: path.resolve(meta.outputPath),
      dryRun: Boolean(meta.dryRun),
      durationMs: Date.now() - startTime,
    });
  });

  app.post('/api/v1/local/batch-folder', async (request, reply) => {
    const rawBody = request.body ?? {};
    const meta = batchFolderBodySchema.parse(rawBody);
    const parsedProcess = processFieldsSchema.parse(rawBody);
    const processOptions = toProcessImageOptions(parsedProcess);

    const startTime = Date.now();
    const previousExitCode = process.exitCode;
    let counts: { succeeded: number; skipped: number; failed: number };
    try {
      counts = await executeBatchDirectory(meta.inputDir, meta.outputDir, processOptions, {
        recursive: meta.recursive,
        concurrency: meta.concurrency,
        suffix: meta.suffix ?? parsedProcess.suffix,
        dryRun: meta.dryRun,
        skipExisting: meta.skipExisting,
        overwrite: meta.overwrite,
      });
    } finally {
      process.exitCode = previousExitCode;
    }

    return sendSuccess(reply, {
      ...counts,
      inputDir: path.resolve(meta.inputDir),
      outputDir: path.resolve(meta.outputDir),
      dryRun: Boolean(meta.dryRun),
      recursive: Boolean(meta.recursive),
      durationMs: Date.now() - startTime,
    });
  });

  app.post('/api/v1/local/open-folder', async (request, reply) => {
    if (!allowOpenFolder) {
      throw new SecurityError('Opening local folders is disabled on this server instance.');
    }

    const body = openFolderBodySchema.parse(request.body ?? {});
    const resolvedFolder = await assertExistingDirectory(body.folderPath, 'Folder');

    spawnFolderOpener(resolvedFolder);

    return sendSuccess(reply, {
      opened: true,
      folderPath: resolvedFolder,
    });
  });
};
