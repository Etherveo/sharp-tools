import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decideLauncherMode } from '../gui/launcher.js';
import { buildGuiServer, parseGuiServerArgs } from '../gui/server.js';
import { loadConfig, type AppConfig } from '../src/config/index.js';

async function exists(targetPath: string): Promise<boolean> {
  try {
    await fsp.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

describe('decideLauncherMode', () => {
  it('defaults to gui mode when no arguments are provided', () => {
    expect(decideLauncherMode([])).toEqual({ mode: 'gui', args: [] });
  });

  it('forwards remaining arguments in gui mode when first argument is gui', () => {
    expect(decideLauncherMode(['gui', '--port', '4000', '--open'])).toEqual({
      mode: 'gui',
      args: ['--port', '4000', '--open'],
    });
  });

  it('routes CLI commands and flags to cli mode', () => {
    const cases: string[][] = [
      ['preset', 'list'],
      ['single', 'a.png', 'out'],
      ['--help'],
      ['-V'],
    ];

    for (const rawArgs of cases) {
      expect(decideLauncherMode(rawArgs)).toEqual({
        mode: 'cli',
        argv: ['node', 'imgtool', ...rawArgs],
      });
    }
  });
});

describe('parseGuiServerArgs', () => {
  it('returns default values when no flags are provided', () => {
    expect(parseGuiServerArgs([])).toEqual({
      host: undefined,
      port: undefined,
      open: false,
    });
  });

  it('parses --port, --host, and --open flags', () => {
    expect(
      parseGuiServerArgs(['--port', '4000', '--host', '0.0.0.0', '--open']),
    ).toEqual({
      host: '0.0.0.0',
      port: 4000,
      open: true,
    });
  });

  it('parses equals-style, shorthand, and --no-open flags', () => {
    expect(
      parseGuiServerArgs(['--port=4567', '--host=127.0.0.1', '--open', '--no-open']),
    ).toEqual({
      host: '127.0.0.1',
      port: 4567,
      open: false,
    });

    expect(parseGuiServerArgs(['-p', '5001', '-H', 'localhost'])).toEqual({
      host: 'localhost',
      port: 5001,
      open: false,
    });
  });

  it('throws on invalid port values', () => {
    expect(() => parseGuiServerArgs(['--port', '0'])).toThrow(/Invalid port/);
    expect(() => parseGuiServerArgs(['--port=99999'])).toThrow(/Invalid port/);
    expect(() => parseGuiServerArgs(['--port', 'abc'])).toThrow(/Invalid port/);
  });
});

describe('buildGuiServer and local bridge routes', () => {
  let tempDir: string;
  let samplePng: Buffer;
  let sampleJpeg: Buffer;
  let appsToClose: FastifyInstance[];

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'sharp-tools-gui-'));
    appsToClose = [];
    samplePng = await sharp({
      create: {
        width: 320,
        height: 240,
        channels: 4,
        background: { r: 24, g: 120, b: 220, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    sampleJpeg = await sharp({
      create: {
        width: 280,
        height: 200,
        channels: 3,
        background: { r: 210, g: 90, b: 50 },
      },
    })
      .jpeg({ quality: 90 })
      .toBuffer();
  });

  afterEach(async () => {
    for (const app of appsToClose) {
      await app.close();
    }
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  function makeTestConfig(overrides?: Record<string, string | undefined>): AppConfig {
    return loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      CACHE_DIR: path.join(tempDir, 'cache'),
      OUTPUT_DIR: path.join(tempDir, 'output'),
      SOURCE_DIR: path.join(tempDir, 'source'),
      TEMP_DIR: path.join(tempDir, 'temp'),
      RATE_LIMIT_MAX: '500',
      ...overrides,
    });
  }

  async function createGuiApp(overrides?: Record<string, string | undefined>) {
    const cfg = makeTestConfig(overrides);
    const app = await buildGuiServer({
      config: cfg,
      logger: false,
      allowOpenFolder: false,
    });
    appsToClose.push(app);
    return { app, cfg };
  }

  it('redirects / and /gui to /gui/, serves GUI HTML, classic UI, /health, and presets', async () => {
    const { app } = await createGuiApp();

    const rootRedirect = await app.inject({ method: 'GET', url: '/' });
    expect(rootRedirect.statusCode).toBe(302);
    expect(rootRedirect.headers.location).toBe('/gui/');

    const guiRedirect = await app.inject({ method: 'GET', url: '/gui' });
    expect(guiRedirect.statusCode).toBe(302);
    expect(guiRedirect.headers.location).toBe('/gui/');

    const guiPage = await app.inject({ method: 'GET', url: '/gui/' });
    expect(guiPage.statusCode).toBe(200);
    expect(guiPage.headers['content-type']).toContain('text/html');
    expect(guiPage.body).toContain('status-modal');
    expect(guiPage.body).toContain('Batch Folder Lokal');

    const classicUi = await app.inject({ method: 'GET', url: '/index.html' });
    expect(classicUi.statusCode).toBe(200);
    expect(classicUi.headers['content-type']).toContain('text/html');
    expect(classicUi.body).toContain('id="status-modal"');

    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json<{ success: boolean }>().success).toBe(true);

    const presets = await app.inject({ method: 'GET', url: '/api/v1/images/presets' });
    expect(presets.statusCode).toBe(200);
    expect(presets.json<{ success: boolean }>().success).toBe(true);
  });

  it('GET /api/v1/local/info returns runtime paths and concurrency settings', async () => {
    const { app, cfg } = await createGuiApp();

    const res = await app.inject({ method: 'GET', url: '/api/v1/local/info' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      success: boolean;
      data: {
        cwd: string;
        platform: string;
        maxConcurrency: number;
        defaultOutputDir: string;
        defaultSourceDir: string;
      };
    }>();

    expect(body.success).toBe(true);
    expect(body.data.cwd).toBe(process.cwd());
    expect(body.data.platform).toBe(process.platform);
    expect(body.data.maxConcurrency).toBe(cfg.maxConcurrency);
    expect(body.data.defaultOutputDir).toBe(path.resolve(cfg.outputDir));
    expect(body.data.defaultSourceDir).toBe(path.resolve(cfg.sourceDir));
  });

  it('POST /api/v1/local/browse-dir lists subdirectories and counts supported images', async () => {
    const { app } = await createGuiApp();
    const browseRoot = path.join(tempDir, 'browse-root');
    await fsp.mkdir(path.join(browseRoot, 'beta'), { recursive: true });
    await fsp.mkdir(path.join(browseRoot, 'alpha'), { recursive: true });
    await fsp.writeFile(path.join(browseRoot, 'one.png'), samplePng);
    await fsp.writeFile(path.join(browseRoot, 'two.jpg'), sampleJpeg);
    await fsp.writeFile(path.join(browseRoot, 'notes.txt'), 'not an image', 'utf8');

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/local/browse-dir',
      payload: { dirPath: browseRoot },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      success: boolean;
      data: {
        currentDir: string;
        parentDir: string | null;
        directories: Array<{ name: string; path: string }>;
        imageCount: number;
        sampleImages: Array<{ name: string; size: number }>;
      };
    }>();

    expect(body.success).toBe(true);
    expect(body.data.currentDir).toBe(path.resolve(browseRoot));
    expect(body.data.parentDir).toBe(path.resolve(tempDir));
    expect(body.data.directories.map((d) => d.name)).toEqual(['alpha', 'beta']);
    expect(body.data.imageCount).toBe(2);
    expect(body.data.sampleImages.map((img) => img.name)).toEqual(['one.png', 'two.jpg']);
    expect(body.data.sampleImages.every((img) => img.size > 0)).toBe(true);
  });

  it('POST /api/v1/local/scan-folder scans nested images recursively while excluding nested outputDir', async () => {
    const { app } = await createGuiApp();
    const inputDir = path.join(tempDir, 'scan-input');
    const nestedDir = path.join(inputDir, 'sub', 'deep');
    const nestedOutputDir = path.join(inputDir, 'processed-out');

    await fsp.mkdir(nestedDir, { recursive: true });
    await fsp.mkdir(nestedOutputDir, { recursive: true });
    await fsp.writeFile(path.join(inputDir, 'root.png'), samplePng);
    await fsp.writeFile(path.join(nestedDir, 'nested.jpg'), sampleJpeg);
    await fsp.writeFile(path.join(nestedOutputDir, 'ignored.png'), samplePng);
    await fsp.writeFile(path.join(inputDir, 'readme.txt'), 'skip me', 'utf8');

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/local/scan-folder',
      payload: {
        inputDir,
        recursive: true,
        outputDir: nestedOutputDir,
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      success: boolean;
      data: {
        inputDir: string;
        recursive: boolean;
        imageCount: number;
        totalBytes: number;
        files: Array<{ relativePath: string; size: number }>;
      };
    }>();

    expect(body.success).toBe(true);
    expect(body.data.inputDir).toBe(path.resolve(inputDir));
    expect(body.data.recursive).toBe(true);
    expect(body.data.imageCount).toBe(2);
    expect(body.data.totalBytes).toBe(samplePng.length + sampleJpeg.length);
    const relPaths = body.data.files.map((f) => f.relativePath.replaceAll('\\', '/'));
    expect(relPaths).toEqual(['root.png', 'sub/deep/nested.jpg']);
  });

  it('POST /api/v1/local/single-file resizes a real PNG via executeSingleFile to 224x224', async () => {
    const { app } = await createGuiApp();
    const inputPath = path.join(tempDir, 'single-in.png');
    const outputPath = path.join(tempDir, 'single-out', 'resized.png');
    await fsp.writeFile(inputPath, samplePng);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/local/single-file',
      payload: {
        inputPath,
        outputPath,
        mode: 'resize-only',
        width: 224,
        height: 224,
        fit: 'cover',
        overwrite: true,
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      success: boolean;
      data: {
        succeeded: number;
        skipped: number;
        failed: number;
        dryRun: boolean;
        outputPath: string;
      };
    }>();

    expect(body.success).toBe(true);
    expect(body.data.succeeded).toBe(1);
    expect(body.data.skipped).toBe(0);
    expect(body.data.failed).toBe(0);
    expect(body.data.dryRun).toBe(false);
    expect(body.data.outputPath).toBe(path.resolve(outputPath));

    const outBuffer = await fsp.readFile(outputPath);
    const metadata = await sharp(outBuffer).metadata();
    expect(metadata.width).toBe(224);
    expect(metadata.height).toBe(224);
    expect(metadata.format).toBe('png');
  });

  it('POST /api/v1/local/batch-folder supports dryRun without writing and converts recursively to webp', async () => {
    const { app } = await createGuiApp();
    const inputDir = path.join(tempDir, 'batch-in');
    const nestedDir = path.join(inputDir, 'album');
    const dryRunOutDir = path.join(tempDir, 'batch-dry-out');
    const realOutDir = path.join(tempDir, 'batch-real-out');

    await fsp.mkdir(nestedDir, { recursive: true });
    await fsp.writeFile(path.join(inputDir, 'cover.png'), samplePng);
    await fsp.writeFile(path.join(nestedDir, 'photo.jpg'), sampleJpeg);

    const dryRes = await app.inject({
      method: 'POST',
      url: '/api/v1/local/batch-folder',
      payload: {
        inputDir,
        outputDir: dryRunOutDir,
        mode: 'convert-only',
        format: 'webp',
        recursive: true,
        dryRun: true,
      },
    });
    expect(dryRes.statusCode).toBe(200);
    const dryBody = dryRes.json<{
      success: boolean;
      data: { succeeded: number; skipped: number; failed: number; dryRun: boolean };
    }>();

    expect(dryBody.success).toBe(true);
    expect(dryBody.data.succeeded).toBe(2);
    expect(dryBody.data.skipped).toBe(0);
    expect(dryBody.data.failed).toBe(0);
    expect(dryBody.data.dryRun).toBe(true);
    expect(await exists(dryRunOutDir)).toBe(false);

    const realRes = await app.inject({
      method: 'POST',
      url: '/api/v1/local/batch-folder',
      payload: {
        inputDir,
        outputDir: realOutDir,
        mode: 'convert-only',
        format: 'webp',
        recursive: true,
        overwrite: true,
      },
    });
    expect(realRes.statusCode).toBe(200);
    const realBody = realRes.json<{
      success: boolean;
      data: { succeeded: number; skipped: number; failed: number; dryRun: boolean; recursive: boolean };
    }>();

    expect(realBody.success).toBe(true);
    expect(realBody.data.succeeded).toBe(2);
    expect(realBody.data.skipped).toBe(0);
    expect(realBody.data.failed).toBe(0);
    expect(realBody.data.dryRun).toBe(false);
    expect(realBody.data.recursive).toBe(true);

    const outCoverPath = path.join(realOutDir, 'cover.webp');
    const outPhotoPath = path.join(realOutDir, 'album', 'photo.webp');
    expect(await exists(outCoverPath)).toBe(true);
    expect(await exists(outPhotoPath)).toBe(true);

    const coverMeta = await sharp(await fsp.readFile(outCoverPath)).metadata();
    const photoMeta = await sharp(await fsp.readFile(outPhotoPath)).metadata();
    expect(coverMeta.format).toBe('webp');
    expect(photoMeta.format).toBe('webp');
  });

  it('POST /api/v1/local/open-folder returns 403 when allowOpenFolder is false', async () => {
    const { app } = await createGuiApp();

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/local/open-folder',
      payload: { folderPath: tempDir },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json<{ success: boolean }>().success).toBe(false);
  });
});
