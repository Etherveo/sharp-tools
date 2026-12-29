import type { FastifyInstance } from 'fastify';
import type { DriveAuthStatus } from '../../drive/types.js';
import { sendSuccess } from '../middleware.js';

export interface HealthRouteOptions {
  version?: string;
  getDriveAuthStatus: () => DriveAuthStatus;
}

export async function healthRoutes(
  app: FastifyInstance,
  options: HealthRouteOptions,
): Promise<void> {
  const version = options.version ?? '1.0.0';

  app.get(
    '/health',
    {
      schema: {
        tags: ['Health'],
        summary: 'Server health and Google Drive auth status',
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              data: {
                type: 'object',
                properties: {
                  status: { type: 'string' },
                  version: { type: 'string' },
                  uptime: { type: 'number' },
                  timestamp: { type: 'string' },
                  driveAuth: {
                    type: 'object',
                    properties: {
                      mode: { type: 'string' },
                      canWrite: { type: 'boolean' },
                      configured: { type: 'boolean' },
                      detail: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    async (_request, reply) => {
      const driveAuth = options.getDriveAuthStatus();
      return sendSuccess(reply, {
        status: 'ok',
        version,
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
        driveAuth,
      });
    },
  );
}
