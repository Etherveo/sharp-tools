import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';
import { buildServer } from './server.js';

async function main(): Promise<void> {
  const app = await buildServer({
    config,
    logger: true,
  });

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down Sharp Tools API server');
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Error during graceful shutdown',
      );
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    const address = await app.listen({
      host: config.host,
      port: config.port,
    });
    logger.info(
      { address, docsUrl: `${address}/docs`, webUiUrl: `${address}/` },
      'Sharp Tools API server is listening',
    );
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      'Failed to start Sharp Tools API server',
    );
    process.exit(1);
  }
}

void main();
