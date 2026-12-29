import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config/index.js';
import type { DriveImageService } from '../../drive/service.js';
import type { DriveAuthStatus, DriveProcessOptions } from '../../drive/types.js';
import {
  DriveReadOnlyError,
  isAppError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { sanitizeFilename } from '../../utils/mime.js';
import { resolveSafePath } from '../../utils/security.js';
import type { JobErrorInfo, JobManager } from '../jobs.js';
import { sendSuccess } from '../middleware.js';
import {
  driveInspectQuerySchema,
  driveProcessBodySchema,
  driveProcessQuerySchema,
  toProcessImageOptions,
} from '../schemas.js';

export interface DriveRouteOptions {
  appConfig: AppConfig;
  driveService: DriveImageService;
  jobManager: JobManager;
  getDriveAuthStatus: () => DriveAuthStatus;
  hasCustomDriveService: boolean;
}

function toJobErrorInfo(err: unknown): JobErrorInfo {
  if (isAppError(err)) {
    return {
      code: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    };
  }
  return {
    code: 'DRIVE_PROCESS_ERROR',
    message: err instanceof Error ? err.message : String(err),
  };
}

export async function driveRoutes(
  app: FastifyInstance,
  options: DriveRouteOptions,
): Promise<void> {
  const { appConfig, driveService, jobManager, getDriveAuthStatus, hasCustomDriveService } =
    options;

  app.get(
    '/api/v1/drive/inspect',
    {
      schema: {
        tags: ['Google Drive'],
        summary: 'Inspect a Google Drive folder or file link and list supported images',
      },
    },
    async (request, reply) => {
      const parsed = driveInspectQuerySchema.parse(request.query);
      const inspectResult = await driveService.inspectDriveLink(parsed.url, {
        recursive: parsed.recursive,
        outputFolderName: parsed.outputFolderName,
      });
      return sendSuccess(reply, inspectResult);
    },
  );

  app.post(
    '/api/v1/drive/process',
    {
      schema: {
        tags: ['Google Drive'],
        summary: 'Process images from a Google Drive folder or file link (async job by default, or sync with ?wait=true)',
      },
    },
    async (request, reply) => {
      const query = driveProcessQuerySchema.parse(request.query);
      const body = driveProcessBodySchema.parse(request.body);
      const outputTarget = body.outputTarget;

      if (outputTarget === 'drive' && !hasCustomDriveService) {
        const authStatus = getDriveAuthStatus();
        if (!authStatus.canWrite) {
          throw new DriveReadOnlyError(
            `Google Drive authentication mode "${authStatus.mode}" is read-only and cannot upload processed images back to Google Drive. Choose outputTarget "zip" or "local", or configure Service Account / OAuth2 credentials.`,
            { authMode: authStatus.mode },
          );
        }
      }

      const job = jobManager.createJob();
      const processOptions = toProcessImageOptions(body);
      const zipOutputPath =
        outputTarget === 'zip'
          ? path.resolve(appConfig.tempDir, `drive-${job.id}.zip`)
          : undefined;

      let localOutputDir: string | undefined;
      if (outputTarget === 'local') {
        if (body.localOutputDir) {
          localOutputDir = path.isAbsolute(body.localOutputDir)
            ? path.resolve(body.localOutputDir)
            : resolveSafePath(appConfig.outputDir, body.localOutputDir);
        } else {
          localOutputDir = path.resolve(appConfig.outputDir, `drive-${job.id}`);
        }
      }

      const driveProcessOptions: DriveProcessOptions = {
        driveUrl: body.driveUrl,
        outputDriveUrl: body.outputDriveUrl,
        outputFolderName: body.outputFolderName,
        inPlace: body.inPlace,
        suffix: body.suffix,
        outputTarget,
        localOutputDir,
        zipOutputPath,
        processOptions,
        recursive: body.recursive,
        skipExisting: body.skipExisting,
        overwrite: body.overwrite,
        dryRun: body.dryRun,
        concurrency: body.concurrency,
      };

      const zipForJob = outputTarget === 'zip' && !body.dryRun ? zipOutputPath : undefined;

      if (query.wait === true) {
        jobManager.markRunning(job.id);
        try {
          const result = await driveService.processDriveLink(driveProcessOptions, (progress) => {
            jobManager.updateProgress(job.id, progress);
          });
          const completed = jobManager.completeJob(job.id, result, zipForJob);
          return sendSuccess(
            reply,
            {
              jobId: job.id,
              status: 'completed' as const,
              result,
              ...(completed?.downloadUrl ? { downloadUrl: completed.downloadUrl } : {}),
            },
            200,
          );
        } catch (err) {
          jobManager.failJob(job.id, toJobErrorInfo(err));
          throw err;
        }
      }

      // Launch background job without awaiting so client receives 202 immediately
      void (async () => {
        jobManager.markRunning(job.id);
        try {
          const result = await driveService.processDriveLink(driveProcessOptions, (progress) => {
            jobManager.updateProgress(job.id, progress);
          });
          jobManager.completeJob(job.id, result, zipForJob);
        } catch (err) {
          const info = toJobErrorInfo(err);
          jobManager.failJob(job.id, info);
          logger.warn({ jobId: job.id, code: info.code, message: info.message }, 'Drive background job failed');
        }
      })();

      return sendSuccess(
        reply,
        {
          jobId: job.id,
          status: 'queued' as const,
        },
        202,
      );
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/jobs/:id',
    {
      schema: {
        tags: ['Google Drive'],
        summary: 'Get status, progress, and result for a Drive processing job',
        params: {
          type: 'object',
          properties: {
            id: { type: 'string' },
          },
          required: ['id'],
        },
      },
    },
    async (request, reply) => {
      const job = jobManager.getJob(request.params.id);
      if (!job) {
        throw new NotFoundError(`Job "${request.params.id}" was not found.`);
      }
      return sendSuccess(reply, job);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/jobs/:id/download',
    {
      schema: {
        tags: ['Google Drive'],
        summary: 'Download ZIP archive produced by a completed Drive processing job',
        params: {
          type: 'object',
          properties: {
            id: { type: 'string' },
          },
          required: ['id'],
        },
      },
    },
    async (request, reply) => {
      const job = jobManager.getJob(request.params.id);
      if (!job) {
        throw new NotFoundError(`Job "${request.params.id}" was not found.`);
      }

      if (!job.zipPath) {
        throw new ValidationError(
          `Job "${job.id}" does not have a downloadable ZIP archive.`,
          { status: job.status },
        );
      }

      try {
        const stat = await fsp.stat(job.zipPath);
        if (!stat.isFile()) {
          throw new NotFoundError(`ZIP archive for job "${job.id}" was not found.`);
        }
      } catch (err) {
        if (err instanceof NotFoundError) {
          throw err;
        }
        throw new NotFoundError(`ZIP archive for job "${job.id}" was not found.`);
      }

      const safeId = sanitizeFilename(job.id);
      reply.header('Content-Type', 'application/zip');
      reply.header('Content-Disposition', `attachment; filename="drive-output-${safeId}.zip"`);
      return reply.code(200).send(fs.createReadStream(job.zipPath));
    },
  );
}
