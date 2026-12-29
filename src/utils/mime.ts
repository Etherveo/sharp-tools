import path from 'node:path';

export type SupportedFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'tiff' | 'gif';

export interface DetectedImageType {
  format: SupportedFormat;
  mimeType: string;
  extension: string;
}

export const FORMAT_TO_MIME: Readonly<Record<SupportedFormat, string>> = Object.freeze({
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  tiff: 'image/tiff',
  gif: 'image/gif',
});

export const FORMAT_TO_EXT: Readonly<Record<SupportedFormat, string>> = Object.freeze({
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  tiff: 'tiff',
  gif: 'gif',
});

export const EXT_TO_FORMAT: Readonly<Record<string, SupportedFormat>> = Object.freeze({
  jpg: 'jpeg',
  jpeg: 'jpeg',
  jpe: 'jpeg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  tif: 'tiff',
  tiff: 'tiff',
  gif: 'gif',
});

export const SUPPORTED_IMAGE_MIME_TYPES: readonly string[] = Object.freeze([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/tiff',
  'image/gif',
]);

const AVIF_BRANDS = new Set(['avif', 'avis', 'mif1', 'msf1']);

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function makeDetected(format: SupportedFormat): DetectedImageType {
  return {
    format,
    mimeType: FORMAT_TO_MIME[format],
    extension: FORMAT_TO_EXT[format],
  };
}

export function detectImageFromMagicBytes(buffer: Buffer): DetectedImageType | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 3) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return makeDetected('jpeg');
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return makeDetected('png');
  }

  // WebP: RIFF at 0..3 and WEBP at 8..11
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return makeDetected('webp');
  }

  // GIF: GIF87a or GIF89a
  if (buffer.length >= 6) {
    const header = buffer.subarray(0, 6).toString('ascii');
    if (header === 'GIF87a' || header === 'GIF89a') {
      return makeDetected('gif');
    }
  }

  // TIFF: little-endian (49 49 2A 00) or big-endian (4D 4D 00 2A)
  if (buffer.length >= 4) {
    const isLittleEndian =
      buffer[0] === 0x49 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x2a &&
      buffer[3] === 0x00;
    const isBigEndian =
      buffer[0] === 0x4d &&
      buffer[1] === 0x4d &&
      buffer[2] === 0x00 &&
      buffer[3] === 0x2a;
    if (isLittleEndian || isBigEndian) {
      return makeDetected('tiff');
    }
  }

  // AVIF: ISOBMFF ftyp box at bytes 4..7 with matching major or compatible brand
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const majorBrand = buffer.subarray(8, 12).toString('ascii');
    if (AVIF_BRANDS.has(majorBrand)) {
      return makeDetected('avif');
    }
    const maxOffset = Math.min(buffer.length, 64);
    for (let offset = 16; offset + 4 <= maxOffset; offset += 4) {
      const brand = buffer.subarray(offset, offset + 4).toString('ascii');
      if (AVIF_BRANDS.has(brand)) {
        return makeDetected('avif');
      }
    }
  }

  return null;
}

export function isSupportedImageExtension(filenameOrExt: string): boolean {
  const trimmed = filenameOrExt.trim().toLowerCase();
  if (trimmed.length === 0) {
    return false;
  }
  const hasDot = trimmed.includes('.');
  const rawExt = hasDot ? path.extname(trimmed).slice(1) : trimmed;
  return Object.prototype.hasOwnProperty.call(EXT_TO_FORMAT, rawExt);
}

export function isSupportedImageMime(mimeType: string): boolean {
  const normalized = mimeType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return SUPPORTED_IMAGE_MIME_TYPES.includes(normalized);
}

export function sanitizeFilename(name: string): string {
  const normalizedSlashes = name.replace(/\\/g, '/');
  const base = path.posix.basename(normalizedSlashes);
  // Remove null bytes, ASCII control chars, and invalid filesystem characters
  let cleaned = '';
  for (let i = 0; i < base.length; i += 1) {
    const code = base.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      continue;
    }
    cleaned += base[i] ?? '';
  }
  cleaned = cleaned
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[. ]+|[. ]+$/g, '');

  if (cleaned.length === 0 || cleaned === '.' || cleaned === '..') {
    return 'image';
  }

  if (WINDOWS_RESERVED_NAMES.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }

  return cleaned;
}

export function buildOutputFilename(
  originalName: string,
  targetFormat: SupportedFormat,
  suffix?: string,
): string {
  const safeOriginal = sanitizeFilename(originalName);
  const parsed = path.posix.parse(safeOriginal);
  const stem = parsed.name.trim().length > 0 ? parsed.name.trim() : 'image';
  const ext = FORMAT_TO_EXT[targetFormat];

  let safeSuffix = '';
  if (suffix && suffix.trim().length > 0) {
    safeSuffix = sanitizeFilename(suffix);
  }

  return `${stem}${safeSuffix}.${ext}`;
}
