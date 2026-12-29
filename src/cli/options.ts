import path from 'node:path';
import type { Command } from 'commander';
import {
  PROCESSING_PRESETS,
  SUPPORTED_FITS,
  SUPPORTED_FORMATS,
  SUPPORTED_MODES,
  SUPPORTED_POSITIONS,
  applyProcessingPreset,
  parseSizeString,
  resolveResolutionPreset,
} from '../core/presets.js';
import type {
  FitMode,
  ImageFormat,
  ManipulationOptions,
  OutputFormat,
  PositionMode,
  ProcessImageOptions,
  ProcessingMode,
  ResolutionOptions,
} from '../core/types.js';
import { ValidationError } from '../utils/errors.js';
import { EXT_TO_FORMAT, type SupportedFormat } from '../utils/mime.js';

export interface ProcessingCliFlags {
  mode?: string;
  preset?: string;
  size?: string;
  width?: string | number;
  height?: string | number;
  scale?: string | number;
  fit?: string;
  position?: string;
  background?: string;
  withoutEnlargement?: boolean;
  format?: string;
  quality?: string | number;
  lossless?: boolean;
  effort?: string | number;
  grayscale?: boolean;
  blur?: string | number;
  sharpen?: boolean | string | number;
  flip?: boolean;
  flop?: boolean;
  keepMetadata?: boolean;
  autoRotate?: boolean;
}

const MODE_SET = new Set<string>(SUPPORTED_MODES);
const FORMAT_SET = new Set<string>(['original', ...SUPPORTED_FORMATS]);
const FIT_SET = new Set<string>(SUPPORTED_FITS);
const POSITION_SET = new Set<string>(SUPPORTED_POSITIONS);
const PROCESSING_PRESET_NAMES = new Set<string>(
  Object.keys(PROCESSING_PRESETS).map((name) => name.toLowerCase()),
);

export function attachProcessingOptions(cmd: Command): Command {
  return cmd
    .option(
      '--mode <mode>',
      `Mode proses: ${SUPPORTED_MODES.join(' | ')} (default: resize-convert atau dari preset)`,
    )
    .option('--preset <name>', 'Nama preset resolusi atau preset pemrosesan')
    .option('--size <WxH>', 'Ukuran target atau preset (contoh: 800x600, 1080p, 720p, 4K, 224x224)')
    .option('--width <number>', 'Lebar target dalam piksel')
    .option('--height <number>', 'Tinggi target dalam piksel')
    .option('--scale <percent>', 'Skala persentase dari dimensi asli (1-1000)')
    .option('--fit <fit>', `Strategi resize: ${SUPPORTED_FITS.join(' | ')}`)
    .option('--position <position>', `Posisi crop/anchor: ${SUPPORTED_POSITIONS.join(' | ')}`)
    .option('--background <color>', 'Warna latar untuk mode fit contain (contoh: #000000)')
    .option('--without-enlargement', 'Jangan perbesar gambar yang lebih kecil dari target')
    .option('--format <format>', `Format output: original | ${SUPPORTED_FORMATS.join(' | ')}`)
    .option('--quality <number>', 'Kualitas output (1-100)')
    .option('--lossless', 'Gunakan kompresi lossless bila didukung format')
    .option('--effort <number>', 'Tingkat effort encoder (0-10 sesuai format)')
    .option('--grayscale', 'Konversi gambar ke grayscale')
    .option('--blur <sigma>', 'Sigma Gaussian blur (0.3-1000)')
    .option('--sharpen [sigma]', 'Tajamkan gambar dengan sigma opsional')
    .option('--flip', 'Balik gambar secara vertikal')
    .option('--flop', 'Balik gambar secara horizontal')
    .option('--keep-metadata', 'Pertahankan metadata EXIF/ICC')
    .option('--no-auto-rotate', 'Nonaktifkan rotasi otomatis berbasis EXIF');
}

export function parsePositiveInt(value: string | number, label: string): number {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (raw === '') {
    throw new ValidationError(`Nilai ${label} tidak boleh kosong.`);
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1) {
    throw new ValidationError(`Nilai ${label} harus berupa bilangan bulat positif, diterima "${String(value)}".`);
  }
  return num;
}

function parseBoundedNumber(
  value: string | number,
  label: string,
  min: number,
  max: number,
  integerOnly = false,
): number {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (raw === '') {
    throw new ValidationError(`Nilai ${label} tidak boleh kosong.`);
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new ValidationError(`Nilai ${label} harus berupa angka valid, diterima "${String(value)}".`);
  }
  if (integerOnly && !Number.isInteger(num)) {
    throw new ValidationError(`Nilai ${label} harus berupa bilangan bulat, diterima "${String(value)}".`);
  }
  if (num < min || num > max) {
    throw new ValidationError(`Nilai ${label} harus di antara ${min} sampai ${max}, diterima ${num}.`);
  }
  return num;
}

function validateMode(rawMode: string): ProcessingMode {
  const normalized = rawMode.trim().toLowerCase();
  if (!MODE_SET.has(normalized)) {
    throw new ValidationError(
      `Mode "${rawMode}" tidak valid. Pilihan yang didukung: ${SUPPORTED_MODES.join(', ')}.`,
    );
  }
  return normalized as ProcessingMode;
}

function validateFormat(rawFormat: string): OutputFormat {
  const normalized = rawFormat.trim().toLowerCase();
  const alias = normalized === 'jpg' ? 'jpeg' : normalized === 'tif' ? 'tiff' : normalized;
  if (!FORMAT_SET.has(alias)) {
    throw new ValidationError(
      `Format "${rawFormat}" tidak valid. Pilihan yang didukung: original, ${SUPPORTED_FORMATS.join(', ')}.`,
    );
  }
  return alias as OutputFormat;
}

function validateFit(rawFit: string): FitMode {
  const normalized = rawFit.trim().toLowerCase();
  if (!FIT_SET.has(normalized)) {
    throw new ValidationError(
      `Nilai fit "${rawFit}" tidak valid. Pilihan yang didukung: ${SUPPORTED_FITS.join(', ')}.`,
    );
  }
  return normalized as FitMode;
}

function validatePosition(rawPosition: string): PositionMode {
  const normalized = rawPosition.trim().toLowerCase();
  if (!POSITION_SET.has(normalized)) {
    throw new ValidationError(
      `Nilai position "${rawPosition}" tidak valid. Pilihan yang didukung: ${SUPPORTED_POSITIONS.join(', ')}.`,
    );
  }
  return normalized as PositionMode;
}

export function buildProcessOptionsFromFlags(flags: ProcessingCliFlags): ProcessImageOptions {
  const resolution: ResolutionOptions = {};
  let hasResolution = false;

  const presetRaw = flags.preset?.trim();
  const isProcessingPreset =
    presetRaw !== undefined &&
    presetRaw.length > 0 &&
    PROCESSING_PRESET_NAMES.has(presetRaw.toLowerCase());

  if (presetRaw !== undefined && presetRaw.length > 0 && !isProcessingPreset) {
    const resolvedRes = resolveResolutionPreset(presetRaw);
    if (!resolvedRes) {
      throw new ValidationError(
        `Preset "${presetRaw}" tidak ditemukan. Jalankan "imgtool preset list" untuk melihat daftar preset.`,
      );
    }
    resolution.preset = resolvedRes.name;
    hasResolution = true;
  }

  if (flags.size !== undefined) {
    const trimmedSize = flags.size.trim();
    // Validate syntax or preset name immediately so CLI fails cleanly.
    parseSizeString(trimmedSize);
    resolution.size = trimmedSize;
    hasResolution = true;
  }

  if (flags.width !== undefined) {
    resolution.width = parsePositiveInt(flags.width, 'width');
    hasResolution = true;
  }

  if (flags.height !== undefined) {
    resolution.height = parsePositiveInt(flags.height, 'height');
    hasResolution = true;
  }

  if (flags.scale !== undefined) {
    resolution.scale = parseBoundedNumber(flags.scale, 'scale', 1, 1000);
    hasResolution = true;
  }

  if (flags.fit !== undefined) {
    resolution.fit = validateFit(flags.fit);
    hasResolution = true;
  }

  if (flags.position !== undefined) {
    resolution.position = validatePosition(flags.position);
    hasResolution = true;
  }

  if (flags.background !== undefined) {
    const bg = flags.background.trim();
    if (bg.length === 0) {
      throw new ValidationError('Nilai background tidak boleh kosong.');
    }
    resolution.background = bg;
    hasResolution = true;
  }

  if (flags.withoutEnlargement === true) {
    resolution.withoutEnlargement = true;
    hasResolution = true;
  }

  const manipulations: ManipulationOptions = {};
  let hasManipulations = false;

  if (flags.grayscale === true) {
    manipulations.grayscale = true;
    hasManipulations = true;
  }

  if (flags.blur !== undefined) {
    manipulations.blur = parseBoundedNumber(flags.blur, 'blur', 0.3, 1000);
    hasManipulations = true;
  }

  if (flags.sharpen !== undefined) {
    if (flags.sharpen === true) {
      manipulations.sharpen = true;
      hasManipulations = true;
    } else if (flags.sharpen === false) {
      manipulations.sharpen = false;
      hasManipulations = true;
    } else {
      manipulations.sharpen = parseBoundedNumber(flags.sharpen, 'sharpen', 0.000001, 10000);
      hasManipulations = true;
    }
  }

  if (flags.flip === true) {
    manipulations.flip = true;
    hasManipulations = true;
  }

  if (flags.flop === true) {
    manipulations.flop = true;
    hasManipulations = true;
  }

  if (flags.keepMetadata === true) {
    manipulations.keepMetadata = true;
    manipulations.stripMetadata = false;
    hasManipulations = true;
  }

  if (flags.autoRotate === false) {
    manipulations.autoRotate = false;
    hasManipulations = true;
  }

  const overrides: Partial<ProcessImageOptions> = {};

  if (flags.mode !== undefined) {
    overrides.mode = validateMode(flags.mode);
  }

  if (flags.format !== undefined) {
    overrides.format = validateFormat(flags.format);
  }

  if (flags.quality !== undefined) {
    overrides.quality = parseBoundedNumber(flags.quality, 'quality', 1, 100, true);
  }

  if (flags.lossless === true) {
    overrides.lossless = true;
  }

  if (flags.effort !== undefined) {
    overrides.effort = parseBoundedNumber(flags.effort, 'effort', 0, 10, true);
  }

  if (hasResolution) {
    overrides.resolution = resolution;
  }

  if (hasManipulations) {
    overrides.manipulations = manipulations;
  }

  if (isProcessingPreset && presetRaw !== undefined) {
    return applyProcessingPreset(presetRaw, overrides);
  }

  const result: ProcessImageOptions = {
    mode: overrides.mode ?? 'resize-convert',
  };

  if (overrides.resolution !== undefined) {
    result.resolution = overrides.resolution;
  }
  if (overrides.format !== undefined) {
    result.format = overrides.format;
  }
  if (overrides.quality !== undefined) {
    result.quality = overrides.quality;
  }
  if (overrides.lossless !== undefined) {
    result.lossless = overrides.lossless;
  }
  if (overrides.effort !== undefined) {
    result.effort = overrides.effort;
  }
  if (overrides.manipulations !== undefined) {
    result.manipulations = overrides.manipulations;
  }

  return result;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) {
    return '0 B';
  }
  const sign = bytes < 0 ? '-' : '';
  const abs = Math.abs(bytes);
  if (abs < 1024) {
    return `${sign}${Math.round(abs)} B`;
  }
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = abs / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const unit = units[unitIndex] ?? 'TB';
  return `${sign}${value.toFixed(value >= 100 ? 1 : 2)} ${unit}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    return '0 ms';
  }
  if (ms < 1000) {
    return `${Math.round(ms)} ms`;
  }
  return `${(ms / 1000).toFixed(2)} detik`;
}

export function inferTargetFormat(
  inputPath: string,
  options: ProcessImageOptions,
  detectedFormat?: ImageFormat | null,
): SupportedFormat {
  if (options.mode === 'resize-only' || options.mode === 'optimize-only') {
    if (detectedFormat) {
      return detectedFormat;
    }
  } else if (options.format && options.format !== 'original') {
    return options.format;
  } else if (detectedFormat) {
    return detectedFormat;
  }

  const ext = path.extname(inputPath).toLowerCase().replace(/^\./, '');
  return EXT_TO_FORMAT[ext] ?? 'png';
}
