import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { isAppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function sendSuccess<T>(
  reply: FastifyReply,
  data: T,
  statusCode = 200,
): FastifyReply {
  return reply.code(statusCode).send({
    success: true,
    data,
  });
}

export function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown,
): FastifyReply {
  const errorPayload: { code: string; message: string; details?: unknown } = {
    code,
    message,
  };
  if (details !== undefined) {
    errorPayload.details = details;
  }
  return reply.code(statusCode).send({
    success: false,
    error: errorPayload,
  });
}

function timingSafeCompare(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

function extractRequestApiKey(request: FastifyRequest): string | undefined {
  const headerVal = request.headers['x-api-key'];
  if (typeof headerVal === 'string' && headerVal.trim().length > 0) {
    return headerVal.trim();
  }
  if (Array.isArray(headerVal) && typeof headerVal[0] === 'string' && headerVal[0].trim().length > 0) {
    return headerVal[0].trim();
  }

  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1] && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }

  return undefined;
}

export function createApiKeyPreHandler(apiKey: string | undefined) {
  const expectedKey = apiKey?.trim();
  if (!expectedKey) {
    return async function noopApiKeyHook(): Promise<void> {
      // API key authentication is disabled when API_KEY is not configured.
    };
  }

  return async function apiKeyPreHandler(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    if (request.method === 'OPTIONS') {
      return;
    }

    const urlPath = request.url.split('?', 1)[0] ?? '';
    if (urlPath !== '/api' && !urlPath.startsWith('/api/')) {
      return;
    }

    const providedKey = extractRequestApiKey(request);
    if (!providedKey || !timingSafeCompare(providedKey, expectedKey)) {
      await sendError(reply, 401, 'UNAUTHORIZED', 'Valid API key is required for /api/* routes.');
    }
  };
}

interface FastifyLikeError extends Error {
  code?: string;
  statusCode?: number;
  validation?: unknown;
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    if (reply.sent) {
      return;
    }

    if (isAppError(error)) {
      void sendError(reply, error.statusCode, error.code, error.message, error.details);
      return;
    }

    if (error instanceof ZodError) {
      const issues = error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      void sendError(reply, 400, 'VALIDATION_ERROR', 'Request validation failed.', issues);
      return;
    }

    const err = error as FastifyLikeError;

    if (err.code === 'FST_REQ_FILE_TOO_LARGE') {
      void sendError(reply, 413, 'PAYLOAD_TOO_LARGE', 'Uploaded file exceeds the maximum allowed size.');
      return;
    }

    if (
      err.code === 'FST_FILES_LIMIT' ||
      err.code === 'FST_PARTS_LIMIT' ||
      err.code === 'FST_FIELDS_LIMIT' ||
      err.code === 'FST_INVALID_MULTIPART_CONTENT_TYPE'
    ) {
      void sendError(reply, 400, 'VALIDATION_ERROR', err.message || 'Invalid multipart request.');
      return;
    }

    if (err.statusCode === 429 || err.code === 'FST_ERR_RATE_LIMIT') {
      void sendError(reply, 429, 'RATE_LIMIT_EXCEEDED', 'Too many requests. Please try again later.');
      return;
    }

    if (err.validation !== undefined || err.statusCode === 400) {
      void sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        err.message || 'Request validation failed.',
        err.validation,
      );
      return;
    }

    if (typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 500) {
      void sendError(
        reply,
        err.statusCode,
        err.code ?? 'REQUEST_ERROR',
        err.message || 'Request failed.',
      );
      return;
    }

    logger.error(
      {
        err: err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : err,
        method: request.method,
        url: request.url,
      },
      'Unhandled API error',
    );
    void sendError(reply, 500, 'INTERNAL_ERROR', 'An unexpected internal server error occurred.');
  });
}
