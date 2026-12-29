import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import type {
  EngineLimits,
  ProcessImageOptions,
  ProcessImageResult,
} from '../core/types.js';
import { runWithConcurrency } from '../utils/concurrency.js';
import { DriveReadOnlyError, ValidationError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import {
  EXT_TO_FORMAT,
  FORMAT_TO_EXT,
  buildOutputFilename,
  isSupportedImageExtension,
  isSupportedImageMime,
  sanitizeFilename,
  type SupportedFormat,
} from '../utils/mime.js';
import { resolveSafePath } from '../utils/security.js';
import { parseDriveLink } from './parser.js';
import type {
  DriveClientInterface,
  DriveFileItem,
  DriveFileResult,
  DriveInspectResult,
  DriveItemMetadata,
  DriveOutputTarget,
  DriveProcessOptions,
  DriveProcessSummary,
  DriveProgressEvent,
} from './types.js';

export type ImageProcessorFn = (
  input: Buffer,
  options: ProcessImageOptions,
  limits?: Partial<EngineLimits>,
) => Promise<ProcessImageResult>;

export interface DriveInspectOptions {
  recursive?: boolean;
  outputFolderName?: string;
  excludeFolderId?: string;
}

const DEFAULT_OUTPUT_FOLDER_NAME = 'output';
const DEFAULT_CONCURRENCY = 4;

const MIME_TO_FORMAT: Readonly<Record<string, SupportedFormat>> = Object.freeze({
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/tiff': 'tiff',
  'image/gif': 'gif',
});

function isImageItem(item: DriveItemMetadata): boolean {
  if (item.isFolder) {
    return false;
  }
  if (item.mimeType.startsWith('application/vnd.google-apps.')) {
    return false;
  }
  return isSupportedImageMime(item.mimeType) || isSupportedImageExtension(item.name);
}

function toDriveFileItem(item: DriveItemMetadata, relativePath: string): DriveFileItem {
  return {
    id: item.id,
    name: item.name,
    mimeType: item.mimeType,
    size: item.size,
    parentId: item.parentId,
    relativePath,
    webViewLink: item.webViewLink,
  };
}

function sanitizeRelativeSubdirs(relativePath: string): string[] {
  const dirPart = path.posix.dirname(relativePath.replace(/\\/g, '/'));
  if (dirPart === '.' || dirPart === '/' || dirPart.trim().length === 0) {
    return [];
  }
  return dirPart
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    .map((segment) => sanitizeFilename(segment));
}

function inferPlannedFormat(
  file: DriveFileItem,
  processOptions: ProcessImageOptions,
): SupportedFormat {
  if (processOptions.format && processOptions.format !== 'original') {
    return processOptions.format;
  }

  const normalizedMime = file.mimeType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  const fromMime = MIME_TO_FORMAT[normalizedMime];
  if (fromMime) {
    return fromMime;
  }

  const ext = path.posix.extname(file.name.toLowerCase()).slice(1);
  const fromExt = EXT_TO_FORMAT[ext];
  if (fromExt) {
    return fromExt;
  }

  return 'png';
}

function resolveEffectiveSuffix(options: DriveProcessOptions): string | undefined {
  if (options.suffix && options.suffix.trim().length > 0) {
    return options.suffix.trim();
  }
  if (!options.inPlace) {
    return undefined;
  }

  const { mode, format } = options.processOptions;
  if ((mode === 'convert-only' || mode === 'resize-convert') && format && format !== 'original') {
    return `_${FORMAT_TO_EXT[format]}`;
  }
  if (mode === 'optimize-only') {
    return '_optimized';
  }
  if (mode === 'resize-only' || mode === 'resize-convert') {
    return '_resized';
  }
  return '_processed';
}

function resolveOutputTarget(options: DriveProcessOptions): DriveOutputTarget {
  if (options.outputTarget) {
    return options.outputTarget;
  }
  if (options.zipOutputPath && options.zipOutputPath.trim().length > 0) {
    return 'zip';
  }
  if (options.localOutputDir && options.localOutputDir.trim().length > 0) {
    return 'local';
  }
  return 'drive';
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

interface ZipBufferEntry {
  archivePath: string;
  buffer: Buffer;
}

async function writeZipBundle(
  zipPath: string,
  entries: ZipBufferEntry[],
  manifest: Record<string, unknown>,
): Promise<void> {
  await fsp.mkdir(path.dirname(zipPath), { recursive: true });

  await new Promise<void>((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = new ZipArchive({ zlib: { level: 6 } });

    let settled = false;
    const fail = (err: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      archive.abort();
      output.destroy();
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    output.on('close', () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    });
    output.on('error', fail);
    archive.on('error', fail);
    archive.on('warning', (warning) => {
      if (warning.code === 'ENOENT') {
        logger.warn({ warning: warning.message }, 'Archiver warning during Drive ZIP creation');
      } else {
        fail(warning);
      }
    });

    archive.pipe(output);

    const usedNames = new Set<string>();
    for (const entry of entries) {
      let archiveName = entry.archivePath;
      if (usedNames.has(archiveName)) {
        const parsed = path.posix.parse(archiveName);
        let counter = 1;
        while (usedNames.has(archiveName)) {
          const candidateName = `${parsed.name}_${counter}${parsed.ext}`;
          archiveName = parsed.dir ? `${parsed.dir}/${candidateName}` : candidateName;
          counter += 1;
        }
      }
      usedNames.add(archiveName);
      archive.append(entry.buffer, { name: archiveName });
    }

    archive.append(Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), {
      name: 'manifest.json',
    });

    archive.finalize().catch(fail);
  });
}

export class DriveImageService {
  private readonly client: DriveClientInterface;
  private processor: ImageProcessorFn | null;
  private readonly defaultLimits?: Partial<EngineLimits>;

  constructor(
    client: DriveClientInterface,
    processor?: ImageProcessorFn,
    defaultLimits?: Partial<EngineLimits>,
  ) {
    this.client = client;
    this.processor = processor ?? null;
    this.defaultLimits = defaultLimits;
  }

  private async getProcessor(): Promise<ImageProcessorFn> {
    if (!this.processor) {
      const coreModule = await import('../core/index.js');
      this.processor = coreModule.processImage;
    }
    return this.processor;
  }

  private async collectFolderFiles(
    rootFolderId: string,
    opts?: DriveInspectOptions,
  ): Promise<DriveFileItem[]> {
    const recursive = opts?.recursive === true;
    const excludeFolderId = opts?.excludeFolderId;
    const excludeNameLower = opts?.outputFolderName?.trim().toLowerCase();

    const visited = new Set<string>([rootFolderId]);
    const collected: DriveFileItem[] = [];

    const walk = async (folderId: string, prefix: string): Promise<void> => {
      const children = await this.client.listFolderChildren(folderId);
      for (const child of children) {
        if (child.isFolder) {
          if (!recursive) {
            continue;
          }
          if (excludeFolderId && child.id === excludeFolderId) {
            continue;
          }
          if (excludeNameLower && child.name.trim().toLowerCase() === excludeNameLower) {
            continue;
          }
          if (visited.has(child.id)) {
            continue;
          }
          visited.add(child.id);
          const nextPrefix = prefix ? `${prefix}/${child.name}` : child.name;
          await walk(child.id, nextPrefix);
          continue;
        }

        if (excludeFolderId && child.parentId === excludeFolderId) {
          continue;
        }

        if (isImageItem(child)) {
          const relativePath = prefix ? `${prefix}/${child.name}` : child.name;
          collected.push(toDriveFileItem(child, relativePath));
        }
      }
    };

    await walk(rootFolderId, '');
    return collected;
  }

  public async inspectDriveLink(
    driveUrl: string,
    opts?: DriveInspectOptions,
  ): Promise<DriveInspectResult> {
    const parsed = parseDriveLink(driveUrl);
    const metadata = await this.client.getItemMetadata(parsed.id);
    const authStatus = this.client.getAuthStatus();

    if (!metadata.isFolder) {
      const files = isImageItem(metadata)
        ? [toDriveFileItem(metadata, metadata.name)]
        : [];
      const totalBytes = files.reduce((sum, item) => sum + item.size, 0);
      return {
        id: metadata.id,
        type: 'file',
        name: metadata.name,
        webViewLink: metadata.webViewLink,
        imageCount: files.length,
        totalBytes,
        authMode: authStatus.mode,
        canWrite: authStatus.canWrite,
        files,
      };
    }

    const files = await this.collectFolderFiles(metadata.id, opts);
    const totalBytes = files.reduce((sum, item) => sum + item.size, 0);

    return {
      id: metadata.id,
      type: 'folder',
      name: metadata.name,
      webViewLink: metadata.webViewLink,
      imageCount: files.length,
      totalBytes,
      authMode: authStatus.mode,
      canWrite: authStatus.canWrite,
      files,
    };
  }

  public async processDriveLink(
    options: DriveProcessOptions,
    onProgress?: (event: DriveProgressEvent) => void,
  ): Promise<DriveProcessSummary> {
    const startTime = Date.now();
    const outputTarget = resolveOutputTarget(options);
    const authStatus = this.client.getAuthStatus();
    const dryRun = options.dryRun === true;
    const overwrite = options.overwrite === true;
    const skipExisting = !overwrite && options.skipExisting !== false;
    const concurrency = Math.max(1, Math.floor(options.concurrency ?? DEFAULT_CONCURRENCY));
    const outputFolderName = options.outputFolderName?.trim() || DEFAULT_OUTPUT_FOLDER_NAME;
    const effectiveSuffix = resolveEffectiveSuffix(options);

    // Fail fast on read-only Drive credentials before downloading anything
    if (outputTarget === 'drive' && !authStatus.canWrite) {
      throw new DriveReadOnlyError(
        `Google Drive authentication mode "${authStatus.mode}" is read-only and cannot upload processed images back to Google Drive. Choose outputTarget "zip" or "local", or configure Service Account / OAuth2 credentials for Drive write access.`,
        { authMode: authStatus.mode },
      );
    }

    if (outputTarget === 'local' && (!options.localOutputDir || !options.localOutputDir.trim())) {
      throw new ValidationError('localOutputDir is required when outputTarget is "local".');
    }
    if (outputTarget === 'zip' && (!options.zipOutputPath || !options.zipOutputPath.trim())) {
      throw new ValidationError('zipOutputPath is required when outputTarget is "zip".');
    }

    const sourceParsed = parseDriveLink(options.driveUrl);
    const sourceMeta = await this.client.getItemMetadata(sourceParsed.id);

    let rootOutputFolder: DriveItemMetadata | null = null;
    let excludeFolderId: string | undefined;
    let excludeFolderName: string | undefined;
    let outputLocation = '';

    if (outputTarget === 'drive') {
      if (options.inPlace) {
        outputLocation = sourceMeta.isFolder
          ? `${sourceMeta.name} (in-place, suffix "${effectiveSuffix ?? ''}")`
          : `parent folder (in-place, suffix "${effectiveSuffix ?? ''}")`;
      } else if (options.outputDriveUrl && options.outputDriveUrl.trim().length > 0) {
        const outParsed = parseDriveLink(options.outputDriveUrl);
        const outMeta = await this.client.getItemMetadata(outParsed.id);
        if (!outMeta.isFolder) {
          throw new ValidationError('outputDriveUrl must point to a Google Drive folder.');
        }
        rootOutputFolder = outMeta;
        excludeFolderId = outMeta.id;
        outputLocation = outMeta.webViewLink ?? outMeta.name;
      } else {
        excludeFolderName = outputFolderName;
        outputLocation = `${sourceMeta.name}/${outputFolderName}`;
        if (!sourceMeta.isFolder && !sourceMeta.parentId) {
          throw new ValidationError(
            'Single Drive file has no accessible parent folder. Provide outputDriveUrl, enable inPlace, or use outputTarget "local" or "zip".',
          );
        }
      }
    } else if (outputTarget === 'local') {
      outputLocation = path.resolve(options.localOutputDir!);
      if (!dryRun) {
        await fsp.mkdir(outputLocation, { recursive: true });
      }
    } else {
      outputLocation = path.resolve(options.zipOutputPath!);
    }

    const files = sourceMeta.isFolder
      ? await this.collectFolderFiles(sourceMeta.id, {
          recursive: options.recursive,
          outputFolderName: excludeFolderName,
          excludeFolderId,
        })
      : isImageItem(sourceMeta)
        ? [toDriveFileItem(sourceMeta, sourceMeta.name)]
        : [];

    // Create default output subfolder in Drive once we know we have files to process
    if (
      outputTarget === 'drive' &&
      !options.inPlace &&
      !rootOutputFolder &&
      !dryRun &&
      files.length > 0
    ) {
      const parentForOutput = sourceMeta.isFolder ? sourceMeta.id : sourceMeta.parentId!;
      rootOutputFolder = await this.client.findOrCreateSubfolder(
        parentForOutput,
        outputFolderName,
      );
      excludeFolderId = rootOutputFolder.id;
      outputLocation = rootOutputFolder.webViewLink ?? `${sourceMeta.name}/${outputFolderName}`;
    }

    // Double-guard against ever processing files inside the resolved output folder
    const inputFiles = excludeFolderId
      ? files.filter((file) => file.parentId !== excludeFolderId)
      : files;

    const subfolderPromiseCache = new Map<string, Promise<DriveItemMetadata>>();
    const getOrCreateSubfolderCached = (
      parentId: string,
      folderName: string,
    ): Promise<DriveItemMetadata> => {
      const key = `${parentId}::${folderName}`;
      let pending = subfolderPromiseCache.get(key);
      if (!pending) {
        pending = this.client.findOrCreateSubfolder(parentId, folderName);
        subfolderPromiseCache.set(key, pending);
      }
      return pending;
    };

    const resolveTargetDriveFolderId = async (file: DriveFileItem): Promise<string> => {
      if (options.inPlace) {
        const parentId = file.parentId ?? (sourceMeta.isFolder ? sourceMeta.id : sourceMeta.parentId);
        if (!parentId) {
          throw new ValidationError(`Cannot determine parent folder for file "${file.name}".`);
        }
        return parentId;
      }

      if (!rootOutputFolder) {
        throw new Error('Output Google Drive folder was not initialized.');
      }

      let currentFolderId = rootOutputFolder.id;
      const subdirs = sanitizeRelativeSubdirs(file.relativePath);
      for (const segment of subdirs) {
        const subMeta = await getOrCreateSubfolderCached(currentFolderId, segment);
        currentFolderId = subMeta.id;
      }
      return currentFolderId;
    };

    const processor = dryRun || inputFiles.length === 0 ? null : await this.getProcessor();
    const zipEntries: ZipBufferEntry[] = [];
    const total = inputFiles.length;

    let processedCount = 0;
    let succeededCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    const emitProgress = (currentFile: string): void => {
      if (!onProgress) {
        return;
      }
      const percent = total > 0 ? Math.round((processedCount / total) * 100) : 100;
      onProgress({
        processed: processedCount,
        total,
        succeeded: succeededCount,
        failed: failedCount,
        skipped: skippedCount,
        percent,
        currentFile,
      });
    };

    const runResult = await runWithConcurrency<DriveFileItem, DriveFileResult>(
      inputFiles,
      concurrency,
      async (file) => {
        try {
          const subdirs = sanitizeRelativeSubdirs(file.relativePath);

          if (dryRun) {
            const plannedFormat = inferPlannedFormat(file, options.processOptions);
            const plannedOutputName = buildOutputFilename(
              file.name,
              plannedFormat,
              effectiveSuffix,
            );
            const plannedRelPath =
              subdirs.length > 0
                ? `${subdirs.join('/')}/${plannedOutputName}`
                : plannedOutputName;

            if (outputTarget === 'local') {
              const targetLocalPath = resolveSafePath(outputLocation, plannedRelPath);
              if (skipExisting && (await fileExists(targetLocalPath))) {
                skippedCount += 1;
                return {
                  fileId: file.id,
                  name: file.name,
                  relativePath: file.relativePath,
                  outputName: plannedOutputName,
                  status: 'skipped',
                  inputBytes: file.size,
                  outputBytes: 0,
                  localPath: targetLocalPath,
                  reason: 'Already exists',
                };
              }
              succeededCount += 1;
              return {
                fileId: file.id,
                name: file.name,
                relativePath: file.relativePath,
                outputName: plannedOutputName,
                status: 'succeeded',
                inputBytes: file.size,
                outputBytes: 0,
                localPath: targetLocalPath,
                reason: 'Dry run',
              };
            }

            succeededCount += 1;
            return {
              fileId: file.id,
              name: file.name,
              relativePath: file.relativePath,
              outputName: plannedOutputName,
              status: 'succeeded',
              inputBytes: file.size,
              outputBytes: 0,
              reason: 'Dry run',
            };
          }

          // Check skipExisting early when output format is statically known (avoids downloading/processing)
          const staticTargetFormat =
            options.processOptions.format && options.processOptions.format !== 'original'
              ? options.processOptions.format
              : undefined;

          if (skipExisting && staticTargetFormat) {
            const candidateOutputName = buildOutputFilename(
              file.name,
              staticTargetFormat,
              effectiveSuffix,
            );
            if (outputTarget === 'local') {
              const relOut =
                subdirs.length > 0
                  ? `${subdirs.join('/')}/${candidateOutputName}`
                  : candidateOutputName;
              const safePath = resolveSafePath(outputLocation, relOut);
              if (await fileExists(safePath)) {
                skippedCount += 1;
                return {
                  fileId: file.id,
                  name: file.name,
                  relativePath: file.relativePath,
                  outputName: candidateOutputName,
                  status: 'skipped',
                  inputBytes: file.size,
                  outputBytes: 0,
                  localPath: safePath,
                  reason: 'Already exists',
                };
              }
            } else if (outputTarget === 'drive' && (options.inPlace || rootOutputFolder)) {
              const targetFolderId = await resolveTargetDriveFolderId(file);
              const existing = await this.client.findFileInFolder(
                targetFolderId,
                candidateOutputName,
              );
              if (existing) {
                skippedCount += 1;
                return {
                  fileId: file.id,
                  name: file.name,
                  relativePath: file.relativePath,
                  outputName: candidateOutputName,
                  status: 'skipped',
                  inputBytes: file.size,
                  outputBytes: 0,
                  outputFileId: existing.id,
                  outputWebViewLink: existing.webViewLink,
                  reason: 'Already exists',
                };
              }
            }
          }

          const inputBuffer = await this.client.downloadFile(file.id);
          const processed = await processor!(inputBuffer, options.processOptions, this.defaultLimits);
          const outputName = buildOutputFilename(
            file.name,
            processed.metadata.outputFormat,
            effectiveSuffix,
          );
          const outputRelPath =
            subdirs.length > 0 ? `${subdirs.join('/')}/${outputName}` : outputName;

          if (outputTarget === 'drive') {
            const targetFolderId = await resolveTargetDriveFolderId(file);
            const existing =
              skipExisting || overwrite
                ? await this.client.findFileInFolder(targetFolderId, outputName)
                : null;

            if (existing && skipExisting) {
              skippedCount += 1;
              return {
                fileId: file.id,
                name: file.name,
                relativePath: file.relativePath,
                outputName,
                status: 'skipped',
                inputBytes: processed.metadata.inputBytes,
                outputBytes: 0,
                outputFileId: existing.id,
                outputWebViewLink: existing.webViewLink,
                reason: 'Already exists',
              };
            }

            const uploaded = await this.client.uploadFile({
              parentId: targetFolderId,
              name: outputName,
              mimeType: processed.metadata.mimeType,
              buffer: processed.buffer,
              existingFileId: existing && overwrite ? existing.id : undefined,
            });

            succeededCount += 1;
            return {
              fileId: file.id,
              name: file.name,
              relativePath: file.relativePath,
              outputName,
              status: 'succeeded',
              inputBytes: processed.metadata.inputBytes,
              outputBytes: processed.metadata.outputBytes,
              savedPercent: processed.metadata.savedPercent,
              outputFileId: uploaded.id,
              outputWebViewLink: uploaded.webViewLink,
            };
          }

          if (outputTarget === 'local') {
            const safeLocalPath = resolveSafePath(outputLocation, outputRelPath);
            if (skipExisting && (await fileExists(safeLocalPath))) {
              skippedCount += 1;
              return {
                fileId: file.id,
                name: file.name,
                relativePath: file.relativePath,
                outputName,
                status: 'skipped',
                inputBytes: processed.metadata.inputBytes,
                outputBytes: 0,
                localPath: safeLocalPath,
                reason: 'Already exists',
              };
            }

            await fsp.mkdir(path.dirname(safeLocalPath), { recursive: true });
            await fsp.writeFile(safeLocalPath, processed.buffer);

            succeededCount += 1;
            return {
              fileId: file.id,
              name: file.name,
              relativePath: file.relativePath,
              outputName,
              status: 'succeeded',
              inputBytes: processed.metadata.inputBytes,
              outputBytes: processed.metadata.outputBytes,
              savedPercent: processed.metadata.savedPercent,
              localPath: safeLocalPath,
            };
          }

          // outputTarget === 'zip'
          zipEntries.push({ archivePath: outputRelPath, buffer: processed.buffer });
          succeededCount += 1;
          return {
            fileId: file.id,
            name: file.name,
            relativePath: file.relativePath,
            outputName,
            status: 'succeeded',
            inputBytes: processed.metadata.inputBytes,
            outputBytes: processed.metadata.outputBytes,
            savedPercent: processed.metadata.savedPercent,
          };
        } catch (err) {
          failedCount += 1;
          const message = err instanceof Error ? err.message : String(err);
          logger.warn({ fileId: file.id, fileName: file.name, err: message }, 'Drive file processing failed');
          return {
            fileId: file.id,
            name: file.name,
            relativePath: file.relativePath,
            status: 'failed',
            inputBytes: file.size,
            outputBytes: 0,
            error: message,
          };
        } finally {
          processedCount += 1;
          emitProgress(file.relativePath);
        }
      },
    );

    const fileResults = runResult.results.map((entry) => entry.value);

    const totalInputBytes = fileResults
      .filter((r) => r.status === 'succeeded')
      .reduce((sum, r) => sum + r.inputBytes, 0);
    const totalOutputBytes = fileResults
      .filter((r) => r.status === 'succeeded')
      .reduce((sum, r) => sum + r.outputBytes, 0);
    const savedBytes = dryRun ? 0 : totalInputBytes - totalOutputBytes;
    const savedPercent =
      !dryRun && totalInputBytes > 0
        ? Number((((totalInputBytes - totalOutputBytes) / totalInputBytes) * 100).toFixed(2))
        : 0;

    const summary: DriveProcessSummary = {
      sourceId: sourceMeta.id,
      sourceName: sourceMeta.name,
      sourceType: sourceMeta.isFolder ? 'folder' : 'file',
      outputTarget,
      outputFolderId: rootOutputFolder?.id,
      outputFolderName:
        outputTarget === 'drive' && !options.inPlace
          ? (rootOutputFolder?.name ?? outputFolderName)
          : undefined,
      outputLocation,
      outputWebViewLink: rootOutputFolder?.webViewLink,
      dryRun,
      authMode: authStatus.mode,
      canWrite: authStatus.canWrite,
      total,
      succeeded: succeededCount,
      skipped: skippedCount,
      failed: failedCount,
      totalInputBytes,
      totalOutputBytes,
      savedBytes,
      savedPercent,
      durationMs: Date.now() - startTime,
      files: fileResults,
    };

    if (outputTarget === 'zip' && !dryRun) {
      await writeZipBundle(outputLocation, zipEntries, {
        generatedAt: new Date().toISOString(),
        sourceId: summary.sourceId,
        sourceName: summary.sourceName,
        sourceType: summary.sourceType,
        total: summary.total,
        succeeded: summary.succeeded,
        skipped: summary.skipped,
        failed: summary.failed,
        totalInputBytes: summary.totalInputBytes,
        totalOutputBytes: summary.totalOutputBytes,
        savedBytes: summary.savedBytes,
        savedPercent: summary.savedPercent,
        processOptions: options.processOptions,
        files: summary.files,
      });
    }

    return summary;
  }
}
