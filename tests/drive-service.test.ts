import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DriveImageService } from '../src/drive/service.js';
import type {
  DriveAuthStatus,
  DriveClientInterface,
  DriveItemMetadata,
  DriveUploadParams,
  DriveUploadResult,
} from '../src/drive/types.js';
import { DriveReadOnlyError } from '../src/utils/errors.js';

interface MockEntry {
  meta: DriveItemMetadata;
  data?: Buffer;
}

class MockDriveClient implements DriveClientInterface {
  private readonly items = new Map<string, MockEntry>();
  private readonly children = new Map<string, string[]>();
  private nextId = 1;
  public readonly createdSubfolders: Array<{ parentId: string; name: string; id: string }> = [];
  public readonly uploads: Array<DriveUploadParams & { resultId: string }> = [];
  public readonly downloadCalls: string[] = [];

  constructor(private readonly authStatus: DriveAuthStatus) {}

  public addItem(meta: DriveItemMetadata, data?: Buffer): void {
    this.items.set(meta.id, { meta, data });
    if (meta.parentId) {
      const list = this.children.get(meta.parentId) ?? [];
      if (!list.includes(meta.id)) {
        list.push(meta.id);
        this.children.set(meta.parentId, list);
      }
    }
  }

  public getAuthStatus(): DriveAuthStatus {
    return this.authStatus;
  }

  public async getItemMetadata(id: string): Promise<DriveItemMetadata> {
    const entry = this.items.get(id);
    if (!entry) {
      throw new Error(`Item not found: ${id}`);
    }
    return { ...entry.meta };
  }

  public async listFolderChildren(folderId: string): Promise<DriveItemMetadata[]> {
    const ids = this.children.get(folderId) ?? [];
    return ids
      .map((id) => this.items.get(id)?.meta)
      .filter((item): item is DriveItemMetadata => item !== undefined)
      .map((item) => ({ ...item }));
  }

  public async downloadFile(fileId: string): Promise<Buffer> {
    this.downloadCalls.push(fileId);
    const entry = this.items.get(fileId);
    if (!entry || !entry.data) {
      throw new Error(`File data not found: ${fileId}`);
    }
    return Buffer.from(entry.data);
  }

  public async findOrCreateSubfolder(parentId: string, name: string): Promise<DriveItemMetadata> {
    const existing = (await this.listFolderChildren(parentId)).find(
      (item) => item.isFolder && item.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      return existing;
    }

    const id = `sub_${String(this.nextId++).padStart(8, '0')}`;
    const meta: DriveItemMetadata = {
      id,
      name,
      mimeType: 'application/vnd.google-apps.folder',
      size: 0,
      parentId,
      webViewLink: `https://drive.google.com/drive/folders/${id}`,
      isFolder: true,
    };
    this.addItem(meta);
    this.createdSubfolders.push({ parentId, name, id });
    return meta;
  }

  public async findFileInFolder(parentId: string, name: string): Promise<DriveItemMetadata | null> {
    const found = (await this.listFolderChildren(parentId)).find(
      (item) => !item.isFolder && item.name === name,
    );
    return found ?? null;
  }

  public async uploadFile(params: DriveUploadParams): Promise<DriveUploadResult> {
    if (params.existingFileId) {
      const existing = this.items.get(params.existingFileId);
      if (existing) {
        existing.data = Buffer.from(params.buffer);
        existing.meta = {
          ...existing.meta,
          name: params.name,
          mimeType: params.mimeType,
          size: params.buffer.length,
        };
      }
      this.uploads.push({ ...params, resultId: params.existingFileId });
      return {
        id: params.existingFileId,
        name: params.name,
        webViewLink: `https://drive.google.com/file/d/${params.existingFileId}/view`,
      };
    }

    const id = `up_${String(this.nextId++).padStart(8, '0')}`;
    this.addItem(
      {
        id,
        name: params.name,
        mimeType: params.mimeType,
        size: params.buffer.length,
        parentId: params.parentId,
        webViewLink: `https://drive.google.com/file/d/${id}/view`,
        isFolder: false,
      },
      params.buffer,
    );
    this.uploads.push({ ...params, resultId: id });
    return {
      id,
      name: params.name,
      webViewLink: `https://drive.google.com/file/d/${id}/view`,
    };
  }
}

function readZipEntries(zipBuffer: Buffer): Map<string, Buffer> {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i -= 1) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP buffer: EOCD not found');
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, Buffer>();

  for (let i = 0; i < totalEntries; i += 1) {
    if (zipBuffer.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error('Invalid ZIP central directory header');
    }
    const compressionMethod = zipBuffer.readUInt16LE(cdOffset + 10);
    const compressedSize = zipBuffer.readUInt32LE(cdOffset + 20);
    const nameLen = zipBuffer.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuffer.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42);
    const name = zipBuffer.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');

    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawData = zipBuffer.subarray(dataStart, dataStart + compressedSize);

    let fileData: Buffer;
    if (compressionMethod === 0) {
      fileData = Buffer.from(rawData);
    } else if (compressionMethod === 8) {
      fileData = zlib.inflateRawSync(rawData);
    } else {
      throw new Error(`Unsupported ZIP compression method: ${compressionMethod}`);
    }

    entries.set(name, fileData);
    cdOffset += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

const WRITE_AUTH: DriveAuthStatus = {
  mode: 'service-account',
  canWrite: true,
  configured: true,
  detail: 'Mock service account',
};

const READONLY_AUTH: DriveAuthStatus = {
  mode: 'api-key',
  canWrite: false,
  configured: true,
  detail: 'Mock read-only API key',
};

const ROOT_FOLDER_ID = 'folder_root_12345678';
const NESTED_FOLDER_ID = 'folder_nested_123456';
const OUTPUT_FOLDER_ID = 'folder_out_123456789';
const SEPARATE_OUT_ID = 'folder_sep_123456789';

async function createPng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: { r: 30, g: 160, b: 220, alpha: 1 } },
  })
    .png()
    .toBuffer();
}

describe('DriveImageService', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'sharp-tools-drive-'));
  });

  afterEach(async () => {
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  async function seedClient(auth: DriveAuthStatus = WRITE_AUTH, includeExistingOutput = false) {
    const client = new MockDriveClient(auth);
    const imgA = await createPng(200, 120);
    const imgB = await createPng(160, 160);
    const imgNested = await createPng(180, 100);
    const imgInOut = await createPng(64, 64);

    client.addItem({
      id: ROOT_FOLDER_ID,
      name: 'SourcePhotos',
      mimeType: 'application/vnd.google-apps.folder',
      size: 0,
      isFolder: true,
      webViewLink: `https://drive.google.com/drive/folders/${ROOT_FOLDER_ID}`,
    });

    client.addItem(
      {
        id: 'file_img_a_12345678',
        name: 'alpha.png',
        mimeType: 'image/png',
        size: imgA.length,
        parentId: ROOT_FOLDER_ID,
        isFolder: false,
      },
      imgA,
    );

    client.addItem(
      {
        id: 'file_img_b_12345678',
        name: 'beta.png',
        mimeType: 'image/png',
        size: imgB.length,
        parentId: ROOT_FOLDER_ID,
        isFolder: false,
      },
      imgB,
    );

    client.addItem(
      {
        id: 'file_doc_1234567890',
        name: 'notes.txt',
        mimeType: 'text/plain',
        size: 11,
        parentId: ROOT_FOLDER_ID,
        isFolder: false,
      },
      Buffer.from('hello world', 'utf8'),
    );

    client.addItem({
      id: NESTED_FOLDER_ID,
      name: 'sub',
      mimeType: 'application/vnd.google-apps.folder',
      size: 0,
      parentId: ROOT_FOLDER_ID,
      isFolder: true,
    });

    client.addItem(
      {
        id: 'file_nested_1234567',
        name: 'nested.png',
        mimeType: 'image/png',
        size: imgNested.length,
        parentId: NESTED_FOLDER_ID,
        isFolder: false,
      },
      imgNested,
    );

    if (includeExistingOutput) {
      client.addItem({
        id: OUTPUT_FOLDER_ID,
        name: 'output',
        mimeType: 'application/vnd.google-apps.folder',
        size: 0,
        parentId: ROOT_FOLDER_ID,
        isFolder: true,
      });

      client.addItem(
        {
          id: 'file_existing_out_1',
          name: 'already.png',
          mimeType: 'image/png',
          size: imgInOut.length,
          parentId: OUTPUT_FOLDER_ID,
          isFolder: false,
        },
        imgInOut,
      );
    }

    return { client, imgA, imgB, imgNested };
  }

  it('inspectDriveLink handles single file, non-recursive folder, recursive folder, exclusions, and ignores non-images', async () => {
    const { client } = await seedClient(WRITE_AUTH, true);
    const service = new DriveImageService(client);

    const single = await service.inspectDriveLink('https://drive.google.com/file/d/file_img_a_12345678/view');
    expect(single.type).toBe('file');
    expect(single.imageCount).toBe(1);
    expect(single.files[0]?.name).toBe('alpha.png');

    const flat = await service.inspectDriveLink(`https://drive.google.com/drive/folders/${ROOT_FOLDER_ID}`, {
      recursive: false,
      outputFolderName: 'output',
    });
    expect(flat.type).toBe('folder');
    expect(flat.files.map((f) => f.relativePath).sort()).toEqual(['alpha.png', 'beta.png']);

    const rec = await service.inspectDriveLink(`https://drive.google.com/drive/folders/${ROOT_FOLDER_ID}`, {
      recursive: true,
      outputFolderName: 'output',
    });
    expect(rec.files.map((f) => f.relativePath).sort()).toEqual([
      'alpha.png',
      'beta.png',
      'sub/nested.png',
    ]);

    const excludeById = await service.inspectDriveLink(
      `https://drive.google.com/drive/folders/${ROOT_FOLDER_ID}`,
      {
        recursive: true,
        excludeFolderId: NESTED_FOLDER_ID,
        outputFolderName: 'output',
      },
    );
    expect(excludeById.files.map((f) => f.relativePath).sort()).toEqual(['alpha.png', 'beta.png']);
  });

  it('creates default output subfolder, does not re-process it on subsequent runs, and supports custom outputFolderName', async () => {
    const { client } = await seedClient();
    const service = new DriveImageService(client);

    const first = await service.processDriveLink({
      driveUrl: ROOT_FOLDER_ID,
      recursive: true,
      processOptions: {
        mode: 'resize-convert',
        resolution: { width: 100, height: 100, fit: 'cover' },
        format: 'webp',
      },
    });
    expect(first.outputTarget).toBe('drive');
    expect(first.outputFolderName).toBe('output');
    expect(first.succeeded).toBe(3);
    expect(first.failed).toBe(0);

    // Subsequent run skips existing outputs and never re-processes files inside output/
    const second = await service.processDriveLink({
      driveUrl: ROOT_FOLDER_ID,
      recursive: true,
      skipExisting: true,
      processOptions: {
        mode: 'resize-convert',
        resolution: { width: 100, height: 100, fit: 'cover' },
        format: 'webp',
      },
    });
    expect(second.total).toBe(3);
    expect(second.skipped).toBe(3);
    expect(second.succeeded).toBe(0);

    // Custom outputFolderName creates a separate folder and mirrors nested subfolders
    const { client: customClient } = await seedClient();
    const customService = new DriveImageService(customClient);
    const custom = await customService.processDriveLink({
      driveUrl: ROOT_FOLDER_ID,
      outputFolderName: 'thumbs_custom',
      recursive: true,
      processOptions: {
        mode: 'resize-convert',
        resolution: { width: 80, height: 80, fit: 'cover' },
        format: 'webp',
      },
    });
    expect(custom.outputFolderName).toBe('thumbs_custom');
    expect(custom.succeeded).toBe(3);
    expect(customClient.createdSubfolders.some((f) => f.name === 'thumbs_custom' && f.parentId === ROOT_FOLDER_ID)).toBe(true);
    expect(customClient.createdSubfolders.some((f) => f.name === 'sub' && f.parentId !== ROOT_FOLDER_ID)).toBe(true);
  });

  it('supports separate outputDriveUrl and inPlace suffix mode without overwriting originals', async () => {
    const { client } = await seedClient();
    client.addItem({
      id: SEPARATE_OUT_ID,
      name: 'SeparateOut',
      mimeType: 'application/vnd.google-apps.folder',
      size: 0,
      isFolder: true,
      webViewLink: `https://drive.google.com/drive/folders/${SEPARATE_OUT_ID}`,
    });

    const service = new DriveImageService(client);
    const sepSummary = await service.processDriveLink({
      driveUrl: ROOT_FOLDER_ID,
      outputDriveUrl: SEPARATE_OUT_ID,
      recursive: true,
      processOptions: {
        mode: 'convert-only',
        format: 'webp',
      },
    });
    expect(sepSummary.outputFolderId).toBe(SEPARATE_OUT_ID);
    expect(sepSummary.succeeded).toBe(3);

    const inPlaceResize = await service.processDriveLink({
      driveUrl: 'file_img_a_12345678',
      inPlace: true,
      processOptions: {
        mode: 'resize-only',
        resolution: { width: 100, height: 60 },
      },
    });
    expect(inPlaceResize.succeeded).toBe(1);
    expect(inPlaceResize.files[0]?.outputName).toBe('alpha_resized.png');
    expect(inPlaceResize.files[0]?.outputFileId).not.toBe('file_img_a_12345678');

    const inPlaceConvert = await service.processDriveLink({
      driveUrl: 'file_img_b_12345678',
      inPlace: true,
      processOptions: {
        mode: 'convert-only',
        format: 'webp',
      },
    });
    expect(inPlaceConvert.succeeded).toBe(1);
    expect(inPlaceConvert.files[0]?.outputName).toBe('beta_webp.webp');
    expect(inPlaceConvert.files[0]?.outputFileId).not.toBe('file_img_b_12345678');
  });

  it('supports overwrite updating existing file ID and dryRun making zero upload or create calls', async () => {
    const { client } = await seedClient();
    const service = new DriveImageService(client);

    const drySummary = await service.processDriveLink({
      driveUrl: ROOT_FOLDER_ID,
      outputFolderName: 'dry_out',
      dryRun: true,
      recursive: true,
      processOptions: {
        mode: 'resize-convert',
        resolution: { width: 90, height: 90 },
        format: 'webp',
      },
    });
    expect(drySummary.dryRun).toBe(true);
    expect(drySummary.succeeded).toBe(3);
    expect(drySummary.files.map((f) => f.outputName).sort()).toEqual([
      'alpha.webp',
      'beta.webp',
      'nested.webp',
    ]);
    expect(client.uploads).toHaveLength(0);
    expect(client.createdSubfolders).toHaveLength(0);
    expect(client.downloadCalls).toHaveLength(0);

    const first = await service.processDriveLink({
      driveUrl: 'file_img_a_12345678',
      outputFolderName: 'output',
      processOptions: {
        mode: 'convert-only',
        format: 'webp',
      },
    });
    const firstId = first.files[0]?.outputFileId;
    expect(firstId).toBeDefined();

    const overwritten = await service.processDriveLink({
      driveUrl: 'file_img_a_12345678',
      outputFolderName: 'output',
      overwrite: true,
      processOptions: {
        mode: 'convert-only',
        format: 'webp',
        quality: 60,
      },
    });
    expect(overwritten.succeeded).toBe(1);
    expect(overwritten.files[0]?.outputFileId).toBe(firstId);
  });

  it('enforces read-only API key mode: throws DriveReadOnlyError for drive output, succeeds for local and zip', async () => {
    const { client } = await seedClient(READONLY_AUTH);
    const service = new DriveImageService(client);

    await expect(
      service.processDriveLink({
        driveUrl: ROOT_FOLDER_ID,
        outputTarget: 'drive',
        processOptions: { mode: 'convert-only', format: 'webp' },
      }),
    ).rejects.toThrow(DriveReadOnlyError);

    const localOut = path.join(tempDir, 'local-out');
    const localSummary = await service.processDriveLink({
      driveUrl: ROOT_FOLDER_ID,
      outputTarget: 'local',
      localOutputDir: localOut,
      recursive: true,
      processOptions: {
        mode: 'resize-convert',
        resolution: { width: 64, height: 64 },
        format: 'webp',
      },
    });
    expect(localSummary.succeeded).toBe(3);
    const localNested = path.join(localOut, 'sub', 'nested.webp');
    const stat = await fsp.stat(localNested);
    expect(stat.size).toBeGreaterThan(0);

    const zipPath = path.join(tempDir, 'bundle.zip');
    const zipSummary = await service.processDriveLink({
      driveUrl: ROOT_FOLDER_ID,
      outputTarget: 'zip',
      zipOutputPath: zipPath,
      recursive: true,
      processOptions: {
        mode: 'resize-convert',
        resolution: { width: 64, height: 64 },
        format: 'webp',
      },
    });
    expect(zipSummary.succeeded).toBe(3);

    const zipBuffer = await fsp.readFile(zipPath);
    const entries = readZipEntries(zipBuffer);
    expect(entries.has('alpha.webp')).toBe(true);
    expect(entries.has('beta.webp')).toBe(true);
    expect(entries.has('sub/nested.webp')).toBe(true);
    expect(entries.has('manifest.json')).toBe(true);

    const manifest = JSON.parse(entries.get('manifest.json')!.toString('utf8')) as {
      succeeded: number;
      total: number;
    };
    expect(manifest.total).toBe(3);
    expect(manifest.succeeded).toBe(3);
  });

  it('isolates per-file errors when one Drive file is corrupt', async () => {
    const { client } = await seedClient();
    client.addItem(
      {
        id: 'file_corrupt_123456',
        name: 'corrupt.png',
        mimeType: 'image/png',
        size: 16,
        parentId: ROOT_FOLDER_ID,
        isFolder: false,
      },
      Buffer.from('not-a-valid-png!', 'utf8'),
    );

    const service = new DriveImageService(client);
    const summary = await service.processDriveLink({
      driveUrl: ROOT_FOLDER_ID,
      processOptions: {
        mode: 'convert-only',
        format: 'webp',
      },
    });

    expect(summary.total).toBe(3);
    expect(summary.succeeded).toBe(2);
    expect(summary.failed).toBe(1);
    const failed = summary.files.find((f) => f.name === 'corrupt.png');
    expect(failed?.status).toBe('failed');
    expect(failed?.error).toBeDefined();
  });
});
