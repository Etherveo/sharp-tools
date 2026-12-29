import { performance } from 'node:perf_hooks';
import sharp, {
  type Metadata,
  type OutputInfo,
  type ResizeOptions,
  type Sharp,
} from 'sharp';
import { config } from '../config/index.js';
import { runWithConcurrency, type ConcurrencyProgressInfo } from '../utils/concurrency.js';
import { isAppError, UnsupportedMediaError, ValidationError } from '../utils/errors.js';
import {
  buildOutputFilename,
  detectImageFromMagicBytes,
  FORMAT_TO_EXT,
  FORMAT_TO_MIME,
} from '../utils/mime.js';
import {
  resolveEffectiveResolution,
  SUPPORTED_FITS,
  SUPPORTED_FORMATS,
  SUPPORTED_MODES,
  SUPPORTED_POSITIONS,
} from './presets.js';
import type {
  BatchInputItem,
  BatchItemResult,
  BatchProcessResult,
  EngineLimits,
  ImageFormat,
  ProcessImageMetadata,
  ProcessImageOptions,
  ProcessImageResult,
} from './types.js';

const ALPHA_FORMATS = new Set<ImageFormat>(['png', 'webp', 'avif', 'tiff', 'gif']);
const EXIF_SWAP_ORIENTATIONS = new Set([5, 6, 7, 8]);
const MODE_SET = new Set<string>(SUPPORTED_MODES);
const FORMAT_SET = new Set<string>(SUPPORTED_FORMATS);
const FIT_SET = new Set<string>(SUPPORTED_FITS);
const POSITION_SET = new Set<string>(SUPPORTED_POSITIONS);

const DEFAULT_ENGINE_LIMITS: Readonly<EngineLimits> = Object.freeze({
  maxFileSizeBytes: config.maxFileSizeBytes,
  maxInputPixels: config.maxInputPixels,
  maxDimension: config.maxDimension,
});

export interface ProcessBatchOptions {
  concurrency?: number;
  limits?: Partial<EngineLimits>;
  suffix?: string;
  onProgress?: (info: ConcurrencyProgressInfo<BatchInputItem>) => void;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function resolveLimits(overrides?: Partial<EngineLimits>): EngineLimits {
  return {
    maxFileSizeBytes: overrides?.maxFileSizeBytes ?? DEFAULT_ENGINE_LIMITS.maxFileSizeBytes,
    maxInputPixels: overrides?.maxInputPixels ?? DEFAULT_ENGINE_LIMITS.maxInputPixels,
    maxDimension: overrides?.maxDimension ?? DEFAULT_ENGINE_LIMITS.maxDimension,
  };
}

function validateQuality(quality: number | undefined): number {
  if (quality === undefined) {
    return config.defaultQuality;
  }
  if (!Number.isFinite(quality) || quality < 1 || quality > 100) {
    throw new ValidationError(`Quality must be a number between 1 and 100, got ${String(quality)}`);
  }
  return Math.round(quality);
}

function validateEffort(effort: number | undefined): number {
  if (effort === undefined) {
    return config.defaultEffort;
  }
  if (!Number.isFinite(effort) || effort < 0 || effort > 10) {
    throw new ValidationError(`Effort must be a number between 0 and 10, got ${String(effort)}`);
  }
  return Math.round(effort);
}

function calculateSavedStats(inputBytes: number, outputBytes: number): {
  savedBytes: number;
  savedPercent: number;
} {
  const savedBytes = inputBytes - outputBytes;
  const savedPercent =
    inputBytes > 0 ? Number(((savedBytes / inputBytes) * 100).toFixed(2)) : 0;
  return { savedBytes, savedPercent };
}

function toValidationError(prefix: string, err: unknown): ValidationError {
  const message = err instanceof Error ? err.message : String(err);
  return new ValidationError(`${prefix}: ${message}`);
}

function applyFormatEncoding(
  pipeline: Sharp,
  outputFormat: ImageFormat,
  options: ProcessImageOptions,
  quality: number,
  effort: number,
): Sharp {
  const isLossless = options.lossless === true;

  switch (outputFormat) {
    case 'jpeg':
      return pipeline.jpeg({
        quality,
        mozjpeg: true,
      });

    case 'png': {
      // In Sharp, passing `effort` forces `palette: true`, so keep lossless PNG free of palette options.
      if (isLossless) {
        return pipeline.png({
          compressionLevel: 9,
          adaptiveFiltering: true,
          palette: false,
        });
      }
      return pipeline.png({
        compressionLevel: 9,
        adaptiveFiltering: true,
        palette: true,
        quality,
        effort: clampInt(effort, 1, 10),
      });
    }

    case 'webp':
      return pipeline.webp({
        quality,
        lossless: isLossless,
        effort: clampInt(effort, 0, 6),
      });

    case 'avif':
      return pipeline.avif({
        quality,
        lossless: isLossless,
        effort: clampInt(effort, 0, 9),
      });

    case 'tiff':
      if (isLossless) {
        return pipeline.tiff({
          compression: 'lzw',
        });
      }
      return pipeline.tiff({
        quality,
        compression: 'lzw',
      });

    case 'gif':
      return pipeline.gif({
        effort: clampInt(effort, 1, 10),
      });
  }
}

export function getSupportedFormats(): ImageFormat[] {
  const runtimeFormats = sharp.format;
  const supported: ImageFormat[] = [];

  for (const format of SUPPORTED_FORMATS) {
    if (format === 'avif') {
      const heif = runtimeFormats.heif;
      const supportsAvif =
        heif.output.buffer &&
        ((heif.output.alias?.includes('avif') ?? false) ||
          (heif.input.fileSuffix?.includes('.avif') ?? false));
      if (supportsAvif) {
        supported.push('avif');
      }
      continue;
    }

    if (runtimeFormats[format].output.buffer) {
      supported.push(format);
    }
  }

  return supported;
}

export async function processImage(
  input: Buffer,
  options: ProcessImageOptions,
  limits?: Partial<EngineLimits>,
): Promise<ProcessImageResult> {
  const startTime = performance.now();
  const effectiveLimits = resolveLimits(limits);

  if (!Buffer.isBuffer(input) || input.length === 0) {
    throw new ValidationError('Input image buffer must be non-empty');
  }

  if (input.length > effectiveLimits.maxFileSizeBytes) {
    throw new ValidationError(
      `Input file size (${input.length} bytes) exceeds limit (${effectiveLimits.maxFileSizeBytes} bytes)`,
    );
  }

  if (!MODE_SET.has(options.mode)) {
    throw new ValidationError(
      `Invalid processing mode "${String(options.mode)}". Supported modes: ${SUPPORTED_MODES.join(', ')}`,
    );
  }

  if (
    options.format !== undefined &&
    options.format !== 'original' &&
    !FORMAT_SET.has(options.format)
  ) {
    throw new ValidationError(
      `Invalid output format "${String(options.format)}". Supported formats: original, ${SUPPORTED_FORMATS.join(', ')}`,
    );
  }

  if (options.resolution?.fit !== undefined && !FIT_SET.has(options.resolution.fit)) {
    throw new ValidationError(
      `Invalid fit mode "${String(options.resolution.fit)}". Supported fits: ${SUPPORTED_FITS.join(', ')}`,
    );
  }

  if (
    options.resolution?.position !== undefined &&
    !POSITION_SET.has(options.resolution.position)
  ) {
    throw new ValidationError(
      `Invalid position "${String(options.resolution.position)}". Supported positions: ${SUPPORTED_POSITIONS.join(', ')}`,
    );
  }

  const quality = validateQuality(options.quality);
  const effort = validateEffort(options.effort);

  const detected = detectImageFromMagicBytes(input);
  if (!detected) {
    throw new UnsupportedMediaError('Unsupported or unrecognized image format');
  }

  let inputMeta: Metadata;
  try {
    inputMeta = await sharp(input, {
      limitInputPixels: effectiveLimits.maxInputPixels,
      failOn: 'error',
    }).metadata();
  } catch (err) {
    throw toValidationError('Failed to read image metadata', err);
  }

  const rawWidth = inputMeta.width;
  const rawHeight = inputMeta.height;
  if (rawWidth === undefined || rawHeight === undefined || rawWidth < 1 || rawHeight < 1) {
    throw new ValidationError('Image metadata is missing valid width or height');
  }

  if (
    rawWidth > effectiveLimits.maxDimension ||
    rawHeight > effectiveLimits.maxDimension
  ) {
    throw new ValidationError(
      `Image dimensions (${rawWidth}x${rawHeight}) exceed maximum dimension (${effectiveLimits.maxDimension})`,
    );
  }

  if (rawWidth * rawHeight > effectiveLimits.maxInputPixels) {
    throw new ValidationError(
      `Image pixel count (${rawWidth * rawHeight}) exceeds maximum input pixels (${effectiveLimits.maxInputPixels})`,
    );
  }

  const manipulations = options.manipulations;
  const autoRotate = manipulations?.autoRotate !== false;
  const shouldSwapDimensions =
    autoRotate &&
    inputMeta.orientation !== undefined &&
    EXIF_SWAP_ORIENTATIONS.has(inputMeta.orientation);

  const inputWidth = shouldSwapDimensions ? rawHeight : rawWidth;
  const inputHeight = shouldSwapDimensions ? rawWidth : rawHeight;

  let outputFormat: ImageFormat;
  let shouldResize = false;

  switch (options.mode) {
    case 'resize-only':
      outputFormat = detected.format;
      shouldResize = true;
      break;
    case 'convert-only':
      outputFormat =
        options.format !== undefined && options.format !== 'original'
          ? options.format
          : detected.format;
      shouldResize = false;
      break;
    case 'resize-convert':
      outputFormat =
        options.format !== undefined && options.format !== 'original'
          ? options.format
          : detected.format;
      shouldResize = true;
      break;
    case 'optimize-only':
      outputFormat = detected.format;
      shouldResize = false;
      break;
  }

  const supportedFormats = getSupportedFormats();
  if (!supportedFormats.includes(outputFormat)) {
    throw new UnsupportedMediaError(
      `Output format "${outputFormat}" is not supported by the Sharp runtime`,
    );
  }

  let pipeline = sharp(input, {
    limitInputPixels: effectiveLimits.maxInputPixels,
    failOn: 'error',
    animated: detected.format === 'gif',
  });

  if (autoRotate) {
    pipeline = pipeline.rotate();
  }

  if (shouldResize) {
    const effective = resolveEffectiveResolution(options.resolution, inputWidth, inputHeight);

    if (effective.width !== undefined && effective.width > effectiveLimits.maxDimension) {
      throw new ValidationError(
        `Target width (${effective.width}) exceeds maximum dimension (${effectiveLimits.maxDimension})`,
      );
    }
    if (effective.height !== undefined && effective.height > effectiveLimits.maxDimension) {
      throw new ValidationError(
        `Target height (${effective.height}) exceeds maximum dimension (${effectiveLimits.maxDimension})`,
      );
    }

    const resizeOpts: ResizeOptions = {
      fit: effective.fit,
      position: effective.position,
      withoutEnlargement: effective.withoutEnlargement,
    };

    if (effective.width !== undefined) {
      resizeOpts.width = effective.width;
    }
    if (effective.height !== undefined) {
      resizeOpts.height = effective.height;
    }

    if (effective.fit === 'contain') {
      if (effective.background !== undefined && effective.background.trim().length > 0) {
        resizeOpts.background = effective.background.trim();
      } else {
        resizeOpts.background = ALPHA_FORMATS.has(outputFormat)
          ? { r: 0, g: 0, b: 0, alpha: 0 }
          : '#000000';
      }
    }

    pipeline = pipeline.resize(resizeOpts);
  }

  if (manipulations?.flip === true) {
    pipeline = pipeline.flip();
  }

  if (manipulations?.flop === true) {
    pipeline = pipeline.flop();
  }

  if (manipulations?.grayscale === true) {
    pipeline = pipeline.grayscale();
  }

  if (manipulations?.blur !== undefined) {
    const sigma = manipulations.blur;
    if (!Number.isFinite(sigma) || sigma < 0) {
      throw new ValidationError(`Blur sigma must be a non-negative number, got ${String(sigma)}`);
    }
    if (sigma > 0) {
      if (sigma < 0.3 || sigma > 1000) {
        throw new ValidationError(`Blur sigma must be between 0.3 and 1000, got ${sigma}`);
      }
      pipeline = pipeline.blur(sigma);
    }
  }

  if (manipulations?.sharpen !== undefined && manipulations.sharpen !== false) {
    if (manipulations.sharpen === true) {
      pipeline = pipeline.sharpen();
    } else {
      const sigma = manipulations.sharpen;
      if (!Number.isFinite(sigma) || sigma < 0) {
        throw new ValidationError(
          `Sharpen sigma must be a non-negative number, got ${String(sigma)}`,
        );
      }
      if (sigma > 0) {
        if (sigma < 0.000001 || sigma > 10000) {
          throw new ValidationError(
            `Sharpen sigma must be between 0.000001 and 10000, got ${sigma}`,
          );
        }
        pipeline = pipeline.sharpen({ sigma });
      }
    }
  }

  if (manipulations?.keepMetadata === true || manipulations?.stripMetadata === false) {
    pipeline = pipeline.keepMetadata();
  }

  pipeline = applyFormatEncoding(pipeline, outputFormat, options, quality, effort);

  let data: Buffer;
  let info: OutputInfo;
  try {
    const encoded = await pipeline.toBuffer({ resolveWithObject: true });
    data = encoded.data;
    info = encoded.info;
  } catch (err) {
    throw toValidationError('Failed to process image', err);
  }

  const inputBytes = input.length;
  const outputBytes = data.length;
  const { savedBytes, savedPercent } = calculateSavedStats(inputBytes, outputBytes);
  const outputHeight = info.pageHeight ?? info.height;
  const durationMs = Math.max(0, Math.round(performance.now() - startTime));

  const metadata: ProcessImageMetadata = {
    mode: options.mode,
    inputFormat: detected.format,
    outputFormat,
    mimeType: FORMAT_TO_MIME[outputFormat],
    extension: FORMAT_TO_EXT[outputFormat],
    inputWidth,
    inputHeight,
    outputWidth: info.width,
    outputHeight,
    inputBytes,
    outputBytes,
    savedBytes,
    savedPercent,
    durationMs,
  };

  return {
    buffer: data,
    metadata,
  };
}

export async function processBatch(
  items: readonly BatchInputItem[],
  options: ProcessImageOptions,
  batchOpts?: ProcessBatchOptions,
): Promise<BatchProcessResult> {
  const startTime = performance.now();
  const concurrency = batchOpts?.concurrency ?? config.maxConcurrency;

  const { results, errors } = await runWithConcurrency(
    items,
    concurrency,
    async (item) => {
      const processed = await processImage(item.buffer, options, batchOpts?.limits);
      const outputFilename = buildOutputFilename(
        item.filename,
        processed.metadata.outputFormat,
        batchOpts?.suffix,
      );
      return {
        processed,
        outputFilename,
      };
    },
    batchOpts?.onProgress,
  );

  const orderedItems: Array<BatchItemResult | undefined> = new Array<BatchItemResult | undefined>(
    items.length,
  );

  let totalInputBytes = 0;
  let totalOutputBytes = 0;

  for (const entry of results) {
    totalInputBytes += entry.value.processed.metadata.inputBytes;
    totalOutputBytes += entry.value.processed.metadata.outputBytes;
    orderedItems[entry.index] = {
      id: entry.item.id,
      filename: entry.item.filename,
      status: 'success',
      outputFilename: entry.value.outputFilename,
      result: entry.value.processed,
    };
  }

  for (const entry of errors) {
    const errorInfo = isAppError(entry.error)
      ? { code: entry.error.code, message: entry.error.message }
      : {
          code: 'PROCESSING_ERROR',
          message: entry.error instanceof Error ? entry.error.message : String(entry.error),
        };
    orderedItems[entry.index] = {
      id: entry.item.id,
      filename: entry.item.filename,
      status: 'error',
      error: errorInfo,
    };
  }

  const finalItems = orderedItems.filter((item): item is BatchItemResult => item !== undefined);
  const { savedBytes, savedPercent } = calculateSavedStats(totalInputBytes, totalOutputBytes);
  const durationMs = Math.max(0, Math.round(performance.now() - startTime));

  return {
    items: finalItems,
    summary: {
      total: items.length,
      succeeded: results.length,
      failed: errors.length,
      totalInputBytes,
      totalOutputBytes,
      savedBytes,
      savedPercent,
      durationMs,
    },
  };
}
