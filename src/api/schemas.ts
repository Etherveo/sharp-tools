import { z } from 'zod';
import {
  applyProcessingPreset,
  SUPPORTED_FITS,
  SUPPORTED_FORMATS,
  SUPPORTED_MODES,
  SUPPORTED_POSITIONS,
} from '../core/presets.js';
import type {
  FitMode,
  ManipulationOptions,
  OutputFormat,
  PositionMode,
  ProcessImageOptions,
  ProcessingMode,
  ResolutionOptions,
} from '../core/types.js';
import { ValidationError } from '../utils/errors.js';

const TRUE_STRINGS = new Set(['true', '1', 'yes', 'on']);
const FALSE_STRINGS = new Set(['false', '0', 'no', 'off']);

const booleanish = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === '') {
      return undefined;
    }
    if (TRUE_STRINGS.has(trimmed)) {
      return true;
    }
    if (FALSE_STRINGS.has(trimmed)) {
      return false;
    }
  }
  return value;
}, z.boolean().optional());

const optionalString = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return value;
}, z.string().min(1).optional());

function optionalNumber(min: number, max: number, integer = false) {
  const base = integer ? z.number().int().min(min).max(max) : z.number().min(min).max(max);
  return z.preprocess((value) => {
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value === 'number') {
      return value;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') {
        return undefined;
      }
      const parsed = Number(trimmed);
      return Number.isNaN(parsed) ? value : parsed;
    }
    return value;
  }, base.optional());
}

const optionalSharpen = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === '') {
      return undefined;
    }
    if (TRUE_STRINGS.has(trimmed)) {
      return true;
    }
    if (FALSE_STRINGS.has(trimmed)) {
      return false;
    }
    const parsed = Number(trimmed);
    return Number.isNaN(parsed) ? value : parsed;
  }
  return value;
}, z.union([z.boolean(), z.number().min(0).max(10000)]).optional());

const modeEnum = z.enum(SUPPORTED_MODES as [ProcessingMode, ...ProcessingMode[]]);
const formatEnum = z.enum([
  'original',
  ...SUPPORTED_FORMATS,
] as [OutputFormat, ...OutputFormat[]]);
const fitEnum = z.enum(SUPPORTED_FITS as [FitMode, ...FitMode[]]);
const positionEnum = z.enum(SUPPORTED_POSITIONS as [PositionMode, ...PositionMode[]]);

const optionalEnum = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => {
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed === '' ? undefined : trimmed;
    }
    return value;
  }, schema.optional());

export const baseProcessFieldsObject = {
  mode: optionalEnum(modeEnum),
  processingPreset: optionalString,
  preset: optionalString,
  size: optionalString,
  width: optionalNumber(1, 65_536, true),
  height: optionalNumber(1, 65_536, true),
  scale: optionalNumber(1, 1000, false),
  fit: optionalEnum(fitEnum),
  position: optionalEnum(positionEnum),
  background: optionalString,
  withoutEnlargement: booleanish,
  format: optionalEnum(formatEnum),
  quality: optionalNumber(1, 100, true),
  lossless: booleanish,
  effort: optionalNumber(0, 10, true),
  grayscale: booleanish,
  blur: optionalNumber(0, 1000, false),
  sharpen: optionalSharpen,
  flip: booleanish,
  flop: booleanish,
  keepMetadata: booleanish,
  stripMetadata: booleanish,
  autoRotate: booleanish,
  suffix: optionalString,
};

export const processFieldsSchema = z.object({
  ...baseProcessFieldsObject,
  responseType: optionalEnum(z.enum(['binary', 'json'])).transform(
    (val): 'binary' | 'json' => val ?? 'binary',
  ),
});

export type ProcessFieldsInput = z.infer<typeof processFieldsSchema>;

export const batchFieldsSchema = z.object({
  ...baseProcessFieldsObject,
  concurrency: optionalNumber(1, 64, true),
  responseType: optionalEnum(z.enum(['zip', 'json'])).transform(
    (val): 'zip' | 'json' => val ?? 'zip',
  ),
});

export type BatchFieldsInput = z.infer<typeof batchFieldsSchema>;

export const transformQuerySchema = z
  .object({
    ...baseProcessFieldsObject,
    src: optionalString,
    url: optionalString,
  })
  .superRefine((data, ctx) => {
    const hasSrc = data.src !== undefined;
    const hasUrl = data.url !== undefined;
    if (hasSrc === hasUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide exactly one of "src" (local relative path) or "url" (remote image URL).',
        path: hasSrc ? ['url'] : ['src'],
      });
    }
  });

export type TransformQueryInput = z.infer<typeof transformQuerySchema>;

export const driveInspectQuerySchema = z.object({
  url: z.string().trim().min(1, 'Query parameter "url" is required.'),
  recursive: booleanish,
  outputFolderName: optionalString,
});

export type DriveInspectQueryInput = z.infer<typeof driveInspectQuerySchema>;

export const driveProcessQuerySchema = z.object({
  wait: booleanish,
});

export type DriveProcessQueryInput = z.infer<typeof driveProcessQuerySchema>;

export const driveProcessBodySchema = z.object({
  driveUrl: z.string().trim().min(1, 'Field "driveUrl" is required.'),
  outputDriveUrl: optionalString,
  outputFolderName: optionalString,
  inPlace: booleanish,
  outputTarget: optionalEnum(z.enum(['drive', 'local', 'zip'])).transform(
    (val): 'drive' | 'local' | 'zip' => val ?? 'drive',
  ),
  localOutputDir: optionalString,
  ...baseProcessFieldsObject,
  recursive: booleanish,
  skipExisting: booleanish,
  overwrite: booleanish,
  dryRun: booleanish,
  concurrency: optionalNumber(1, 32, true),
});

export type DriveProcessBodyInput = z.infer<typeof driveProcessBodySchema>;

export type ProcessOptionFields = {
  mode?: ProcessingMode;
  processingPreset?: string;
  preset?: string;
  size?: string;
  width?: number;
  height?: number;
  scale?: number;
  fit?: FitMode;
  position?: PositionMode;
  background?: string;
  withoutEnlargement?: boolean;
  format?: OutputFormat;
  quality?: number;
  lossless?: boolean;
  effort?: number;
  grayscale?: boolean;
  blur?: number;
  sharpen?: boolean | number;
  flip?: boolean;
  flop?: boolean;
  keepMetadata?: boolean;
  stripMetadata?: boolean;
  autoRotate?: boolean;
};

export function toProcessImageOptions(parsed: ProcessOptionFields): ProcessImageOptions {
  if (parsed.blur !== undefined && parsed.blur > 0 && parsed.blur < 0.3) {
    throw new ValidationError('Blur sigma must be 0 or between 0.3 and 1000.');
  }

  const resolution: ResolutionOptions = {};
  if (parsed.preset !== undefined) resolution.preset = parsed.preset;
  if (parsed.size !== undefined) resolution.size = parsed.size;
  if (parsed.width !== undefined) resolution.width = parsed.width;
  if (parsed.height !== undefined) resolution.height = parsed.height;
  if (parsed.scale !== undefined) resolution.scale = parsed.scale;
  if (parsed.fit !== undefined) resolution.fit = parsed.fit;
  if (parsed.position !== undefined) resolution.position = parsed.position;
  if (parsed.background !== undefined) resolution.background = parsed.background;
  if (parsed.withoutEnlargement !== undefined) {
    resolution.withoutEnlargement = parsed.withoutEnlargement;
  }

  const manipulations: ManipulationOptions = {};
  if (parsed.autoRotate !== undefined) manipulations.autoRotate = parsed.autoRotate;
  if (parsed.grayscale !== undefined) manipulations.grayscale = parsed.grayscale;
  if (parsed.blur !== undefined) manipulations.blur = parsed.blur;
  if (parsed.sharpen !== undefined) manipulations.sharpen = parsed.sharpen;
  if (parsed.flip !== undefined) manipulations.flip = parsed.flip;
  if (parsed.flop !== undefined) manipulations.flop = parsed.flop;

  if (parsed.keepMetadata !== undefined) {
    manipulations.keepMetadata = parsed.keepMetadata;
    manipulations.stripMetadata = !parsed.keepMetadata;
  } else if (parsed.stripMetadata !== undefined) {
    manipulations.stripMetadata = parsed.stripMetadata;
    manipulations.keepMetadata = !parsed.stripMetadata;
  }

  const hasResolution = Object.keys(resolution).length > 0;
  const hasManipulations = Object.keys(manipulations).length > 0;

  if (parsed.processingPreset !== undefined) {
    const overrides: Partial<ProcessImageOptions> = {};
    if (parsed.mode !== undefined) overrides.mode = parsed.mode;
    if (parsed.format !== undefined) overrides.format = parsed.format;
    if (parsed.quality !== undefined) overrides.quality = parsed.quality;
    if (parsed.lossless !== undefined) overrides.lossless = parsed.lossless;
    if (parsed.effort !== undefined) overrides.effort = parsed.effort;
    if (hasResolution) overrides.resolution = resolution;
    if (hasManipulations) overrides.manipulations = manipulations;
    return applyProcessingPreset(parsed.processingPreset, overrides);
  }

  const options: ProcessImageOptions = {
    mode: parsed.mode ?? 'resize-convert',
  };
  if (hasResolution) options.resolution = resolution;
  if (parsed.format !== undefined) options.format = parsed.format;
  if (parsed.quality !== undefined) options.quality = parsed.quality;
  if (parsed.lossless !== undefined) options.lossless = parsed.lossless;
  if (parsed.effort !== undefined) options.effort = parsed.effort;
  if (hasManipulations) options.manipulations = manipulations;

  return options;
}
