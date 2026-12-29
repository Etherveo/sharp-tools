import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SecurityError } from '../src/utils/errors.js';
import { createCanonicalHash, createETag } from '../src/utils/hash.js';
import {
  buildOutputFilename,
  detectImageFromMagicBytes,
  sanitizeFilename,
} from '../src/utils/mime.js';
import { isPrivateIp, resolveSafePath, validateRemoteUrl } from '../src/utils/security.js';

describe('Security, hash, and MIME utilities', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'sharp-tools-sec-'));
  });

  afterEach(async () => {
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  describe('resolveSafePath', () => {
    it('allows nested relative paths inside baseDir', () => {
      const resolved = resolveSafePath(tempDir, 'sub/nested/image.png');
      expect(resolved).toBe(path.resolve(tempDir, 'sub/nested/image.png'));
    });

    it('rejects traversal, null bytes, and absolute escapes', () => {
      expect(() => resolveSafePath(tempDir, '../outside.png')).toThrow(SecurityError);
      expect(() => resolveSafePath(tempDir, 'a/../../outside.png')).toThrow(SecurityError);
      expect(() => resolveSafePath(tempDir, 'valid\0.png')).toThrow(SecurityError);
      const outsideAbs = path.resolve(path.dirname(tempDir), 'other-dir', 'file.png');
      expect(() => resolveSafePath(tempDir, outsideAbs)).toThrow(SecurityError);
    });
  });

  describe('isPrivateIp', () => {
    it('detects private, loopback, link-local, CGNAT, and reserved IPv4/IPv6 addresses', () => {
      const blocked = [
        '127.0.0.1',
        '127.255.255.254',
        '10.0.0.1',
        '172.16.0.1',
        '172.31.255.255',
        '192.168.1.10',
        '169.254.169.254',
        '100.64.0.1',
        '100.127.255.254',
        '0.0.0.0',
        '::1',
        'fc00::1',
        'fd12:3456:789a::1',
        'fe80::1',
        '::ffff:127.0.0.1',
        '::ffff:192.168.1.5',
      ];

      for (const ip of blocked) {
        expect(isPrivateIp(ip), `expected ${ip} to be private`).toBe(true);
      }
    });

    it('allows public IPv4 and IPv6 addresses', () => {
      const publicIps = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'];
      for (const ip of publicIps) {
        expect(isPrivateIp(ip), `expected ${ip} to be public`).toBe(false);
      }
    });
  });

  describe('validateRemoteUrl', () => {
    const publicDns = async () => [{ address: '93.184.216.34' }];
    const privateDns = async () => [{ address: '10.0.0.5' }];

    it('accepts exact and wildcard allowlist matches resolving to public IPs', async () => {
      const exact = await validateRemoteUrl(
        'https://cdn.example.com/images/a.png',
        ['cdn.example.com'],
        publicDns,
      );
      expect(exact.hostname).toBe('cdn.example.com');

      const wildcard = await validateRemoteUrl(
        'https://img.assets.example.com/photo.webp',
        ['*.example.com'],
        publicDns,
      );
      expect(wildcard.hostname).toBe('img.assets.example.com');
    });

    it('rejects bad protocols, embedded credentials, non-allowlisted hosts, private literal IPs, and private DNS', async () => {
      await expect(
        validateRemoteUrl('file:///etc/passwd', ['cdn.example.com'], publicDns),
      ).rejects.toThrow(SecurityError);

      await expect(
        validateRemoteUrl('https://user:pass@cdn.example.com/a.png', ['cdn.example.com'], publicDns),
      ).rejects.toThrow(SecurityError);

      await expect(
        validateRemoteUrl('https://other.example.com/a.png', ['cdn.example.com'], publicDns),
      ).rejects.toThrow(SecurityError);

      await expect(
        validateRemoteUrl('https://cdn.example.com/a.png', [], publicDns),
      ).rejects.toThrow(SecurityError);

      await expect(
        validateRemoteUrl('http://127.0.0.1:8080/a.png', ['127.0.0.1'], publicDns),
      ).rejects.toThrow(SecurityError);

      await expect(
        validateRemoteUrl('https://cdn.example.com/a.png', ['cdn.example.com'], privateDns),
      ).rejects.toThrow(SecurityError);
    });
  });

  describe('hash and ETag helpers', () => {
    it('produces identical canonical hashes regardless of object key order', () => {
      const h1 = createCanonicalHash({ b: 2, a: 1, nested: { y: true, x: 'ok' } });
      const h2 = createCanonicalHash({ nested: { x: 'ok', y: true }, a: 1, b: 2 });
      const h3 = createCanonicalHash({ a: 1, b: 3, nested: { x: 'ok', y: true } });

      expect(h1).toBe(h2);
      expect(h1).not.toBe(h3);
      expect(createCanonicalHash({ a: 1 }, 16)).toHaveLength(16);
    });

    it('creates strong and weak ETags from buffers and hash strings', () => {
      const bufTag = createETag(Buffer.from('hello'));
      expect(bufTag).toMatch(/^"[a-f0-9]{32}"$/);

      const weakTag = createETag('abc123', true);
      expect(weakTag).toBe('W/"abc123"');

      const strongFromQuoted = createETag('W/"abc123"', false);
      expect(strongFromQuoted).toBe('"abc123"');
    });
  });

  describe('MIME magic bytes and filename helpers', () => {
    it('detects all 6 supported image formats and rejects spoofed buffers', async () => {
      const base = () =>
        sharp({ create: { width: 16, height: 16, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } } });

      const samples: Array<{ format: 'jpeg' | 'png' | 'webp' | 'avif' | 'tiff' | 'gif'; buf: Buffer }> = [
        { format: 'jpeg', buf: await base().jpeg().toBuffer() },
        { format: 'png', buf: await base().png().toBuffer() },
        { format: 'webp', buf: await base().webp().toBuffer() },
        { format: 'avif', buf: await base().avif().toBuffer() },
        { format: 'tiff', buf: await base().tiff().toBuffer() },
        { format: 'gif', buf: await base().gif().toBuffer() },
      ];

      for (const sample of samples) {
        const detected = detectImageFromMagicBytes(sample.buf);
        expect(detected?.format).toBe(sample.format);
      }

      expect(detectImageFromMagicBytes(Buffer.from('<svg></svg>', 'utf8'))).toBeNull();
      expect(detectImageFromMagicBytes(Buffer.from('not an image', 'utf8'))).toBeNull();
      expect(detectImageFromMagicBytes(Buffer.alloc(0))).toBeNull();
    });

    it('sanitizes filenames and builds output filenames safely', () => {
      expect(sanitizeFilename('..\\evil/path:name*.png')).toBe('path_name_.png');
      expect(sanitizeFilename('CON.png')).toBe('_CON.png');
      expect(sanitizeFilename('...')).toBe('image');
      expect(sanitizeFilename('file\0name.png')).toBe('filename.png');

      expect(buildOutputFilename('photo.JPG', 'webp')).toBe('photo.webp');
      expect(buildOutputFilename('photo.png', 'jpeg', '_resized')).toBe('photo_resized.jpg');
      expect(buildOutputFilename('dir/sub/avatar.png', 'avif', '_128')).toBe('avatar_128.avif');
    });
  });
});
