import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { processBatch, processImage } from '../src/core/engine.js';
import {
  PROCESSING_PRESETS,
  RESOLUTION_PRESETS,
  applyProcessingPreset,
} from '../src/core/presets.js';
import type { FitMode, ResolutionPresetName } from '../src/core/types.js';
import { UnsupportedMediaError, ValidationError } from '../src/utils/errors.js';

async function makeImage(
  width: number,
  height: number,
  format: 'png' | 'jpeg' | 'webp' = 'png',
  color: { r: number; g: number; b: number; alpha?: number } = { r: 64, g: 128, b: 220, alpha: 1 },
): Promise<Buffer> {
  const base = sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: color.r, g: color.g, b: color.b, alpha: color.alpha ?? 1 },
    },
  });

  if (format === 'jpeg') {
    return base.jpeg({ quality: 90 }).toBuffer();
  }
  if (format === 'webp') {
    return base.webp({ quality: 90 }).toBuffer();
  }
  return base.png().toBuffer();
}

describe('Core image engine', () => {
  describe('strict processing modes', () => {
    it('resize-only preserves original format (PNG, JPEG, WebP) even when another format is passed', async () => {
      const cases: Array<{ format: 'png' | 'jpeg' | 'webp'; requested: 'webp' | 'avif' | 'png' }> = [
        { format: 'png', requested: 'webp' },
        { format: 'jpeg', requested: 'webp' },
        { format: 'webp', requested: 'png' },
      ];

      for (const item of cases) {
        const input = await makeImage(320, 200, item.format);
        const result = await processImage(input, {
          mode: 'resize-only',
          resolution: { width: 120, height: 80, fit: 'fill' },
          format: item.requested,
        });

        expect(result.metadata.inputFormat).toBe(item.format);
        expect(result.metadata.outputFormat).toBe(item.format);
        expect(result.metadata.outputWidth).toBe(120);
        expect(result.metadata.outputHeight).toBe(80);

        const decoded = await sharp(result.buffer).metadata();
        expect(decoded.format).toBe(item.format);
        expect(decoded.width).toBe(120);
        expect(decoded.height).toBe(80);
      }
    });

    it('convert-only preserves original dimensions exactly and changes format/quality', async () => {
      const pngInput = await makeImage(317, 211, 'png');
      const webpResult = await processImage(pngInput, {
        mode: 'convert-only',
        format: 'webp',
        quality: 72,
        resolution: { width: 50, height: 50 },
      });

      expect(webpResult.metadata.outputFormat).toBe('webp');
      expect(webpResult.metadata.outputWidth).toBe(317);
      expect(webpResult.metadata.outputHeight).toBe(211);
      const webpMeta = await sharp(webpResult.buffer).metadata();
      expect(webpMeta.format).toBe('webp');
      expect(webpMeta.width).toBe(317);
      expect(webpMeta.height).toBe(211);

      const jpegInput = await makeImage(160, 120, 'jpeg');
      const avifResult = await processImage(jpegInput, {
        mode: 'convert-only',
        format: 'avif',
        quality: 60,
        resolution: { width: 32, height: 32 },
      });

      expect(avifResult.metadata.outputFormat).toBe('avif');
      expect(avifResult.metadata.outputWidth).toBe(160);
      expect(avifResult.metadata.outputHeight).toBe(120);
      const avifMeta = await sharp(avifResult.buffer).metadata();
      expect(avifMeta.format).toBe('heif');
      expect(avifMeta.width).toBe(160);
      expect(avifMeta.height).toBe(120);
    });

    it('resize-convert changes both dimensions and format', async () => {
      const input = await makeImage(400, 300, 'png');
      const result = await processImage(input, {
        mode: 'resize-convert',
        resolution: { width: 150, height: 100, fit: 'cover' },
        format: 'jpeg',
        quality: 85,
      });

      expect(result.metadata.inputFormat).toBe('png');
      expect(result.metadata.outputFormat).toBe('jpeg');
      expect(result.metadata.outputWidth).toBe(150);
      expect(result.metadata.outputHeight).toBe(100);
      expect(result.metadata.extension).toBe('jpg');
      expect(result.metadata.mimeType).toBe('image/jpeg');
    });

    it('optimize-only preserves format and dimensions, strips metadata by default, keeps when keepMetadata is true', async () => {
      const inputWithExif = await sharp({
        create: {
          width: 180,
          height: 120,
          channels: 3,
          background: { r: 200, g: 100, b: 50 },
        },
      })
        .withExif({
          IFD0: {
            Artist: 'Sharp Tools Test',
            Copyright: 'Copyright 2026',
          },
        })
        .jpeg({ quality: 92 })
        .toBuffer();

      const beforeMeta = await sharp(inputWithExif).metadata();
      expect(beforeMeta.exif).toBeDefined();

      const strippedResult = await processImage(inputWithExif, {
        mode: 'optimize-only',
        format: 'webp',
        resolution: { width: 50, height: 50 },
        quality: 75,
      });

      expect(strippedResult.metadata.outputFormat).toBe('jpeg');
      expect(strippedResult.metadata.outputWidth).toBe(180);
      expect(strippedResult.metadata.outputHeight).toBe(120);
      const strippedMeta = await sharp(strippedResult.buffer).metadata();
      expect(strippedMeta.exif).toBeUndefined();

      const keptResult = await processImage(inputWithExif, {
        mode: 'optimize-only',
        quality: 75,
        manipulations: { keepMetadata: true },
      });

      expect(keptResult.metadata.outputFormat).toBe('jpeg');
      expect(keptResult.metadata.outputWidth).toBe(180);
      expect(keptResult.metadata.outputHeight).toBe(120);
      const keptMeta = await sharp(keptResult.buffer).metadata();
      expect(keptMeta.exif).toBeDefined();
    });
  });

  describe('resolution presets, processing presets, sizing, and fit modes', () => {
    it('supports all 8 resolution presets with exact target dimensions', async () => {
      const expectedPresets: Record<ResolutionPresetName, [number, number]> = {
        '224x224': [224, 224],
        'avatar-128': [128, 128],
        '480p': [854, 480],
        '720p': [1280, 720],
        '1080p': [1920, 1080],
        '1440p': [2560, 1440],
        '4K': [3840, 2160],
        'banner-1280': [1280, 720],
      };

      const source = await makeImage(640, 360, 'png');
      const presetNames = Object.keys(RESOLUTION_PRESETS) as ResolutionPresetName[];
      expect(presetNames.sort()).toEqual(Object.keys(expectedPresets).sort());

      for (const name of presetNames) {
        const [expectedWidth, expectedHeight] = expectedPresets[name];
        expect(RESOLUTION_PRESETS[name].width).toBe(expectedWidth);
        expect(RESOLUTION_PRESETS[name].height).toBe(expectedHeight);
      }

      // Run actual image encodes for representative presets up to 1080p, plus 1440p, 4K, banner-1280
      for (const name of presetNames) {
        const [expectedWidth, expectedHeight] = expectedPresets[name];
        const result = await processImage(source, {
          mode: 'resize-only',
          resolution: { preset: name, fit: 'cover' },
        });
        expect(result.metadata.outputWidth).toBe(expectedWidth);
        expect(result.metadata.outputHeight).toBe(expectedHeight);
      }
    });

    it('supports core processing presets', async () => {
      const source = await makeImage(400, 300, 'png');
      const names = [
        'thumb-224',
        'resize-224-only',
        'convert-webp',
        'convert-avif',
        'optimize-web',
      ] as const;

      for (const name of names) {
        expect(PROCESSING_PRESETS[name]).toBeDefined();
        const opts = applyProcessingPreset(name);
        const result = await processImage(source, opts);

        if (name === 'thumb-224') {
          expect(result.metadata.outputFormat).toBe('webp');
          expect(result.metadata.outputWidth).toBe(224);
          expect(result.metadata.outputHeight).toBe(224);
        } else if (name === 'resize-224-only') {
          expect(result.metadata.outputFormat).toBe('png');
          expect(result.metadata.outputWidth).toBe(224);
          expect(result.metadata.outputHeight).toBe(224);
        } else if (name === 'convert-webp') {
          expect(result.metadata.outputFormat).toBe('webp');
          expect(result.metadata.outputWidth).toBe(400);
          expect(result.metadata.outputHeight).toBe(300);
        } else if (name === 'convert-avif') {
          expect(result.metadata.outputFormat).toBe('avif');
          expect(result.metadata.outputWidth).toBe(400);
          expect(result.metadata.outputHeight).toBe(300);
        } else if (name === 'optimize-web') {
          expect(result.metadata.outputFormat).toBe('png');
          expect(result.metadata.outputWidth).toBe(400);
          expect(result.metadata.outputHeight).toBe(300);
        }
      }
    });

    it('handles custom WxH, width-only, height-only, scale 50%, and default 224x224 cover', async () => {
      const source = await makeImage(400, 200, 'png');

      const sizeResult = await processImage(source, {
        mode: 'resize-only',
        resolution: { size: '800x600', fit: 'cover' },
      });
      expect(sizeResult.metadata.outputWidth).toBe(800);
      expect(sizeResult.metadata.outputHeight).toBe(600);

      const widthOnly = await processImage(source, {
        mode: 'resize-only',
        resolution: { width: 200 },
      });
      expect(widthOnly.metadata.outputWidth).toBe(200);
      expect(widthOnly.metadata.outputHeight).toBe(100);

      const heightOnly = await processImage(source, {
        mode: 'resize-only',
        resolution: { height: 100 },
      });
      expect(heightOnly.metadata.outputWidth).toBe(200);
      expect(heightOnly.metadata.outputHeight).toBe(100);

      const scaled = await processImage(source, {
        mode: 'resize-only',
        resolution: { scale: 50 },
      });
      expect(scaled.metadata.outputWidth).toBe(200);
      expect(scaled.metadata.outputHeight).toBe(100);

      const defaultRes = await processImage(source, {
        mode: 'resize-only',
      });
      expect(defaultRes.metadata.outputWidth).toBe(224);
      expect(defaultRes.metadata.outputHeight).toBe(224);
    });

    it('handles all fit modes (cover, contain with background, inside, outside, fill) and withoutEnlargement', async () => {
      const wide = await makeImage(400, 200, 'png', { r: 255, g: 0, b: 0, alpha: 1 });
      const fits: FitMode[] = ['cover', 'contain', 'inside', 'outside', 'fill'];

      for (const fit of fits) {
        const result = await processImage(wide, {
          mode: 'resize-only',
          resolution: {
            width: 200,
            height: 200,
            fit,
            ...(fit === 'contain' ? { background: '#00ff00' } : {}),
          },
        });

        if (fit === 'cover' || fit === 'contain' || fit === 'fill') {
          expect(result.metadata.outputWidth).toBe(200);
          expect(result.metadata.outputHeight).toBe(200);
        } else if (fit === 'inside') {
          expect(result.metadata.outputWidth).toBe(200);
          expect(result.metadata.outputHeight).toBe(100);
        } else if (fit === 'outside') {
          expect(result.metadata.outputWidth).toBe(400);
          expect(result.metadata.outputHeight).toBe(200);
        }

        if (fit === 'contain') {
          const { data, info } = await sharp(result.buffer)
            .raw()
            .toBuffer({ resolveWithObject: true });
          // Top-left corner pixel (0,0) should match the green contain background
          expect(info.channels).toBeGreaterThanOrEqual(3);
          expect(data[0]).toBeLessThan(15);
          expect(data[1]).toBeGreaterThan(240);
          expect(data[2]).toBeLessThan(15);
        }
      }

      const small = await makeImage(80, 60, 'png');
      const noEnlarge = await processImage(small, {
        mode: 'resize-only',
        resolution: { width: 400, height: 300, fit: 'inside', withoutEnlargement: true },
      });
      expect(noEnlarge.metadata.outputWidth).toBe(80);
      expect(noEnlarge.metadata.outputHeight).toBe(60);
    });
  });

  describe('manipulations and parameter validation', () => {
    it('applies grayscale, flip, flop, blur, and sharpen successfully', async () => {
      // Build a two-tone image (top-left red, bottom-right blue) so flip/flop change pixels deterministically
      const topLeft = Buffer.alloc(50 * 50 * 4);
      for (let y = 0; y < 50; y += 1) {
        for (let x = 0; x < 50; x += 1) {
          const idx = (y * 50 + x) * 4;
          const isTop = y < 25;
          const isLeft = x < 25;
          topLeft[idx] = isTop && isLeft ? 255 : 20;
          topLeft[idx + 1] = isTop ? 40 : 120;
          topLeft[idx + 2] = !isTop && !isLeft ? 255 : 30;
          topLeft[idx + 3] = 255;
        }
      }
      const source = await sharp(topLeft, { raw: { width: 50, height: 50, channels: 4 } })
        .png()
        .toBuffer();

      const gray = await processImage(source, {
        mode: 'convert-only',
        format: 'png',
        lossless: true,
        manipulations: { grayscale: true },
      });
      const grayRaw = await sharp(gray.buffer).raw().toBuffer({ resolveWithObject: true });
      const r = grayRaw.data[0] ?? 0;
      const g = grayRaw.data[1] ?? 0;
      const b = grayRaw.data[2] ?? 0;
      expect(Math.abs(r - g)).toBeLessThanOrEqual(2);
      expect(Math.abs(g - b)).toBeLessThanOrEqual(2);

      const flipped = await processImage(source, {
        mode: 'convert-only',
        format: 'png',
        lossless: true,
        manipulations: { flip: true },
      });
      const flipRaw = await sharp(flipped.buffer).raw().toBuffer({ resolveWithObject: true });
      // Top-left pixel after vertical flip comes from bottom-left (r=20, g=120, b=30)
      expect(flipRaw.data[0]).toBeLessThan(60);
      expect(flipRaw.data[1]).toBeGreaterThan(90);

      const flopped = await processImage(source, {
        mode: 'convert-only',
        format: 'png',
        lossless: true,
        manipulations: { flop: true },
      });
      const flopRaw = await sharp(flopped.buffer).raw().toBuffer({ resolveWithObject: true });
      // Top-left pixel after horizontal flop comes from top-right (r=20, g=40, b=30)
      expect(flopRaw.data[0]).toBeLessThan(60);
      expect(flopRaw.data[1]).toBeLessThan(70);

      const blurred = await processImage(source, {
        mode: 'convert-only',
        format: 'png',
        manipulations: { blur: 2.5 },
      });
      expect(blurred.metadata.outputWidth).toBe(50);
      expect(blurred.metadata.outputHeight).toBe(50);

      const sharpened = await processImage(source, {
        mode: 'convert-only',
        format: 'png',
        manipulations: { sharpen: 1.5 },
      });
      expect(sharpened.metadata.outputWidth).toBe(50);
      expect(sharpened.metadata.outputHeight).toBe(50);

      const sharpenBool = await processImage(source, {
        mode: 'convert-only',
        format: 'png',
        manipulations: { sharpen: true },
      });
      expect(sharpenBool.metadata.outputWidth).toBe(50);
    });

    it('rejects invalid blur and quality values with ValidationError', async () => {
      const source = await makeImage(32, 32, 'png');

      await expect(
        processImage(source, { mode: 'optimize-only', manipulations: { blur: 0.1 } }),
      ).rejects.toThrow(ValidationError);
      await expect(
        processImage(source, { mode: 'optimize-only', manipulations: { blur: 1001 } }),
      ).rejects.toThrow(ValidationError);
      await expect(
        processImage(source, { mode: 'optimize-only', manipulations: { blur: -1 } }),
      ).rejects.toThrow(ValidationError);

      await expect(processImage(source, { mode: 'optimize-only', quality: 0 })).rejects.toThrow(
        ValidationError,
      );
      await expect(processImage(source, { mode: 'optimize-only', quality: 101 })).rejects.toThrow(
        ValidationError,
      );
      await expect(
        processImage(source, { mode: 'optimize-only', quality: Number.NaN }),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('security and limits', () => {
    it('rejects fake magic bytes (text/HTML pretending to be PNG) with UnsupportedMediaError', async () => {
      const fakePng = Buffer.from('<html><body>not a real png image</body></html>', 'utf8');
      await expect(processImage(fakePng, { mode: 'optimize-only' })).rejects.toThrow(
        UnsupportedMediaError,
      );
    });

    it('rejects empty buffer with ValidationError', async () => {
      await expect(processImage(Buffer.alloc(0), { mode: 'optimize-only' })).rejects.toThrow(
        ValidationError,
      );
    });

    it('rejects oversized maxDimension and maxFileSizeBytes limits', async () => {
      const source = await makeImage(200, 150, 'png');

      await expect(
        processImage(source, { mode: 'optimize-only' }, { maxDimension: 100 }),
      ).rejects.toThrow(ValidationError);

      await expect(
        processImage(source, { mode: 'optimize-only' }, { maxFileSizeBytes: 10 }),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('processBatch resilience', () => {
    it('isolates corrupt files so valid files still succeed with accurate summary', async () => {
      const validA = await makeImage(120, 80, 'png');
      const validB = await makeImage(100, 100, 'jpeg');
      const corrupt = Buffer.from('this-is-corrupt-data-not-an-image', 'utf8');

      const result = await processBatch(
        [
          { id: '1', filename: 'a.png', buffer: validA },
          { id: '2', filename: 'broken.png', buffer: corrupt },
          { id: '3', filename: 'b.jpg', buffer: validB },
        ],
        {
          mode: 'resize-convert',
          resolution: { width: 64, height: 64, fit: 'cover' },
          format: 'webp',
          quality: 80,
        },
        { concurrency: 2 },
      );

      expect(result.summary.total).toBe(3);
      expect(result.summary.succeeded).toBe(2);
      expect(result.summary.failed).toBe(1);
      expect(result.summary.totalInputBytes).toBe(validA.length + validB.length);
      expect(result.summary.totalOutputBytes).toBeGreaterThan(0);
      expect(result.items).toHaveLength(3);
      expect(result.items[0]?.status).toBe('success');
      expect(result.items[0]?.outputFilename).toBe('a.webp');
      expect(result.items[1]?.status).toBe('error');
      expect(result.items[1]?.error?.code).toBe('UNSUPPORTED_MEDIA_TYPE');
      expect(result.items[2]?.status).toBe('success');
      expect(result.items[2]?.outputFilename).toBe('b.webp');
    });
  });
});
