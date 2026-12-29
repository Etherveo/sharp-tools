import { Readable } from 'node:stream';
import { google, type drive_v3 } from 'googleapis';
import type { AppConfig } from '../config/index.js';
import {
  DriveAuthError,
  DriveReadOnlyError,
  NotFoundError,
} from '../utils/errors.js';
import { getDriveAuthStatus, resolveDriveAuth } from './auth.js';
import type {
  DriveAuthContext,
  DriveAuthStatus,
  DriveClientInterface,
  DriveItemMetadata,
  DriveUploadParams,
  DriveUploadResult,
} from './types.js';

const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
const ITEM_FIELDS = 'id, name, mimeType, size, parents, webViewLink';

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getHttpStatus(err: unknown): number | undefined {
  if (err === null || typeof err !== 'object') {
    return undefined;
  }
  const record = err as { code?: unknown; status?: unknown; response?: { status?: unknown } };
  if (typeof record.response?.status === 'number') {
    return record.response.status;
  }
  if (typeof record.status === 'number') {
    return record.status;
  }
  if (typeof record.code === 'number') {
    return record.code;
  }
  return undefined;
}

function toMetadata(file: drive_v3.Schema$File): DriveItemMetadata {
  const id = file.id ?? '';
  const name = file.name ?? id;
  const mimeType = file.mimeType ?? 'application/octet-stream';
  const rawSize = file.size !== undefined && file.size !== null ? Number(file.size) : 0;
  const size = Number.isFinite(rawSize) && rawSize >= 0 ? rawSize : 0;
  const parentId = file.parents && file.parents.length > 0 ? file.parents[0] : undefined;
  const webViewLink = file.webViewLink ?? undefined;

  return {
    id,
    name,
    mimeType,
    size,
    parentId,
    webViewLink,
    isFolder: mimeType === FOLDER_MIME_TYPE,
  };
}

function mapDriveError(err: unknown, context: string): never {
  const status = getHttpStatus(err);
  const message = err instanceof Error ? err.message : String(err);

  if (status === 404) {
    throw new NotFoundError(`Google Drive item not found while ${context}.`, { reason: message });
  }
  if (status === 401) {
    throw new DriveAuthError(`Google Drive authentication failed while ${context}.`, {
      reason: message,
    });
  }
  if (err instanceof Error) {
    throw err;
  }
  throw new Error(`Google Drive error while ${context}: ${message}`);
}

export class GoogleDriveClient implements DriveClientInterface {
  private readonly appConfig: AppConfig;
  private authContext: DriveAuthContext | null;
  private driveApi: drive_v3.Drive | null = null;

  constructor(appConfig: AppConfig, authContextOverride?: DriveAuthContext) {
    this.appConfig = appConfig;
    this.authContext = authContextOverride ?? null;
  }

  private ensureClient(): { drive: drive_v3.Drive; auth: DriveAuthContext } {
    if (!this.authContext) {
      this.authContext = resolveDriveAuth(this.appConfig);
    }
    if (!this.driveApi) {
      const authParam = this.authContext.authClient as NonNullable<
        Parameters<typeof google.drive>[0]
      >['auth'];
      this.driveApi = google.drive({ version: 'v3', auth: authParam });
    }
    return { drive: this.driveApi, auth: this.authContext };
  }

  private ensureWritable(): { drive: drive_v3.Drive; auth: DriveAuthContext } {
    const ctx = this.ensureClient();
    if (!ctx.auth.canWrite) {
      throw new DriveReadOnlyError(
        `Google Drive auth mode "${ctx.auth.mode}" is read-only and cannot create folders or upload files. Use Service Account or OAuth2 credentials, or set outputTarget to "zip" or "local".`,
      );
    }
    return ctx;
  }

  public getAuthStatus(): DriveAuthStatus {
    if (this.authContext) {
      return {
        mode: this.authContext.mode,
        canWrite: this.authContext.canWrite,
        configured: this.authContext.mode !== 'none',
        detail: this.authContext.detail,
      };
    }
    return getDriveAuthStatus(this.appConfig);
  }

  public async getItemMetadata(id: string): Promise<DriveItemMetadata> {
    const { drive } = this.ensureClient();
    try {
      const response = await drive.files.get({
        fileId: id,
        fields: ITEM_FIELDS,
        supportsAllDrives: true,
      });
      if (!response.data.id) {
        throw new NotFoundError(`Google Drive item "${id}" returned empty metadata.`);
      }
      return toMetadata(response.data);
    } catch (err) {
      if (err instanceof NotFoundError || err instanceof DriveAuthError) {
        throw err;
      }
      mapDriveError(err, `reading metadata for "${id}"`);
    }
  }

  public async listFolderChildren(folderId: string): Promise<DriveItemMetadata[]> {
    const { drive } = this.ensureClient();
    const escapedFolderId = escapeDriveQueryValue(folderId);
    const items: DriveItemMetadata[] = [];
    let pageToken: string | undefined;

    try {
      do {
        const response = await drive.files.list({
          q: `'${escapedFolderId}' in parents and trashed = false`,
          fields: `nextPageToken, files(${ITEM_FIELDS})`,
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          pageSize: 100,
          pageToken,
        });

        const files = response.data.files ?? [];
        for (const file of files) {
          if (file.id) {
            items.push(toMetadata(file));
          }
        }

        pageToken = response.data.nextPageToken ?? undefined;
      } while (pageToken);

      return items;
    } catch (err) {
      mapDriveError(err, `listing folder "${folderId}"`);
    }
  }

  public async downloadFile(fileId: string): Promise<Buffer> {
    const { drive } = this.ensureClient();
    try {
      const response = await drive.files.get(
        {
          fileId,
          alt: 'media',
          supportsAllDrives: true,
        },
        {
          responseType: 'arraybuffer',
        },
      );

      const data: unknown = response.data;
      if (Buffer.isBuffer(data)) {
        return data;
      }
      if (data instanceof ArrayBuffer) {
        return Buffer.from(data);
      }
      if (ArrayBuffer.isView(data)) {
        return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      }
      if (typeof data === 'string') {
        return Buffer.from(data, 'binary');
      }
      throw new Error(`Unexpected download payload type for file "${fileId}".`);
    } catch (err) {
      mapDriveError(err, `downloading file "${fileId}"`);
    }
  }

  public async findOrCreateSubfolder(parentId: string, name: string): Promise<DriveItemMetadata> {
    const { drive } = this.ensureWritable();
    const escapedParent = escapeDriveQueryValue(parentId);
    const escapedName = escapeDriveQueryValue(name);

    try {
      const searchResponse = await drive.files.list({
        q: `'${escapedParent}' in parents and name = '${escapedName}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false`,
        fields: `files(${ITEM_FIELDS})`,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        pageSize: 10,
      });

      const existing = searchResponse.data.files?.[0];
      if (existing?.id) {
        return toMetadata(existing);
      }

      const createResponse = await drive.files.create({
        requestBody: {
          name,
          mimeType: FOLDER_MIME_TYPE,
          parents: [parentId],
        },
        fields: ITEM_FIELDS,
        supportsAllDrives: true,
      });

      if (!createResponse.data.id) {
        throw new Error(`Failed to create subfolder "${name}" in parent "${parentId}".`);
      }
      return toMetadata(createResponse.data);
    } catch (err) {
      if (err instanceof DriveReadOnlyError) {
        throw err;
      }
      mapDriveError(err, `finding or creating subfolder "${name}" in "${parentId}"`);
    }
  }

  public async findFileInFolder(
    parentId: string,
    name: string,
  ): Promise<DriveItemMetadata | null> {
    const { drive } = this.ensureClient();
    const escapedParent = escapeDriveQueryValue(parentId);
    const escapedName = escapeDriveQueryValue(name);

    try {
      const response = await drive.files.list({
        q: `'${escapedParent}' in parents and name = '${escapedName}' and mimeType != '${FOLDER_MIME_TYPE}' and trashed = false`,
        fields: `files(${ITEM_FIELDS})`,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        pageSize: 10,
      });

      const match = response.data.files?.[0];
      if (!match?.id) {
        return null;
      }
      return toMetadata(match);
    } catch (err) {
      mapDriveError(err, `searching for file "${name}" in "${parentId}"`);
    }
  }

  public async uploadFile(params: DriveUploadParams): Promise<DriveUploadResult> {
    const { drive } = this.ensureWritable();
    const bodyStream = Readable.from(params.buffer);

    try {
      if (params.existingFileId) {
        const updateResponse = await drive.files.update({
          fileId: params.existingFileId,
          requestBody: {
            name: params.name,
          },
          media: {
            mimeType: params.mimeType,
            body: bodyStream,
          },
          fields: 'id, name, webViewLink',
          supportsAllDrives: true,
        });

        if (!updateResponse.data.id) {
          throw new Error(`Failed to update Drive file "${params.existingFileId}".`);
        }
        return {
          id: updateResponse.data.id,
          name: updateResponse.data.name ?? params.name,
          webViewLink: updateResponse.data.webViewLink ?? undefined,
        };
      }

      const createResponse = await drive.files.create({
        requestBody: {
          name: params.name,
          parents: [params.parentId],
        },
        media: {
          mimeType: params.mimeType,
          body: bodyStream,
        },
        fields: 'id, name, webViewLink',
        supportsAllDrives: true,
      });

      if (!createResponse.data.id) {
        throw new Error(`Failed to upload Drive file "${params.name}".`);
      }
      return {
        id: createResponse.data.id,
        name: createResponse.data.name ?? params.name,
        webViewLink: createResponse.data.webViewLink ?? undefined,
      };
    } catch (err) {
      if (err instanceof DriveReadOnlyError) {
        throw err;
      }
      mapDriveError(err, `uploading file "${params.name}"`);
    }
  }
}
