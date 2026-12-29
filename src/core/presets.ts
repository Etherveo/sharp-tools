import { ValidationError } from '../utils/errors.js';
import type {
  FitMode,
  ImageFormat,
  PositionMode,
  ProcessImageOptions,
  ProcessingMode,
  ProcessingPresetName,
  ResolutionOptions,
  ResolutionPresetName,
} from './types.js';

export interface ResolutionPresetDefinition {
  readonly name: ResolutionPresetName;
  readonly width: number;
  readonly height: number;
  readonly label: string;
}

export const RESOLUTION_PRESETS: Readonly<
  Record<ResolutionPresetName, ResolutionPresetDefinition>
> = Object.freeze({
  '244x244': Object.freeze({ name: '244x244', width: 244, height: 244, label: 'Square 244x244' }),
  'avatar-128': Object.freeze({
    name: 'avatar-128',
    width: 128,
    height: 128,
    label: 'Avatar 128x128',
  }),
  '480p': Object.freeze({ name: '480p', width: 854, height: 480, label: 'SD 480p (854x480)' }),
  '720p': Object.freeze({ name: '720p', width: 1280, height: 720, label: 'HD 720p (1280x720)' }),
  '1080p': Object.freeze({
    name: '1080p',
    width: 1920,
    height: 1080,
    label: 'Full HD 1080p (1920x1080)',
  }),
  '1440p': Object.freeze({
    name: '1440p',
    width: 2560,
    height: 1440,
    label: 'QHD 1440p (2560x1440)',
  }),
  '4K': Object.freeze({ name: '4K', width: 3840, height: 2160, label: 'UHD 4K (3840x2160)' }),
  'banner-1280': Object.freeze({
    name: 'banner-1280',
    width: 1280,
    height: 720,
    label: 'Banner 1280x720',
  }),
});

export interface ProcessingPresetDefinition {
  readonly name: ProcessingPresetName;
  readonly description: string;
  readonly options: ProcessImageOptions;
}

export const PROCESSING_PRESETS: Readonly<
  Record<ProcessingPresetName, ProcessingPresetDefinition>
> = Object.freeze({
  'thumb-244': Object.freeze({
    name: 'thumb-244',
    description: '244x244 cover thumbnail converted to WebP (q80)',
    options: Object.freeze({
      mode: 'resize-convert' as const,
      resolution: Object.freeze({ preset: '244x244', fit: 'cover' as const }),
      format: 'webp' as const,
      quality: 80,
      presetName: 'thumb-244' as const,
    }),
  }),
  'resize-244-only': Object.freeze({
    name: 'resize-244-only',
    description: '244x244 cover resize keeping original format',
    options: Object.freeze({
      mode: 'resize-only' as const,
      resolution: Object.freeze({ preset: '244x244', fit: 'cover' as const }),
      format: 'original' as const,
      presetName: 'resize-244-only' as const,
    }),
  }),
  'convert-webp': Object.freeze({
    name: 'convert-webp',
    description: 'Convert image to WebP (q80) without resizing',
    options: Object.freeze({
      mode: 'convert-only' as const,
      format: 'webp' as const,
      quality: 80,
      presetName: 'convert-webp' as const,
    }),
  }),
  'convert-avif': Object.freeze({
    name: 'convert-avif',
    description: 'Convert image to AVIF (q65) without resizing',
    options: Object.freeze({
      mode: 'convert-only' as const,
      format: 'avif' as const,
      quality: 65,
      presetName: 'convert-avif' as const,
    }),
  }),
  'optimize-web': Object.freeze({
    name: 'optimize-web',
    description: 'Optimize image in original format (q82) with metadata stripped',
    options: Object.freeze({
      mode: 'optimize-only' as const,
      format: 'original' as const,
      quality: 82,
      manipulations: Object.freeze({ stripMetadata: true }),
      presetName: 'optimize-web' as const,
    }),
  }),
  'avatar-128-webp': Object.freeze({
    name: 'avatar-128-webp',
    description: '128x128 cover avatar converted to WebP (q82)',
    options: Object.freeze({
      mode: 'resize-convert' as const,
      resolution: Object.freeze({ preset: 'avatar-128', fit: 'cover' as const }),
      format: 'webp' as const,
      quality: 82,
      presetName: 'avatar-128-webp' as const,
    }),
  }),
  'hd-720p-webp': Object.freeze({
    name: 'hd-720p-webp',
    description: 'Fit inside 1280x720 converted to WebP (q82)',
    options: Object.freeze({
      mode: 'resize-convert' as const,
      resolution: Object.freeze({ preset: '720p', fit: 'inside' as const }),
      format: 'webp' as const,
      quality: 82,
      presetName: 'hd-720p-webp' as const,
    }),
  }),
  'fullhd-1080p-jpeg': Object.freeze({
    name: 'fullhd-1080p-jpeg',
    description: 'Fit inside 1920x1080 converted to JPEG (q85)',
    options: Object.freeze({
      mode: 'resize-convert' as const,
      resolution: Object.freeze({ preset: '1080p', fit: 'inside' as const }),
      format: 'jpeg' as const,
      quality: 85,
      presetName: 'fullhd-1080p-jpeg' as const,
    }),
  }),
  'banner-1280-webp': Object.freeze({
    name: 'banner-1280-webp',
    description: '1280x720 cover banner converted to WebP (q82)',
    options: Object.freeze({
      mode: 'resize-convert' as const,
      resolution: Object.freeze({ preset: 'banner-1280', fit: 'cover' as const }),
      format: 'webp' as const,
      quality: 82,
      presetName: 'banner-1280-webp' as const,
    }),
  }),
});

export const SUPPORTED_MODES: readonly ProcessingMode[] = Object.freeze([
  'resize-only',
  'convert-only',
  'resize-convert',
  'optimize-only',
]);

export const SUPPORTED_FORMATS: readonly ImageFormat[] = Object.freeze([
  'jpeg',
  'png',
  'webp',
  'avif',
  'tiff',
  'gif',
]);

export const SUPPORTED_FITS: readonly FitMode[] = Object.freeze([
  'cover',
  'contain',
  'fill',
  'inside',
  'outside',
]);

export const SUPPORTED_POSITIONS: readonly PositionMode[] = Object.freeze([
  'center',
  'entropy',
  'attention',
]);

const RESOLUTION_PRESET_LOOKUP = new Map<string, ResolutionPresetDefinition>(
  Object.values(RESOLUTION_PRESETS).map((preset) => [preset.name.toLowerCase(), preset]),
);

const PROCESSING_PRESET_LOOKUP = new Map<string, ProcessingPresetDefinition>(
  Object.values(PROCESSING_PRESETS).map((preset) => [preset.name.toLowerCase(), preset]),
);

export function resolveResolutionPreset(name: string): ResolutionPresetDefinition | undefined {
  return RESOLUTION_PRESET_LOOKUP.get(name.trim().toLowerCase());
}

export function parseSizeString(size: string): { width?: number; height?: number } {
  const trimmed = size.trim();
  if (trimmed.length === 0) {
    throw new ValidationError('Size string cannot be empty');
  }

  const preset = resolveResolutionPreset(trimmed);
  if (preset) {
    return { width: preset.width, height: preset.height };
  }

  const match = /^(\d+)\s*[xX]\s*(\d+)$/.exec(trimmed);
  if (!match) {
    throw new ValidationError(`Invalid size string "${size}". Expected WxH or preset name.`);
  }

  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new ValidationError(`Size dimensions must be positive integers: "${size}"`);
  }

  return { width, height };
}

export interface EffectiveResolution {
  width?: number;
  height?: number;
  fit: FitMode;
  position: PositionMode;
  background?: string;
  withoutEnlargement: boolean;
  source: string;
}

function assertPositiveDimension(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 1) {
    throw new ValidationError(`${label} must be a positive number`);
  }
  return Math.max(1, Math.round(value));
}

export function resolveEffectiveResolution(
  resolution: ResolutionOptions | undefined,
  originalWidth: number,
  originalHeight: number,
): EffectiveResolution {
  const fit: FitMode = resolution?.fit ?? 'cover';
  const position: PositionMode = resolution?.position ?? 'center';
  const background = resolution?.background;
  const withoutEnlargement = resolution?.withoutEnlargement ?? false;

  if (resolution?.preset !== undefined && resolution.preset.trim().length > 0) {
    const preset = resolveResolutionPreset(resolution.preset);
    if (!preset) {
      throw new ValidationError(`Unknown resolution preset "${resolution.preset}"`);
    }
    return {
      width: preset.width,
      height: preset.height,
      fit,
      position,
      background,
      withoutEnlargement,
      source: `preset:${preset.name}`,
    };
  }

  if (resolution?.scale !== undefined) {
    const scale = resolution.scale;
    if (!Number.isFinite(scale) || scale < 1 || scale > 1000) {
      throw new ValidationError('Scale percentage must be between 1 and 1000');
    }
    const baseWidth = Math.max(1, originalWidth);
    const baseHeight = Math.max(1, originalHeight);
    return {
      width: Math.max(1, Math.round((baseWidth * scale) / 100)),
      height: Math.max(1, Math.round((baseHeight * scale) / 100)),
      fit,
      position,
      background,
      withoutEnlargement,
      source: `scale:${scale}%`,
    };
  }

  if (resolution?.size !== undefined && resolution.size.trim().length > 0) {
    const parsed = parseSizeString(resolution.size);
    return {
      width: parsed.width,
      height: parsed.height,
      fit,
      position,
      background,
      withoutEnlargement,
      source: `size:${resolution.size.trim()}`,
    };
  }

  if (resolution?.width !== undefined || resolution?.height !== undefined) {
    const width =
      resolution.width !== undefined
        ? assertPositiveDimension(resolution.width, 'width')
        : undefined;
    const height =
      resolution.height !== undefined
        ? assertPositiveDimension(resolution.height, 'height')
        : undefined;
    return {
      width,
      height,
      fit,
      position,
      background,
      withoutEnlargement,
      source: 'explicit',
    };
  }

  return {
    width: 244,
    height: 244,
    fit,
    position,
    background,
    withoutEnlargement,
    source: 'default:244x244',
  };
}

export function applyProcessingPreset(
  presetName: string,
  overrides?: Partial<ProcessImageOptions>,
): ProcessImageOptions {
  const preset = PROCESSING_PRESET_LOOKUP.get(presetName.trim().toLowerCase());
  if (!preset) {
    throw new ValidationError(`Unknown processing preset "${presetName}"`);
  }

  const base = preset.options;
  const mergedResolution =
    base.resolution || overrides?.resolution
      ? {
          ...base.resolution,
          ...overrides?.resolution,
        }
      : undefined;

  const mergedManipulations =
    base.manipulations || overrides?.manipulations
      ? {
          ...base.manipulations,
          ...overrides?.manipulations,
        }
      : undefined;

  return {
    ...base,
    ...overrides,
    presetName: preset.name,
    resolution: mergedResolution,
    manipulations: mergedManipulations,
  };
}

export function listPresetsSummary() {
  return {
    resolutionPresets: Object.values(RESOLUTION_PRESETS),
    processingPresets: Object.values(PROCESSING_PRESETS),
    modes: SUPPORTED_MODES,
    formats: SUPPORTED_FORMATS,
    fits: SUPPORTED_FITS,
    positions: SUPPORTED_POSITIONS,
  };
}
