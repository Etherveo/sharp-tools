import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { MultipartFile } from '@fastify/multipart';
import { ZipArchive } from 'archiver';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../../config/index.js';
import { processBatch, processImage } from '../../core/engine.js';
import { listPresetsSummary } from '../../core/presets.js';
import type { BatchInputItem, EngineLimits, ProcessImageMetadata } from '../../core/types.js';
import { AppError, NotFoundError, SecurityError, ValidationError } from '../../utils/errors.js';
import { createCanonicalHash, createETag } from '../../utils/hash.js';
import { logger } from '../../utils/logger.js';
import {
  buildOutputFilename,
  EXT_TO_FORMAT,
  FORMAT_TO_MIME,
  sanitizeFilename,
} from '../../utils/mime.js';
import { resolveSafePath, validateRemoteUrl } from '../../utils/security.js';
import type { CacheEntry, TransformCache } from '../cache.js';
import { sendSuccess } from '../middleware.js';
import {
  batchFieldsSchema,
  processFieldsSchema,
  toProcessImageOptions,
  transformQuerySchema,
} from '../schemas.js';

export interface ImagesRouteOptions {
  appConfig: AppConfig;
  cache: TransformCache;
}

interface UploadedFileData {
  filename: string;
  mimetype: string;
  buffer: Buffer;
}

const MAX_REMOTE_REDIRECTS = 3;
const REMOTE_FETCH_TIMEOUT_MS = 10_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function sanitizeHeaderFilename(filename: string): string {
  const safe = sanitizeFilename(filename).replace(/["\r\n]/g, '_');
  return safe.length > 0 ? safe : 'image';
}

function setImageMetadataHeaders(
  reply: FastifyReply,
  info: {
    outputWidth: number;
    outputHeight: number;
    inputWidth?: number;
    inputHeight?: number;
    outputFormat: string;
    inputFormat?: string;
    inputBytes?: number;
    outputBytes?: number;
    savedPercent?: number;
    filename?: string;
  },
): void {
  reply.header('X-Image-Width', String(info.outputWidth));
  reply.header('X-Image-Height', String(info.outputHeight));
  if (info.inputWidth !== undefined) {
    reply.header('X-Image-Input-Width', String(info.inputWidth));
  }
  if (info.inputHeight !== undefined) {
    reply.header('X-Image-Input-Height', String(info.inputHeight));
  }
  reply.header('X-Image-Format', info.outputFormat);
  if (info.inputFormat !== undefined) {
    reply.header('X-Image-Input-Format', info.inputFormat);
  }
  if (info.inputBytes !== undefined) {
    reply.header('X-Image-Original-Size', String(info.inputBytes));
  }
  if (info.outputBytes !== undefined) {
    reply.header('X-Image-Output-Size', String(info.outputBytes));
  }
  if (info.savedPercent !== undefined) {
    reply.header('X-Image-Saved-Percent', String(info.savedPercent));
  }
  if (info.filename !== undefined) {
    reply.header('X-Image-Filename', sanitizeHeaderFilename(info.filename));
  }
}

function setHeadersFromMetadata(
  reply: FastifyReply,
  metadata: ProcessImageMetadata,
  filename: string,
): void {
  setImageMetadataHeaders(reply, {
    outputWidth: metadata.outputWidth,
    outputHeight: metadata.outputHeight,
    inputWidth: metadata.inputWidth,
    inputHeight: metadata.inputHeight,
    outputFormat: metadata.outputFormat,
    inputFormat: metadata.inputFormat,
    inputBytes: metadata.inputBytes,
    outputBytes: metadata.outputBytes,
    savedPercent: metadata.savedPercent,
    filename,
  });
}

function setHeadersFromCacheEntry(reply: FastifyReply, entry: CacheEntry): void {
  setImageMetadataHeaders(reply, {
    outputWidth: entry.width,
    outputHeight: entry.height,
    inputWidth: entry.inputWidth,
    inputHeight: entry.inputHeight,
    outputFormat: entry.format,
    inputFormat: entry.inputFormat,
    inputBytes: entry.originalSize,
    outputBytes: entry.outputSize ?? entry.buffer.length,
    savedPercent: entry.savedPercent,
    filename: entry.filename,
  });
}

function normalizeEtagValue(tag: string): string {
  return tag.trim().replace(/^W\//i, '');
}

function matchesIfNoneMatch(headerValue: string | string[] | undefined, etag: string): boolean {
  if (!headerValue) {
    return false;
  }
  const combined = Array.isArray(headerValue) ? headerValue.join(',') : headerValue;
  const target = normalizeEtagValue(etag);
  return combined.split(',').some((candidate) => {
    const trimmed = candidate.trim();
    return trimmed === '*' || normalizeEtagValue(trimmed) === target;
  });
}

async function readMultipartFileBuffer(part: MultipartFile, maxBytes: number): Promise<Buffer> {
  const buffer = await part.toBuffer();
  if (part.file.truncated || buffer.length > maxBytes) {
    throw new AppError(
      `Uploaded file exceeds the maximum allowed size (${maxBytes} bytes).`,
      'PAYLOAD_TOO_LARGE',
      413,
    );
  }
  return buffer;
}

async function parseMultipartUpload(
  request: FastifyRequest,
  options: { maxFileSizeBytes: number; maxFiles: number; allowMultiple: boolean },
): Promise<{ fields: Record<string, string>; files: UploadedFileData[] }> {
  if (!request.isMultipart()) {
    throw new ValidationError('Request must be multipart/form-data.');
  }

  const fields: Record<string, string> = {};
  const files: UploadedFileData[] = [];
  const maxFiles = options.allowMultiple ? options.maxFiles : 1;

  for await (const part of request.parts()) {
    if (part.type === 'file') {
      if (files.length >= maxFiles) {
        // Consume stream before throwing so Fastify cleans up properly
        await part.toBuffer().catch(() => undefined);
        throw new ValidationError(
          options.allowMultiple
            ? `Maximum of ${maxFiles} files allowed per batch.`
            : 'Only one file is allowed on this endpoint.',
        );
      }

      const buffer = await readMultipartFileBuffer(part, options.maxFileSizeBytes);
      files.push({
        filename: part.filename || 'image',
        mimetype: part.mimetype || 'application/octet-stream',
        buffer,
      });
    } else {
      fields[part.fieldname] =
        typeof part.value === 'string' ? part.value : String(part.value ?? '');
    }
  }

  return { fields, files };
}

async function saveOutputFile(
  outputDir: string,
  filename: string,
  buffer: Buffer,
): Promise<string> {
  await fsp.mkdir(outputDir, { recursive: true });
  const prefix = crypto.randomBytes(6).toString('hex');
  const safeBase = sanitizeFilename(filename);
  const savedName = `${prefix}-${safeBase}`;
  const targetPath = resolveSafePath(outputDir, savedName);
  await fsp.writeFile(targetPath, buffer);
  return savedName;
}

async function buildBatchZipBuffer(
  entries: Array<{ name: string; buffer: Buffer }>,
  manifest: Record<string, unknown>,
): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const archive = new ZipArchive({ zlib: { level: 6 } });
    let settled = false;

    const fail = (err: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      archive.abort();
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    archive.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    archive.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });
    archive.on('error', fail);
    archive.on('warning', (warning) => {
      if (warning.code === 'ENOENT') {
        logger.warn({ warning: warning.message }, 'Archiver warning during batch ZIP creation');
      } else {
        fail(warning);
      }
    });

    const usedNames = new Set<string>();
    for (const entry of entries) {
      let archiveName = sanitizeFilename(entry.name);
      if (usedNames.has(archiveName)) {
        const parsed = path.posix.parse(archiveName);
        let counter = 1;
        while (usedNames.has(archiveName)) {
          archiveName = `${parsed.name}_${counter}${parsed.ext}`;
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

async function fetchRemoteImageBuffer(
  rawUrl: string,
  appConfig: AppConfig,
): Promise<Buffer> {
  let currentUrl = await validateRemoteUrl(rawUrl, appConfig.transformUrlAllowlist);

  for (let hop = 0; hop <= MAX_REMOTE_REDIRECTS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REMOTE_FETCH_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'image/*,*/*;q=0.8',
        },
      });
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AppError('Remote image fetch timed out.', 'REMOTE_TIMEOUT', 504);
      }
      throw new AppError(
        `Failed to fetch remote image: ${err instanceof Error ? err.message : String(err)}`,
        'REMOTE_FETCH_ERROR',
        502,
      );
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      clearTimeout(timer);
      const location = response.headers.get('location');
      if (!location) {
        throw new SecurityError('Remote redirect response is missing Location header.');
      }
      if (hop === MAX_REMOTE_REDIRECTS) {
        throw new SecurityError('Too many redirects while fetching remote image.');
      }
      const nextRawUrl = new URL(location, currentUrl).toString();
      currentUrl = await validateRemoteUrl(nextRawUrl, appConfig.transformUrlAllowlist);
      continue;
    }

    try {
      if (!response.ok) {
        throw new AppError(
          `Remote server returned HTTP ${response.status}.`,
          'REMOTE_FETCH_ERROR',
          response.status === 404 ? 404 : 502,
        );
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader) {
        const declaredLength = Number(contentLengthHeader);
        if (Number.isFinite(declaredLength) && declaredLength > appConfig.maxFileSizeBytes) {
          throw new AppError(
            `Remote image exceeds maximum allowed size (${appConfig.maxFileSizeBytes} bytes).`,
            'PAYLOAD_TOO_LARGE',
            413,
          );
        }
      }

      if (!response.body) {
        const arrayBuffer = await response.arrayBuffer();
        const buf = Buffer.from(arrayBuffer);
        if (buf.length > appConfig.maxFileSizeBytes) {
          throw new AppError(
            `Remote image exceeds maximum allowed size (${appConfig.maxFileSizeBytes} bytes).`,
            'PAYLOAD_TOO_LARGE',
            413,
          );
        }
        return buf;
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > appConfig.maxFileSizeBytes) {
            await reader.cancel().catch(() => undefined);
            throw new AppError(
              `Remote image exceeds maximum allowed size (${appConfig.maxFileSizeBytes} bytes).`,
              'PAYLOAD_TOO_LARGE',
              413,
            );
          }
          chunks.push(value);
        }
      }

      return Buffer.concat(chunks);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new SecurityError('Exceeded maximum redirect limit while fetching remote image.');
}

function deriveTransformSourceName(
  sourceType: 'local' | 'remote',
  sourceRef: string,
): string {
  if (sourceType === 'local') {
    return path.basename(sourceRef);
  }
  try {
    const parsed = new URL(sourceRef);
    const base = path.posix.basename(parsed.pathname);
    return base && base !== '/' ? base : 'image';
  } catch {
    return 'image';
  }
}

export async function imagesRoutes(
  app: FastifyInstance,
  options: ImagesRouteOptions,
): Promise<void> {
  const { appConfig, cache } = options;
  const limits: EngineLimits = {
    maxFileSizeBytes: appConfig.maxFileSizeBytes,
    maxInputPixels: appConfig.maxInputPixels,
    maxDimension: appConfig.maxDimension,
  };

  app.get(
    '/api/v1/images/presets',
    {
      schema: {
        tags: ['Images'],
        summary: 'List supported resolution presets, processing presets, modes, formats, fits, and positions',
      },
    },
    async (_request, reply) => {
      return sendSuccess(reply, listPresetsSummary());
    },
  );

  app.post(
    '/api/v1/images/process',
    {
      schema: {
        tags: ['Images'],
        summary: 'Upload and process a single image (multipart/form-data)',
        consumes: ['multipart/form-data'],
      },
    },
    async (request, reply) => {
      const { fields, files } = await parseMultipartUpload(request, {
        maxFileSizeBytes: appConfig.maxFileSizeBytes,
        maxFiles: 1,
        allowMultiple: false,
      });

      const uploaded = files[0];
      if (!uploaded) {
        throw new ValidationError('Missing image file in multipart field "file".');
      }

      const parsed = processFieldsSchema.parse(fields);
      const processOptions = toProcessImageOptions(parsed);
      const result = await processImage(uploaded.buffer, processOptions, limits);
      const outputFilename = buildOutputFilename(
        uploaded.filename,
        result.metadata.outputFormat,
        parsed.suffix,
      );

      if (parsed.responseType === 'json') {
        const savedName = await saveOutputFile(
          appConfig.outputDir,
          outputFilename,
          result.buffer,
        );
        return sendSuccess(reply, {
          ...result.metadata,
          filename: outputFilename,
          savedFilename: savedName,
          url: `/api/v1/outputs/${encodeURIComponent(savedName)}`,
        });
      }

      const safeHeaderName = sanitizeHeaderFilename(outputFilename);
      reply.header('Content-Type', result.metadata.mimeType);
      reply.header('Content-Disposition', `inline; filename="${safeHeaderName}"`);
      setHeadersFromMetadata(reply, result.metadata, outputFilename);
      return reply.code(200).send(result.buffer);
    },
  );

  app.post(
    '/api/v1/images/batch',
    {
      schema: {
        tags: ['Images'],
        summary: 'Upload and process multiple images in a batch (ZIP or JSON response)',
        consumes: ['multipart/form-data'],
      },
    },
    async (request, reply) => {
      const { fields, files } = await parseMultipartUpload(request, {
        maxFileSizeBytes: appConfig.maxFileSizeBytes,
        maxFiles: appConfig.maxBatchFiles,
        allowMultiple: true,
      });

      if (files.length === 0) {
        throw new ValidationError('Upload at least one image file for batch processing.');
      }

      const parsed = batchFieldsSchema.parse(fields);
      const processOptions = toProcessImageOptions(parsed);
      const effectiveConcurrency = Math.min(
        parsed.concurrency ?? appConfig.maxConcurrency,
        appConfig.maxConcurrency,
      );

      const batchInputs: BatchInputItem[] = files.map((file, index) => ({
        id: `${index + 1}`,
        filename: file.filename,
        buffer: file.buffer,
      }));

      const batchResult = await processBatch(batchInputs, processOptions, {
        concurrency: effectiveConcurrency,
        limits,
        suffix: parsed.suffix,
      });

      if (parsed.responseType === 'json') {
        const items = await Promise.all(
          batchResult.items.map(async (item) => {
            if (item.status === 'success' && item.result && item.outputFilename) {
              const savedName = await saveOutputFile(
                appConfig.outputDir,
                item.outputFilename,
                item.result.buffer,
              );
              return {
                id: item.id,
                filename: item.filename,
                status: item.status,
                outputFilename: item.outputFilename,
                savedFilename: savedName,
                url: `/api/v1/outputs/${encodeURIComponent(savedName)}`,
                metadata: item.result.metadata,
              };
            }
            return {
              id: item.id,
              filename: item.filename,
              status: item.status,
              error: item.error,
            };
          }),
        );

        return sendSuccess(reply, {
          summary: batchResult.summary,
          items,
        });
      }

      const zipEntries: Array<{ name: string; buffer: Buffer }> = [];
      const manifestItems = batchResult.items.map((item) => {
        if (item.status === 'success' && item.result && item.outputFilename) {
          zipEntries.push({
            name: item.outputFilename,
            buffer: item.result.buffer,
          });
          return {
            id: item.id,
            filename: item.filename,
            status: item.status,
            outputFilename: item.outputFilename,
            metadata: item.result.metadata,
          };
        }
        return {
          id: item.id,
          filename: item.filename,
          status: item.status,
          error: item.error,
        };
      });

      const zipBuffer = await buildBatchZipBuffer(zipEntries, {
        generatedAt: new Date().toISOString(),
        summary: batchResult.summary,
        items: manifestItems,
      });

      reply.header('Content-Type', 'application/zip');
      reply.header('Content-Disposition', 'attachment; filename="batch-result.zip"');
      return reply.code(200).send(zipBuffer);
    },
  );

  app.get(
    '/api/v1/images/transform',
    {
      schema: {
        tags: ['Images'],
        summary: 'On-the-fly cached image transformation from local sourceDir or allowlisted remote URL',
      },
    },
    async (request, reply) => {
      const parsed = transformQuerySchema.parse(request.query);
      const processOptions = toProcessImageOptions(parsed);

      const sourceType: 'local' | 'remote' = parsed.src !== undefined ? 'local' : 'remote';
      const sourceRef = parsed.src !== undefined ? parsed.src : parsed.url!;

      const cacheKey = createCanonicalHash({
        sourceType,
        sourceRef,
        processOptions,
        suffix: parsed.suffix,
      });

      const cached = await cache.get(cacheKey);
      if (cached) {
        reply.header('X-Cache', 'HIT');
        reply.header('ETag', cached.etag);
        reply.header('Cache-Control', 'public, max-age=3600');

        if (matchesIfNoneMatch(request.headers['if-none-match'], cached.etag)) {
          return reply.code(304).send();
        }

        const safeName = sanitizeHeaderFilename(cached.filename ?? `image.${cached.format}`);
        reply.header('Content-Type', cached.contentType);
        reply.header('Content-Disposition', `inline; filename="${safeName}"`);
        setHeadersFromCacheEntry(reply, cached);
        return reply.code(200).send(cached.buffer);
      }

      let sourceBuffer: Buffer;
      if (sourceType === 'local') {
        const safePath = resolveSafePath(appConfig.sourceDir, sourceRef);
        try {
          const stat = await fsp.stat(safePath);
          if (!stat.isFile()) {
            throw new NotFoundError(`Source file "${sourceRef}" was not found.`);
          }
          if (stat.size > appConfig.maxFileSizeBytes) {
            throw new AppError(
              `Source file exceeds maximum allowed size (${appConfig.maxFileSizeBytes} bytes).`,
              'PAYLOAD_TOO_LARGE',
              413,
            );
          }
          sourceBuffer = await fsp.readFile(safePath);
        } catch (err) {
          if (err instanceof AppError) {
            throw err;
          }
          const code =
            err !== null && typeof err === 'object' && 'code' in err
              ? (err as { code?: unknown }).code
              : undefined;
          if (code === 'ENOENT') {
            throw new NotFoundError(`Source file "${sourceRef}" was not found.`);
          }
          throw err;
        }
      } else {
        sourceBuffer = await fetchRemoteImageBuffer(sourceRef, appConfig);
      }

      const result = await processImage(sourceBuffer, processOptions, limits);
      const outputFilename = buildOutputFilename(
        deriveTransformSourceName(sourceType, sourceRef),
        result.metadata.outputFormat,
        parsed.suffix,
      );
      const etag = createETag(result.buffer);

      const entry: CacheEntry = {
        buffer: result.buffer,
        contentType: result.metadata.mimeType,
        etag,
        width: result.metadata.outputWidth,
        height: result.metadata.outputHeight,
        format: result.metadata.outputFormat,
        createdAt: Date.now(),
        inputWidth: result.metadata.inputWidth,
        inputHeight: result.metadata.inputHeight,
        inputFormat: result.metadata.inputFormat,
        originalSize: result.metadata.inputBytes,
        outputSize: result.metadata.outputBytes,
        savedPercent: result.metadata.savedPercent,
        filename: outputFilename,
      };

      await cache.set(cacheKey, entry);

      reply.header('X-Cache', 'MISS');
      reply.header('ETag', etag);
      reply.header('Cache-Control', 'public, max-age=3600');

      if (matchesIfNoneMatch(request.headers['if-none-match'], etag)) {
        return reply.code(304).send();
      }

      const safeHeaderName = sanitizeHeaderFilename(outputFilename);
      reply.header('Content-Type', result.metadata.mimeType);
      reply.header('Content-Disposition', `inline; filename="${safeHeaderName}"`);
      setHeadersFromMetadata(reply, result.metadata, outputFilename);
      return reply.code(200).send(result.buffer);
    },
  );

  app.get<{ Params: { filename: string } }>(
    '/api/v1/outputs/:filename',
    {
      schema: {
        tags: ['Images'],
        summary: 'Serve a previously generated image from outputDir',
        params: {
          type: 'object',
          properties: {
            filename: { type: 'string' },
          },
          required: ['filename'],
        },
      },
    },
    async (request, reply) => {
      const requestedFilename = request.params.filename;
      if (!requestedFilename || requestedFilename.trim().length === 0) {
        throw new ValidationError('Output filename is required.');
      }

      const safePath = resolveSafePath(appConfig.outputDir, requestedFilename);
      let stat: fs.Stats;
      try {
        stat = await fsp.stat(safePath);
      } catch (err) {
        const code =
          err !== null && typeof err === 'object' && 'code' in err
            ? (err as { code?: unknown }).code
            : undefined;
        if (code === 'ENOENT') {
          throw new NotFoundError(`Output file "${requestedFilename}" was not found.`);
        }
        throw err;
      }

      if (!stat.isFile()) {
        throw new NotFoundError(`Output file "${requestedFilename}" was not found.`);
      }

      const ext = path.extname(safePath).slice(1).toLowerCase();
      const format = EXT_TO_FORMAT[ext];
      const contentType = format ? FORMAT_TO_MIME[format] : 'application/octet-stream';
      const safeHeaderName = sanitizeHeaderFilename(path.basename(safePath));

      reply.header('Content-Type', contentType);
      reply.header('Content-Disposition', `inline; filename="${safeHeaderName}"`);
      reply.header('Cache-Control', 'public, max-age=3600');
      return reply.code(200).send(fs.createReadStream(safePath));
    },
  );
}
