import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { LRUCache } from 'lru-cache';
import { logger } from '../utils/logger.js';

export interface CacheEntry {
  buffer: Buffer;
  contentType: string;
  etag: string;
  width: number;
  height: number;
  format: string;
  createdAt: number;
  inputWidth?: number;
  inputHeight?: number;
  inputFormat?: string;
  originalSize?: number;
  outputSize?: number;
  savedPercent?: number;
  filename?: string;
}

interface DiskCacheMetadata {
  contentType: string;
  etag: string;
  width: number;
  height: number;
  format: string;
  createdAt: number;
  inputWidth?: number;
  inputHeight?: number;
  inputFormat?: string;
  originalSize?: number;
  outputSize?: number;
  savedPercent?: number;
  filename?: string;
}

export interface TransformCacheOptions {
  cacheDir: string;
  maxItems: number;
  ttlMs: number;
}

const HEX_HASH_PATTERN = /^[a-f0-9]{16,128}$/i;

function toSafeHexKey(key: string): string {
  if (HEX_HASH_PATTERN.test(key)) {
    return key.toLowerCase();
  }
  return crypto.createHash('sha256').update(key, 'utf8').digest('hex');
}

export class TransformCache {
  private readonly cacheDir: string;
  private readonly ttlMs: number;
  private readonly memory: LRUCache<string, CacheEntry>;

  constructor(options: TransformCacheOptions) {
    this.cacheDir = path.resolve(options.cacheDir);
    this.ttlMs = Math.max(1000, options.ttlMs);
    this.memory = new LRUCache<string, CacheEntry>({
      max: Math.max(1, options.maxItems),
      ttl: this.ttlMs,
    });
  }

  private getPaths(safeKey: string): { binPath: string; metaPath: string } {
    return {
      binPath: path.join(this.cacheDir, `${safeKey}.bin`),
      metaPath: path.join(this.cacheDir, `${safeKey}.json`),
    };
  }

  private isExpired(createdAt: number): boolean {
    return Date.now() - createdAt > this.ttlMs;
  }

  private async removeDiskEntry(binPath: string, metaPath: string): Promise<void> {
    await Promise.allSettled([fsp.unlink(binPath), fsp.unlink(metaPath)]);
  }

  public async get(key: string): Promise<CacheEntry | undefined> {
    const safeKey = toSafeHexKey(key);
    const inMemory = this.memory.get(safeKey);
    if (inMemory) {
      if (!this.isExpired(inMemory.createdAt)) {
        return inMemory;
      }
      this.memory.delete(safeKey);
    }

    const { binPath, metaPath } = this.getPaths(safeKey);
    try {
      const [metaRaw, buffer] = await Promise.all([
        fsp.readFile(metaPath, 'utf8'),
        fsp.readFile(binPath),
      ]);
      const meta = JSON.parse(metaRaw) as Partial<DiskCacheMetadata>;
      if (
        typeof meta.contentType !== 'string' ||
        typeof meta.etag !== 'string' ||
        typeof meta.width !== 'number' ||
        typeof meta.height !== 'number' ||
        typeof meta.format !== 'string' ||
        typeof meta.createdAt !== 'number'
      ) {
        await this.removeDiskEntry(binPath, metaPath);
        return undefined;
      }

      if (this.isExpired(meta.createdAt)) {
        await this.removeDiskEntry(binPath, metaPath);
        return undefined;
      }

      const entry: CacheEntry = {
        buffer,
        contentType: meta.contentType,
        etag: meta.etag,
        width: meta.width,
        height: meta.height,
        format: meta.format,
        createdAt: meta.createdAt,
        inputWidth: meta.inputWidth,
        inputHeight: meta.inputHeight,
        inputFormat: meta.inputFormat,
        originalSize: meta.originalSize,
        outputSize: meta.outputSize,
        savedPercent: meta.savedPercent,
        filename: meta.filename,
      };
      this.memory.set(safeKey, entry);
      return entry;
    } catch {
      return undefined;
    }
  }

  public async set(key: string, entry: CacheEntry): Promise<void> {
    const safeKey = toSafeHexKey(key);
    this.memory.set(safeKey, entry);

    const { binPath, metaPath } = this.getPaths(safeKey);
    const meta: DiskCacheMetadata = {
      contentType: entry.contentType,
      etag: entry.etag,
      width: entry.width,
      height: entry.height,
      format: entry.format,
      createdAt: entry.createdAt,
      inputWidth: entry.inputWidth,
      inputHeight: entry.inputHeight,
      inputFormat: entry.inputFormat,
      originalSize: entry.originalSize,
      outputSize: entry.outputSize,
      savedPercent: entry.savedPercent,
      filename: entry.filename,
    };

    try {
      await fsp.mkdir(this.cacheDir, { recursive: true });
      await Promise.all([
        fsp.writeFile(binPath, entry.buffer),
        fsp.writeFile(metaPath, JSON.stringify(meta), 'utf8'),
      ]);
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err), key: safeKey },
        'Failed to persist transform cache entry to disk',
      );
    }
  }

  public async clear(): Promise<void> {
    this.memory.clear();
    try {
      const entries = await fsp.readdir(this.cacheDir);
      await Promise.allSettled(
        entries
          .filter((name) => name.endsWith('.bin') || name.endsWith('.json'))
          .map((name) => fsp.unlink(path.join(this.cacheDir, name))),
      );
    } catch (err) {
      const code =
        err !== null && typeof err === 'object' && 'code' in err
          ? (err as { code?: unknown }).code
          : undefined;
      if (code !== 'ENOENT') {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'Failed to clear transform cache directory',
        );
      }
    }
  }
}
