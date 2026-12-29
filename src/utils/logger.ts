import { createRequire } from 'node:module';
import pino, { type Logger, type LoggerOptions } from 'pino';

const require = createRequire(import.meta.url);

function canUsePrettyTransport(): boolean {
  if (process.env.NODE_ENV !== 'development' || !process.stdout.isTTY) {
    return false;
  }
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

export function createLogger(level?: string, silent = false): Logger {
  const effectiveLevel = silent ? 'silent' : (level ?? process.env.LOG_LEVEL ?? 'info');
  const options: LoggerOptions = {
    level: effectiveLevel,
    enabled: !silent,
  };

  if (!silent && canUsePrettyTransport()) {
    options.transport = {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:standard',
        ignore: 'pid,hostname',
      },
    };
  }

  return pino(options);
}

export const logger: Logger = createLogger();
