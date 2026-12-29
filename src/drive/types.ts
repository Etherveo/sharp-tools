import type { ProcessImageOptions } from '../core/types.js';

export type DriveLinkType = 'folder' | 'file' | 'unknown';

export interface ParsedDriveLink {
  id: string;
  hintType: DriveLinkType;
  rawInput: string;
}

export type DriveAuthMode = 'service-account' | 'oauth' | 'api-key' | 'none';

export interface DriveAuthStatus {
  mode: DriveAuthMode;
  canWrite: boolean;
  configured: boolean;
  detail: string;
}

export interface DriveAuthContext {
  mode: DriveAuthMode;
  canWrite: boolean;
  authClient: unknown;
  detail: string;
}

export interface DriveItemMetadata {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  parentId?: string;
  webViewLink?: string;
  isFolder: boolean;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  parentId?: string;
  relativePath: string;
  webViewLink?: string;
}

export interface DriveInspectResult {
  id: string;
  type: 'folder' | 'file';
  name: string;
  webViewLink?: string;
  imageCount: number;
  totalBytes: number;
  authMode: DriveAuthMode;
  canWrite: boolean;
  files: DriveFileItem[];
}

export type DriveOutputTarget = 'drive' | 'local' | 'zip';

export interface DriveProcessOptions {
  driveUrl: string;
  outputDriveUrl?: string;
  outputFolderName?: string;
  inPlace?: boolean;
  suffix?: string;
  outputTarget?: DriveOutputTarget;
  localOutputDir?: string;
  zipOutputPath?: string;
  processOptions: ProcessImageOptions;
  recursive?: boolean;
  skipExisting?: boolean;
  overwrite?: boolean;
  dryRun?: boolean;
  concurrency?: number;
}

export interface DriveFileResult {
  fileId: string;
  name: string;
  relativePath: string;
  outputName?: string;
  status: 'succeeded' | 'skipped' | 'failed';
  inputBytes: number;
  outputBytes: number;
  savedPercent?: number;
  outputFileId?: string;
  outputWebViewLink?: string;
  localPath?: string;
  reason?: string;
  error?: string;
}

export interface DriveProgressEvent {
  processed: number;
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  percent: number;
  currentFile: string;
}

export interface DriveProcessSummary {
  sourceId: string;
  sourceName: string;
  sourceType: 'folder' | 'file';
  outputTarget: DriveOutputTarget;
  outputFolderId?: string;
  outputFolderName?: string;
  outputLocation: string;
  outputWebViewLink?: string;
  dryRun: boolean;
  authMode: DriveAuthMode;
  canWrite: boolean;
  total: number;
  succeeded: number;
  skipped: number;
  failed: number;
  totalInputBytes: number;
  totalOutputBytes: number;
  savedBytes: number;
  savedPercent: number;
  durationMs: number;
  files: DriveFileResult[];
}

export interface DriveUploadParams {
  parentId: string;
  name: string;
  mimeType: string;
  buffer: Buffer;
  existingFileId?: string;
}

export interface DriveUploadResult {
  id: string;
  name: string;
  webViewLink?: string;
}

export interface DriveClientInterface {
  getAuthStatus(): DriveAuthStatus;
  getItemMetadata(id: string): Promise<DriveItemMetadata>;
  listFolderChildren(folderId: string): Promise<DriveItemMetadata[]>;
  downloadFile(fileId: string): Promise<Buffer>;
  findOrCreateSubfolder(parentId: string, name: string): Promise<DriveItemMetadata>;
  findFileInFolder(parentId: string, name: string): Promise<DriveItemMetadata | null>;
  uploadFile(params: DriveUploadParams): Promise<DriveUploadResult>;
}
