import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../src/api/server.js';
import { loadConfig, type AppConfig } from '../src/config/index.js';
import { DriveImageService } from '../src/drive/service.js';
import type {
  DriveAuthStatus,
  DriveClientInterface,
  DriveItemMetadata,
  DriveUploadParams,
  DriveUploadResult,
} from '../src/drive/types.js';

interface MultipartPart {
  name: string;
  value?: string;
  filename?: string;
  contentType?: string;
  data?: Buffer;
}

function buildMultipartPayload(parts: MultipartPart[]): {
  payload: Buffer;
  contentType: string;
} {
  const boundary = '----SharpToolsTestBoundary7MA4YWxkTrZu0gW';
  const chunks: Buffer[] = [];

  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, 'utf8'));
    if (part.data !== undefined && part.filename !== undefined) {
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\n` +
            `Content-Type: ${part.contentType ?? 'application/octet-stream'}\r\n\r\n`,
          'utf8',
        ),
      );
      chunks.push(part.data);
      chunks.push(Buffer.from('\r\n', 'utf8'));
    } else {
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${part.name}"\r\n\r\n${part.value ?? ''}\r\n`,
          'utf8',
        ),
      );
    }
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

class ApiMockDriveClient implements DriveClientInterface {
  private readonly auth: DriveAuthStatus = {
    mode: 'api-key',
    canWrite: false,
    configured: true,
    detail: 'API test mock client',
  };

  constructor(private readonly pngBuffer: Buffer) {}

  public getAuthStatus(): DriveAuthStatus {
    return this.auth;
  }

  public async getItemMetadata(id: string): Promise<DriveItemMetadata> {
    if (id === 'folder_api_test_1234') {
      return {
        id,
        name: 'ApiFolder',
        mimeType: 'application/vnd.google-apps.folder',
        size: 0,
        isFolder: true,
        webViewLink: `https://drive.google.com/drive/folders/${id}`,
      };
    }
    return {
      id,
      name: 'sample.png',
      mimeType: 'image/png',
      size: this.pngBuffer.length,
      parentId: 'folder_api_test_1234',
      isFolder: false,
      webViewLink: `https://drive.google.com/file/d/${id}/view`,
    };
  }

  public async listFolderChildren(folderId: string): Promise<DriveItemMetadata[]> {
    if (folderId === 'folder_api_test_1234') {
      return [
        {
          id: 'file_api_test_12345',
          name: 'sample.png',
          mimeType: 'image/png',
          size: this.pngBuffer.length,
          parentId: folderId,
          isFolder: false,
        },
      ];
    }
    return [];
  }

  public async downloadFile(): Promise<Buffer> {
    return Buffer.from(this.pngBuffer);
  }

  public async findOrCreateSubfolder(parentId: string, name: string): Promise<DriveItemMetadata> {
    return {
      id: 'sub_api_mock_123456',
      name,
      mimeType: 'application/vnd.google-apps.folder',
      size: 0,
      parentId,
      isFolder: true,
    };
  }

  public async findFileInFolder(): Promise<DriveItemMetadata | null> {
    return null;
  }

  public async uploadFile(params: DriveUploadParams): Promise<DriveUploadResult> {
    return {
      id: 'up_api_mock_1234567',
      name: params.name,
    };
  }
}

async function waitForJobCompletion(app: FastifyInstance, jobId: string) {
  for (let i = 0; i < 60; i += 1) {
    const res = await app.inject({ method: 'GET', url: `/api/v1/jobs/${jobId}` });
    if (res.statusCode === 200) {
      const body = res.json<{ success: boolean; data: { status: string; downloadUrl?: string } }>();
      if (body.data.status === 'completed' || body.data.status === 'failed') {
        return body.data;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for job ${jobId}`);
}

describe('REST API endpoints', () => {
  let tempDir: string;
  let samplePng: Buffer;
  let sampleJpeg: Buffer;
  let appsToClose: FastifyInstance[];

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'sharp-tools-api-'));
    appsToClose = [];
    samplePng = await sharp({
      create: { width: 240, height: 160, channels: 4, background: { r: 20, g: 130, b: 240, alpha: 1 } },
    })
      .png()
      .toBuffer();
    sampleJpeg = await sharp({
      create: { width: 200, height: 150, channels: 3, background: { r: 220, g: 80, b: 40 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer();
  });

  afterEach(async () => {
    for (const app of appsToClose) {
      await app.close();
    }
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  function makeTestConfig(overrides?: Record<string, string | undefined>): AppConfig {
    return loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      CACHE_DIR: path.join(tempDir, 'cache'),
      OUTPUT_DIR: path.join(tempDir, 'output'),
      SOURCE_DIR: path.join(tempDir, 'source'),
      TEMP_DIR: path.join(tempDir, 'temp'),
      RATE_LIMIT_MAX: '500',
      TRANSFORM_URL_ALLOWLIST: 'cdn.example.com',
      ...overrides,
    });
  }

  async function createApp(overrides?: Record<string, string | undefined>) {
    const cfg = makeTestConfig(overrides);
    const mockClient = new ApiMockDriveClient(samplePng);
    const driveService = new DriveImageService(mockClient);
    const app = await buildServer({
      config: cfg,
      driveService,
      getDriveAuthStatus: () => mockClient.getAuthStatus(),
      logger: false,
    });
    appsToClose.push(app);
    return { app, cfg };
  }

  it('serves /health, /api/v1/images/presets, /docs, and root public/index.html with #status-modal', async () => {
    const { app } = await createApp();

    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    const healthBody = health.json<{ success: boolean; data: { status: string; driveAuth: { mode: string } } }>();
    expect(healthBody.success).toBe(true);
    expect(healthBody.data.status).toBe('ok');
    expect(healthBody.data.driveAuth.mode).toBe('api-key');

    const presets = await app.inject({ method: 'GET', url: '/api/v1/images/presets' });
    expect(presets.statusCode).toBe(200);
    const presetsBody = presets.json<{
      success: boolean;
      data: {
        resolutionPresets: unknown[];
        processingPresets: unknown[];
        modes: string[];
        formats: string[];
        fits: string[];
        positions: string[];
      };
    }>();
    expect(presetsBody.success).toBe(true);
    expect(presetsBody.data.resolutionPresets).toHaveLength(8);
    expect(presetsBody.data.processingPresets.length).toBeGreaterThanOrEqual(5);
    expect(presetsBody.data.modes).toEqual([
      'resize-only',
      'convert-only',
      'resize-convert',
      'optimize-only',
    ]);
    expect(presetsBody.data.formats).toContain('webp');
    expect(presetsBody.data.fits).toContain('contain');
    expect(presetsBody.data.positions).toContain('attention');

    const docs = await app.inject({ method: 'GET', url: '/docs' });
    expect([200, 302]).toContain(docs.statusCode);

    const root = await app.inject({ method: 'GET', url: '/' });
    expect(root.statusCode).toBe(200);
    expect(root.body).toContain('id="status-modal"');
  });

  it('POST /api/v1/images/process supports binary with X-Image-* headers, JSON with downloadable output URL, and rejects fake magic bytes with 415', async () => {
    const { app } = await createApp();

    const binaryReq = buildMultipartPayload([
      { name: 'mode', value: 'resize-convert' },
      { name: 'width', value: '120' },
      { name: 'height', value: '80' },
      { name: 'format', value: 'webp' },
      { name: 'file', filename: 'hero.png', contentType: 'image/png', data: samplePng },
    ]);
    const binRes = await app.inject({
      method: 'POST',
      url: '/api/v1/images/process',
      headers: { 'content-type': binaryReq.contentType },
      payload: binaryReq.payload,
    });
    expect(binRes.statusCode).toBe(200);
    expect(binRes.headers['content-type']).toBe('image/webp');
    expect(binRes.headers['x-image-width']).toBe('120');
    expect(binRes.headers['x-image-height']).toBe('80');
    expect(binRes.headers['x-image-format']).toBe('webp');
    expect(binRes.rawPayload.length).toBeGreaterThan(0);

    const jsonReq = buildMultipartPayload([
      { name: 'mode', value: 'resize-only' },
      { name: 'width', value: '100' },
      { name: 'height', value: '100' },
      { name: 'responseType', value: 'json' },
      { name: 'file', filename: 'card.png', contentType: 'image/png', data: samplePng },
    ]);
    const jsonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/images/process',
      headers: { 'content-type': jsonReq.contentType },
      payload: jsonReq.payload,
    });
    expect(jsonRes.statusCode).toBe(200);
    const jsonBody = jsonRes.json<{
      success: boolean;
      data: { url: string; outputFormat: string; outputWidth: number; outputHeight: number };
    }>();
    expect(jsonBody.success).toBe(true);
    expect(jsonBody.data.outputFormat).toBe('png');
    expect(jsonBody.data.outputWidth).toBe(100);
    expect(jsonBody.data.outputHeight).toBe(100);
    expect(jsonBody.data.url).toMatch(/^\/api\/v1\/outputs\//);

    const downloaded = await app.inject({ method: 'GET', url: jsonBody.data.url });
    expect(downloaded.statusCode).toBe(200);
    expect(downloaded.headers['content-type']).toBe('image/png');
    expect(downloaded.rawPayload.length).toBeGreaterThan(0);

    const fakeReq = buildMultipartPayload([
      { name: 'mode', value: 'optimize-only' },
      {
        name: 'file',
        filename: 'spoof.png',
        contentType: 'image/png',
        data: Buffer.from('<html>not really a png</html>', 'utf8'),
      },
    ]);
    const fakeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/images/process',
      headers: { 'content-type': fakeReq.contentType },
      payload: fakeReq.payload,
    });
    expect(fakeRes.statusCode).toBe(415);
  });

  it('POST /api/v1/images/batch returns valid ZIP and JSON with summary and URLs', async () => {
    const { app } = await createApp();

    const zipReq = buildMultipartPayload([
      { name: 'mode', value: 'resize-convert' },
      { name: 'width', value: '64' },
      { name: 'height', value: '64' },
      { name: 'format', value: 'webp' },
      { name: 'files', filename: 'one.png', contentType: 'image/png', data: samplePng },
      { name: 'files', filename: 'two.jpg', contentType: 'image/jpeg', data: sampleJpeg },
    ]);
    const zipRes = await app.inject({
      method: 'POST',
      url: '/api/v1/images/batch',
      headers: { 'content-type': zipReq.contentType },
      payload: zipReq.payload,
    });
    expect(zipRes.statusCode).toBe(200);
    expect(zipRes.headers['content-type']).toBe('application/zip');
    expect(zipRes.rawPayload.subarray(0, 2).toString('ascii')).toBe('PK');

    const jsonReq = buildMultipartPayload([
      { name: 'mode', value: 'resize-convert' },
      { name: 'width', value: '64' },
      { name: 'height', value: '64' },
      { name: 'format', value: 'webp' },
      { name: 'responseType', value: 'json' },
      { name: 'files', filename: 'one.png', contentType: 'image/png', data: samplePng },
      { name: 'files', filename: 'two.jpg', contentType: 'image/jpeg', data: sampleJpeg },
    ]);
    const jsonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/images/batch',
      headers: { 'content-type': jsonReq.contentType },
      payload: jsonReq.payload,
    });
    expect(jsonRes.statusCode).toBe(200);
    const body = jsonRes.json<{
      success: boolean;
      data: {
        summary: { total: number; succeeded: number; failed: number };
        items: Array<{ status: string; url?: string }>;
      };
    }>();
    expect(body.success).toBe(true);
    expect(body.data.summary.total).toBe(2);
    expect(body.data.summary.succeeded).toBe(2);
    expect(body.data.summary.failed).toBe(0);
    expect(body.data.items.every((item) => item.url?.startsWith('/api/v1/outputs/'))).toBe(true);
  });

  it('GET /api/v1/images/transform handles cache MISS/HIT, ETag 304, Cache-Control, path traversal 403, and SSRF 403', async () => {
    const { app, cfg } = await createApp();
    await fsp.writeFile(path.join(cfg.sourceDir, 'local.png'), samplePng);

    const miss = await app.inject({
      method: 'GET',
      url: '/api/v1/images/transform?src=local.png&mode=resize-convert&width=100&height=80&format=webp',
    });
    expect(miss.statusCode).toBe(200);
    expect(miss.headers['x-cache']).toBe('MISS');
    expect(miss.headers['cache-control']).toBeDefined();
    const etag = miss.headers.etag;
    expect(typeof etag).toBe('string');

    const hit = await app.inject({
      method: 'GET',
      url: '/api/v1/images/transform?src=local.png&mode=resize-convert&width=100&height=80&format=webp',
    });
    expect(hit.statusCode).toBe(200);
    expect(hit.headers['x-cache']).toBe('HIT');
    expect(hit.headers.etag).toBe(etag);

    const notModified = await app.inject({
      method: 'GET',
      url: '/api/v1/images/transform?src=local.png&mode=resize-convert&width=100&height=80&format=webp',
      headers: { 'if-none-match': etag as string },
    });
    expect(notModified.statusCode).toBe(304);

    const traversal = await app.inject({
      method: 'GET',
      url: '/api/v1/images/transform?src=../secret.txt&mode=optimize-only',
    });
    expect(traversal.statusCode).toBe(403);

    const ssrfLoopback = await app.inject({
      method: 'GET',
      url: '/api/v1/images/transform?url=http%3A%2F%2F127.0.0.1%3A8080%2Fa.png&mode=optimize-only',
    });
    expect(ssrfLoopback.statusCode).toBe(403);

    const ssrfNonAllowlisted = await app.inject({
      method: 'GET',
      url: '/api/v1/images/transform?url=https%3A%2F%2Fevil.example.org%2Fa.png&mode=optimize-only',
    });
    expect(ssrfNonAllowlisted.statusCode).toBe(403);
  });

  it('enforces optional API key on /api/* while keeping /health public', async () => {
    const { app } = await createApp({ API_KEY: 'super-secret-test-key' });

    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);

    const noKey = await app.inject({ method: 'GET', url: '/api/v1/images/presets' });
    expect(noKey.statusCode).toBe(401);

    const withHeader = await app.inject({
      method: 'GET',
      url: '/api/v1/images/presets',
      headers: { 'x-api-key': 'super-secret-test-key' },
    });
    expect(withHeader.statusCode).toBe(200);

    const withBearer = await app.inject({
      method: 'GET',
      url: '/api/v1/images/presets',
      headers: { authorization: 'Bearer super-secret-test-key' },
    });
    expect(withBearer.statusCode).toBe(200);
  });

  it('supports Drive inspect, async process + polling + ZIP download, and sync wait=true', async () => {
    const { app } = await createApp();

    const inspect = await app.inject({
      method: 'GET',
      url: '/api/v1/drive/inspect?url=https%3A%2F%2Fdrive.google.com%2Fdrive%2Ffolders%2Ffolder_api_test_1234',
    });
    expect(inspect.statusCode).toBe(200);
    const inspectBody = inspect.json<{ success: boolean; data: { imageCount: number; type: string } }>();
    expect(inspectBody.success).toBe(true);
    expect(inspectBody.data.type).toBe('folder');
    expect(inspectBody.data.imageCount).toBe(1);

    const asyncRes = await app.inject({
      method: 'POST',
      url: '/api/v1/drive/process',
      payload: {
        driveUrl: 'https://drive.google.com/drive/folders/folder_api_test_1234',
        outputTarget: 'zip',
        mode: 'resize-convert',
        width: 80,
        height: 80,
        format: 'webp',
      },
    });
    expect(asyncRes.statusCode).toBe(202);
    const asyncBody = asyncRes.json<{ success: boolean; data: { jobId: string; status: string } }>();
    expect(asyncBody.success).toBe(true);
    expect(asyncBody.data.status).toBe('queued');

    const finalJob = await waitForJobCompletion(app, asyncBody.data.jobId);
    expect(finalJob.status).toBe('completed');
    expect(finalJob.downloadUrl).toBe(`/api/v1/jobs/${asyncBody.data.jobId}/download`);

    const zipDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/jobs/${asyncBody.data.jobId}/download`,
    });
    expect(zipDownload.statusCode).toBe(200);
    expect(zipDownload.headers['content-type']).toBe('application/zip');
    expect(zipDownload.rawPayload.subarray(0, 2).toString('ascii')).toBe('PK');

    const syncRes = await app.inject({
      method: 'POST',
      url: '/api/v1/drive/process?wait=true',
      payload: {
        driveUrl: 'https://drive.google.com/drive/folders/folder_api_test_1234',
        outputTarget: 'zip',
        mode: 'convert-only',
        format: 'webp',
      },
    });
    expect(syncRes.statusCode).toBe(200);
    const syncBody = syncRes.json<{
      success: boolean;
      data: { status: string; result: { succeeded: number } };
    }>();
    expect(syncBody.success).toBe(true);
    expect(syncBody.data.status).toBe('completed');
    expect(syncBody.data.result.succeeded).toBe(1);
  });
});
