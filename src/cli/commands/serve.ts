import type { Command } from 'commander';
import { config } from '../../config/index.js';
import { ValidationError, isAppError } from '../../utils/errors.js';
import { parsePositiveInt } from '../options.js';

interface ServeCommandFlags {
  port?: string | number;
  host?: string;
}

export function registerServeCommand(program: Command): Command {
  const cmd = program
    .command('serve')
    .description('Jalankan server REST API dan Web UI')
    .option('--port <number>', `Port server HTTP (default: ${config.port})`)
    .option('--host <host>', `Host bind server HTTP (default: ${config.host})`);

  cmd.action(async (flags: ServeCommandFlags) => {
    try {
      const port =
        flags.port !== undefined ? parsePositiveInt(flags.port, 'port') : config.port;
      if (port > 65535) {
        throw new ValidationError(`Nilai port harus di antara 1 sampai 65535, diterima ${port}.`);
      }
      const host = flags.host && flags.host.trim().length > 0 ? flags.host.trim() : config.host;

      const serverModule = await import('../../api/server.js');
      const app = await serverModule.buildServer();

      const shutdown = async (signal: string) => {
        process.stdout.write(`\nMenerima ${signal}, menutup server...\n`);
        try {
          await app.close();
          process.exit(0);
        } catch (closeErr) {
          const message = closeErr instanceof Error ? closeErr.message : String(closeErr);
          process.stderr.write(`Gagal menutup server dengan bersih: ${message}\n`);
          process.exit(1);
        }
      };

      process.once('SIGINT', () => {
        void shutdown('SIGINT');
      });
      process.once('SIGTERM', () => {
        void shutdown('SIGTERM');
      });

      await app.listen({ port, host });
      const displayHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
      process.stdout.write(`Sharp Tools server aktif di http://${displayHost}:${port}\n`);
      process.stdout.write(`Dokumentasi Swagger tersedia di http://${displayHost}:${port}/docs\n`);
    } catch (err) {
      const message = isAppError(err)
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err);
      process.stderr.write(`Error saat menjalankan server: ${message}\n`);
      process.exitCode = 1;
    }
  });

  return cmd;
}
