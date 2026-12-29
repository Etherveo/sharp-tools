export type ProcessingMode = 'resize-only' | 'convert-only' | 'resize-convert' | 'optimize-only';

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'tiff' | 'gif';

export type OutputFormat = 'original' | ImageFormat;

export type FitMode = 'cover' | 'contain' | 'fill' | 'inside' | 'outside';

export type PositionMode = 'center' | 'entropy' | 'attention';

export type ResolutionPresetName =
  | '244x244'
  | 'avatar-128'
  | '480p'
  | '720p'
  | '1080p'
  | '1440p'
  | '4K'
  | 'banner-1280';

export type ProcessingPresetName =
  | 'thumb-244'
  | 'resize-244-only'
  | 'convert-webp'
  | 'convert-avif'
  | 'optimize-web'
  | 'avatar-128-webp'
  | 'hd-720p-webp'
  | 'fullhd-1080p-jpeg'
  | 'banner-1280-webp';

export interface ResolutionOptions {
  preset?: ResolutionPresetName | string;
  size?: string;
  width?: number;
  height?: number;
  scale?: number;
  fit?: FitMode;
  position?: PositionMode;
  background?: string;
  withoutEnlargement?: boolean;
}

export interface ManipulationOptions {
  autoRotate?: boolean;
  stripMetadata?: boolean;
  keepMetadata?: boolean;
  grayscale?: boolean;
  blur?: number;
  sharpen?: boolean | number;
  flip?: boolean;
  flop?: boolean;
}

export interface ProcessImageOptions {
  mode: ProcessingMode;
  resolution?: ResolutionOptions;
  format?: OutputFormat;
  quality?: number;
  lossless?: boolean;
  effort?: number;
  manipulations?: ManipulationOptions;
  presetName?: ProcessingPresetName;
}

export interface EngineLimits {
  maxFileSizeBytes: number;
  maxInputPixels: number;
  maxDimension: number;
}

export interface ProcessImageMetadata {
  mode: ProcessingMode;
  inputFormat: ImageFormat;
  outputFormat: ImageFormat;
  mimeType: string;
  extension: string;
  inputWidth: number;
  inputHeight: number;
  outputWidth: number;
  outputHeight: number;
  inputBytes: number;
  outputBytes: number;
  savedBytes: number;
  savedPercent: number;
  durationMs: number;
}

export interface ProcessImageResult {
  buffer: Buffer;
  metadata: ProcessImageMetadata;
}

export interface BatchInputItem {
  id: string;
  filename: string;
  buffer: Buffer;
}

export interface BatchItemResult {
  id: string;
  filename: string;
  status: 'success' | 'error';
  outputFilename?: string;
  result?: ProcessImageResult;
  error?: { code: string; message: string };
}

export interface BatchProcessResult {
  items: BatchItemResult[];
  summary: {
    total: number;
    succeeded: number;
    failed: number;
    totalInputBytes: number;
    totalOutputBytes: number;
    savedBytes: number;
    savedPercent: number;
    durationMs: number;
  };
}
