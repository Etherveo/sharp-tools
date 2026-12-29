import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { executeBatchDirectory } from '../src/cli/commands/batch.js';
import { executeSingleFile } from '../src/cli/commands/single.js';
import { createCliProgram } from '../src/cli/index.js';
import { buildProcessOptionsFromFlags } from '../src/cli/options.js';
import { ValidationError } from '../src/utils/errors.js';

async function createPng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: { r: 90, g: 140, b: 200, alpha: 1 } },
  })
    .png()
    .toBuffer();
}

describe('CLI commands and options', () => {
  let tempDir: string;
  let originalExitCode: string | number | undefined;
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'sharp-tools-cli-'));
    originalExitCode = process.exitCode;
    process.exitCode = undefined;
    stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(async () => {
    stdoutSpy.mockRestore();
    process.exitCode = originalExitCode;
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  it('registers all 5 commands: single, batch, drive, preset, serve', () => {
    const program = createCliProgram();
    const names = program.commands.map((cmd) => cmd.name()).sort();
    expect(names).toEqual(['batch', 'drive', 'preset', 'serve', 'single']);
  });

  it('builds process options from flags for modes, presets, --size, --scale, and rejects invalid values', () => {
    const thumb = buildProcessOptionsFromFlags({ preset: 'thumb-224' });
    expect(thumb.mode).toBe('resize-convert');
    expect(thumb.format).toBe('webp');
    expect(thumb.resolution?.preset).toBe('224x224');

    const resizeOnly = buildProcessOptionsFromFlags({
      mode: 'resize-only',
      size: '800x600',
    });
    expect(resizeOnly.mode).toBe('resize-only');
    expect(resizeOnly.resolution?.size).toBe('800x600');

    const presetSize = buildProcessOptionsFromFlags({
      size: '1080p',
      format: 'webp',
      quality: '82',
    });
    expect(presetSize.resolution?.size).toBe('1080p');
    expect(presetSize.format).toBe('webp');
    expect(presetSize.quality).toBe(82);

    const scaled = buildProcessOptionsFromFlags({
      mode: 'resize-only',
      scale: '50',
    });
    expect(scaled.resolution?.scale).toBe(50);

    expect(() => buildProcessOptionsFromFlags({ mode: 'invalid-mode' })).toThrow(ValidationError);
    expect(() => buildProcessOptionsFromFlags({ size: 'not-a-size' })).toThrow(ValidationError);
    expect(() => buildProcessOptionsFromFlags({ quality: '150' })).toThrow(ValidationError);
    expect(() => buildProcessOptionsFromFlags({ scale: '0' })).toThrow(ValidationError);
    expect(() => buildProcessOptionsFromFlags({ preset: 'does-not-exist' })).toThrow(ValidationError);
  });

  it('executeSingleFile handles conversion, dry-run, skip-existing, and overwrite', async () => {
    const inputPath = path.join(tempDir, 'input.png');
    const outputPath = path.join(tempDir, 'out.webp');
    await fsp.writeFile(inputPath, await createPng(200, 150));

    const dry = await executeSingleFile(
      inputPath,
      outputPath,
      { mode: 'resize-convert', resolution: { width: 100, height: 100 }, format: 'webp' },
      { dryRun: true },
    );
    expect(dry).toEqual({ succeeded: 1, skipped: 0, failed: 0 });
    await expect(fsp.access(outputPath)).rejects.toThrow();

    const first = await executeSingleFile(
      inputPath,
      outputPath,
      { mode: 'resize-convert', resolution: { width: 100, height: 100 }, format: 'webp' },
      {},
    );
    expect(first).toEqual({ succeeded: 1, skipped: 0, failed: 0 });
    const firstStat = await fsp.stat(outputPath);
    expect(firstStat.size).toBeGreaterThan(0);

    const skipped = await executeSingleFile(
      inputPath,
      outputPath,
      { mode: 'resize-convert', resolution: { width: 50, height: 50 }, format: 'webp' },
      { skipExisting: true },
    );
    expect(skipped).toEqual({ succeeded: 0, skipped: 1, failed: 0 });

    const overwritten = await executeSingleFile(
      inputPath,
      outputPath,
      { mode: 'resize-convert', resolution: { width: 50, height: 50 }, format: 'webp' },
      { overwrite: true },
    );
    expect(overwritten).toEqual({ succeeded: 1, skipped: 0, failed: 0 });
    const meta = await sharp(await fsp.readFile(outputPath)).metadata();
    expect(meta.width).toBe(50);
    expect(meta.height).toBe(50);
  });

  it('executeBatchDirectory supports recursive scanning, nested output exclusion, dry-run, skip-existing, overwrite, and error resilience', async () => {
    const inputDir = path.join(tempDir, 'photos');
    const nestedDir = path.join(inputDir, 'nested');
    const nestedOutDir = path.join(inputDir, 'output');
    await fsp.mkdir(nestedDir, { recursive: true });

    await fsp.writeFile(path.join(inputDir, 'a.png'), await createPng(160, 120));
    await fsp.writeFile(path.join(nestedDir, 'b.png'), await createPng(140, 100));
    await fsp.writeFile(path.join(inputDir, 'corrupt.png'), Buffer.from('corrupt-bytes', 'utf8'));

    const dry = await executeBatchDirectory(
      inputDir,
      nestedOutDir,
      { mode: 'resize-convert', resolution: { width: 64, height: 64 }, format: 'webp' },
      { recursive: true, dryRun: true },
    );
    expect(dry).toEqual({ succeeded: 3, skipped: 0, failed: 0 });
    await expect(fsp.access(nestedOutDir)).rejects.toThrow();

    const first = await executeBatchDirectory(
      inputDir,
      nestedOutDir,
      { mode: 'resize-convert', resolution: { width: 64, height: 64 }, format: 'webp' },
      { recursive: true, concurrency: 2 },
    );
    expect(first).toEqual({ succeeded: 2, skipped: 0, failed: 1 });
    expect(process.exitCode).toBe(1);
    process.exitCode = undefined;

    expect((await fsp.stat(path.join(nestedOutDir, 'a.webp'))).size).toBeGreaterThan(0);
    expect((await fsp.stat(path.join(nestedOutDir, 'nested', 'b.webp'))).size).toBeGreaterThan(0);

    // Re-run with skipExisting: nested outputDir must be excluded so total stays 3 (2 skipped + 1 corrupt failed)
    const second = await executeBatchDirectory(
      inputDir,
      nestedOutDir,
      { mode: 'resize-convert', resolution: { width: 64, height: 64 }, format: 'webp' },
      { recursive: true, skipExisting: true },
    );
    expect(second).toEqual({ succeeded: 0, skipped: 2, failed: 1 });
    process.exitCode = undefined;

    const third = await executeBatchDirectory(
      inputDir,
      nestedOutDir,
      { mode: 'resize-convert', resolution: { width: 32, height: 32 }, format: 'webp' },
      { recursive: true, overwrite: true },
    );
    expect(third).toEqual({ succeeded: 2, skipped: 0, failed: 1 });
    process.exitCode = undefined;

    const meta = await sharp(await fsp.readFile(path.join(nestedOutDir, 'a.webp'))).metadata();
    expect(meta.width).toBe(32);
    expect(meta.height).toBe(32);
  });

  it('runs preset list --json and preset apply on a single file', async () => {
    const program = createCliProgram();
    let captured = '';
    stdoutSpy.mockImplementation((chunk: string | Uint8Array) => {
      captured += String(chunk);
      return true;
    });

    await program.parseAsync(['node', 'imgtool', 'preset', 'list', '--json']);
    const parsed = JSON.parse(captured) as {
      resolutionPresets: Array<{ name: string }>;
      processingPresets: Array<{ name: string }>;
    };
    expect(parsed.resolutionPresets.length).toBe(8);
    expect(parsed.processingPresets.some((p) => p.name === 'thumb-224')).toBe(true);

    const inputPath = path.join(tempDir, 'preset-in.png');
    const outputPath = path.join(tempDir, 'preset-out.webp');
    await fsp.writeFile(inputPath, await createPng(300, 300));

    await program.parseAsync(['node', 'imgtool', 'preset', 'apply', 'thumb-224', inputPath, outputPath]);
    const meta = await sharp(await fsp.readFile(outputPath)).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(224);
    expect(meta.height).toBe(224);
  });
});
