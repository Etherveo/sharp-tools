import { spawn } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { buildServer, type BuildServerOptions } from '../src/api/server.js';
import { config } from '../src/config/index.js';
import { localBridgeRoutes } from './local-bridge.js';

export type GuiServerOptions = BuildServerOptions & {
  allowOpenFolder?: boolean;
};

export interface ParsedGuiServerArgs {
  host?: string;
  port?: number;
  open: boolean;
}

export interface StartGuiServerOptions {
  host?: string;
  port?: number;
  open?: boolean;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

function formatDisplayHost(host: string): string {
  const trimmed = host.trim();
  if (trimmed === '0.0.0.0' || trimmed === '::' || trimmed === '[::]') {
    return 'localhost';
  }
  if (trimmed.includes(':') && !trimmed.startsWith('[')) {
    return `[${trimmed}]`;
  }
  return trimmed;
}

function parsePortValue(rawPort: string): number {
  const trimmed = rawPort.trim();
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid port "${rawPort}". Expected an integer between 1 and 65535.`);
  }
  return parsed;
}

export async function buildGuiServer(opts?: GuiServerOptions): Promise<FastifyInstance> {
  const app = await buildServer(opts);

  await app.register(localBridgeRoutes, {
    appConfig: opts?.config ?? config,
    allowOpenFolder: opts?.allowOpenFolder ?? true,
  });

  const guiWebDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'web');
  await app.register(fastifyStatic, {
    root: guiWebDir,
    prefix: '/gui/',
    decorateReply: false,
  });

  app.addHook('onRequest', async (request, reply) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return;
    }
    const pathname = request.url.split('?', 1)[0] ?? '';
    if (pathname === '/' || pathname === '/gui') {
      await reply.redirect('/gui/', 302);
    }
  });

  return app;
}

export function openBrowserUrl(url: string): void {
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return;
  }

  let child;
  if (process.platform === 'win32') {
    child = spawn('cmd', ['/c', 'start', '', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
  } else if (process.platform === 'darwin') {
    child = spawn('open', [url], {
      detached: true,
      stdio: 'ignore',
    });
  } else {
    child = spawn('xdg-open', [url], {
      detached: true,
      stdio: 'ignore',
    });
  }

  child.on('error', () => {
    // Ignore asynchronous spawn errors if the browser opener is unavailable.
  });
  child.unref();
}

export function parseGuiServerArgs(rawArgs: readonly string[]): ParsedGuiServerArgs {
  let host: string | undefined;
  let port: number | undefined;
  let open = false;

  for (let i = 0; i < rawArgs.length; i += 1) {
    const arg = rawArgs[i];
    if (arg === undefined) {
      continue;
    }

    if (arg === '--open') {
      open = true;
      continue;
    }
    if (arg === '--no-open') {
      open = false;
      continue;
    }
    if (arg === '--host' || arg === '-H') {
      const next = rawArgs[i + 1];
      if (!next || next.trim().length === 0) {
        throw new Error(`Missing value for ${arg}.`);
      }
      host = next.trim();
      i += 1;
      continue;
    }
    if (arg.startsWith('--host=')) {
      const val = arg.slice('--host='.length).trim();
      if (val.length === 0) {
        throw new Error('Missing value for --host.');
      }
      host = val;
      continue;
    }
    if (arg === '--port' || arg === '-p') {
      const next = rawArgs[i + 1];
      if (!next || next.trim().length === 0) {
        throw new Error(`Missing value for ${arg}.`);
      }
      port = parsePortValue(next);
      i += 1;
      continue;
    }
    if (arg.startsWith('--port=')) {
      port = parsePortValue(arg.slice('--port='.length));
      continue;
    }
  }

  return { host, port, open };
}

export async function startGuiServer(opts?: StartGuiServerOptions): Promise<FastifyInstance> {
  const host = opts?.host ?? process.env.GUI_HOST ?? '127.0.0.1';
  const port = opts?.port ?? config.port;
  const allowOpenFolder = isLoopbackHost(host);

  const app = await buildGuiServer({
    config,
    allowOpenFolder,
  });

  await app.listen({ host, port });

  const address = app.server.address();
  const actualPort =
    address !== null && typeof address === 'object' ? (address as AddressInfo).port : port;
  const displayHost = formatDisplayHost(host);
  const guiUrl = `http://${displayHost}:${actualPort}/gui/`;
  const classicUrl = `http://${displayHost}:${actualPort}/index.html`;
  const docsUrl = `http://${displayHost}:${actualPort}/docs`;

  process.stdout.write(
    [
      '',
      'Sharp Tools Local GUI is running',
      `  Local GUI      : ${guiUrl}`,
      `  Classic Web UI : ${classicUrl}`,
      `  Swagger Docs   : ${docsUrl}`,
      '  CLI usage      : npm start -- --help',
      '',
    ].join('\n'),
  );

  if (opts?.open === true) {
    openBrowserUrl(guiUrl);
  }

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    process.stdout.write(`\nReceived ${signal}. Shutting down Sharp Tools GUI...\n`);
    app
      .close()
      .then(() => {
        process.exitCode = 0;
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        process.stderr.write(`Shutdown error: ${message}\n`);
        process.exitCode = 1;
      });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  return app;
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  const currentFile = path.resolve(fileURLToPath(import.meta.url));
  const invokedFile = path.resolve(entry);
  if (process.platform === 'win32') {
    return currentFile.toLowerCase() === invokedFile.toLowerCase();
  }
  return currentFile === invokedFile;
}

if (isExecutedDirectly()) {
  try {
    const parsedArgs = parseGuiServerArgs(process.argv.slice(2));
    void startGuiServer(parsedArgs).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`Error: ${message}\n`);
      process.exitCode = 1;
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  }
}
