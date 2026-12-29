import fsp from 'node:fs/promises';
import path from 'node:path';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance } from 'fastify';
import { config as defaultConfig, type AppConfig } from '../config/index.js';
import { getDriveAuthStatus } from '../drive/auth.js';
import { GoogleDriveClient } from '../drive/client.js';
import { DriveImageService } from '../drive/service.js';
import type { DriveAuthStatus } from '../drive/types.js';
import { logger } from '../utils/logger.js';
import { TransformCache } from './cache.js';
import { JobManager } from './jobs.js';
import { createApiKeyPreHandler, registerErrorHandler } from './middleware.js';
import { driveRoutes } from './routes/drive.js';
import { healthRoutes } from './routes/health.js';
import { imagesRoutes } from './routes/images.js';

export interface BuildServerOptions {
  config?: AppConfig;
  driveService?: DriveImageService;
  getDriveAuthStatus?: () => DriveAuthStatus;
  logger?: boolean;
}

const EXPOSED_HEADERS = [
  'X-Image-Width',
  'X-Image-Height',
  'X-Image-Input-Width',
  'X-Image-Input-Height',
  'X-Image-Format',
  'X-Image-Input-Format',
  'X-Image-Original-Size',
  'X-Image-Output-Size',
  'X-Image-Saved-Percent',
  'X-Image-Filename',
  'X-Cache',
  'ETag',
  'Content-Disposition',
];

async function ensureDirectories(dirs: readonly string[]): Promise<void> {
  await Promise.all(
    dirs.map(async (dir) => {
      try {
        await fsp.mkdir(path.resolve(dir), { recursive: true });
      } catch (err) {
        logger.warn(
          { dir, err: err instanceof Error ? err.message : String(err) },
          'Failed to create runtime directory',
        );
      }
    }),
  );
}

export async function buildServer(opts?: BuildServerOptions): Promise<FastifyInstance> {
  const appConfig = opts?.config ?? defaultConfig;

  const app = Fastify({
    logger: opts?.logger === true ? { level: appConfig.logLevel } : false,
    bodyLimit: appConfig.maxFileSizeBytes,
  });

  await ensureDirectories([
    appConfig.cacheDir,
    appConfig.outputDir,
    appConfig.tempDir,
    appConfig.sourceDir,
  ]);

  await app.register(cors, {
    origin: appConfig.corsOrigin === '*' ? '*' : [...appConfig.corsOrigin],
    exposedHeaders: EXPOSED_HEADERS,
  });

  await app.register(rateLimit, {
    max: appConfig.rateLimitMax,
    timeWindow: appConfig.rateLimitWindowMs,
  });

  await app.register(multipart, {
    limits: {
      fileSize: appConfig.maxFileSizeBytes,
      files: appConfig.maxBatchFiles,
    },
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'Sharp Tools API',
        description:
          'Image processing, batch conversion, cached on-the-fly transforms, and Google Drive automation powered by Sharp and TypeScript.',
        version: '1.0.0',
      },
      servers: [
        {
          url: appConfig.baseUrl,
          description: 'Configured server base URL',
        },
      ],
      tags: [
        { name: 'Health', description: 'Server status and Drive auth diagnostics' },
        { name: 'Images', description: 'Single, batch, cached transform, and preset endpoints' },
        { name: 'Google Drive', description: 'Inspect and process Google Drive links' },
      ],
      components: {
        securitySchemes: {
          apiKey: {
            type: 'apiKey',
            in: 'header',
            name: 'x-api-key',
          },
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
          },
        },
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
    },
  });

  const publicDir = path.resolve(process.cwd(), 'public');
  await app.register(fastifyStatic, {
    root: publicDir,
    prefix: '/',
  });

  app.addHook('preHandler', createApiKeyPreHandler(appConfig.apiKey));
  registerErrorHandler(app);

  const hasCustomDriveService = opts?.driveService !== undefined;
  const defaultDriveClient = hasCustomDriveService ? null : new GoogleDriveClient(appConfig);
  const driveService =
    opts?.driveService ??
    new DriveImageService(defaultDriveClient!, undefined, {
      maxFileSizeBytes: appConfig.maxFileSizeBytes,
      maxInputPixels: appConfig.maxInputPixels,
      maxDimension: appConfig.maxDimension,
    });

  const resolveAuthStatus: () => DriveAuthStatus =
    opts?.getDriveAuthStatus ??
    (() => (defaultDriveClient ? defaultDriveClient.getAuthStatus() : getDriveAuthStatus(appConfig)));

  const cache = new TransformCache({
    cacheDir: appConfig.cacheDir,
    maxItems: appConfig.cacheMaxItems,
    ttlMs: appConfig.cacheTtlMs,
  });
  const jobManager = new JobManager();

  await app.register(healthRoutes, {
    version: '1.0.0',
    getDriveAuthStatus: resolveAuthStatus,
  });

  await app.register(imagesRoutes, {
    appConfig,
    cache,
  });

  await app.register(driveRoutes, {
    appConfig,
    driveService,
    jobManager,
    getDriveAuthStatus: resolveAuthStatus,
    hasCustomDriveService,
  });

  return app;
}
