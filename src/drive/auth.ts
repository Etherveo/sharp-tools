import fs from 'node:fs';
import { google } from 'googleapis';
import type { AppConfig, AppDriveConfig } from '../config/index.js';
import { DriveAuthError } from '../utils/errors.js';
import type { DriveAuthContext, DriveAuthMode, DriveAuthStatus } from './types.js';

const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive'];

interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  [key: string]: unknown;
}

function hasServiceAccountConfig(drive: AppDriveConfig): boolean {
  return Boolean(drive.serviceAccountJson || drive.serviceAccountKeyFile);
}

function hasOAuthConfig(drive: AppDriveConfig): boolean {
  return Boolean(drive.oauthClientId && drive.oauthClientSecret && drive.oauthRefreshToken);
}

function hasApiKeyConfig(drive: AppDriveConfig): boolean {
  return Boolean(drive.apiKey);
}

function parseServiceAccountCredentials(
  rawJson: string,
  sourceLabel: string,
): ServiceAccountCredentials {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new DriveAuthError(`Failed to parse Google service account JSON from ${sourceLabel}.`);
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new DriveAuthError(
      `Invalid Google service account credentials in ${sourceLabel}: expected a JSON object.`,
    );
  }

  const record = parsed as Record<string, unknown>;
  const clientEmail = record.client_email;
  const privateKey = record.private_key;

  if (typeof clientEmail !== 'string' || clientEmail.trim().length === 0) {
    throw new DriveAuthError(
      `Invalid Google service account credentials in ${sourceLabel}: missing "client_email".`,
    );
  }
  if (typeof privateKey !== 'string' || privateKey.trim().length === 0) {
    throw new DriveAuthError(
      `Invalid Google service account credentials in ${sourceLabel}: missing "private_key".`,
    );
  }

  return record as ServiceAccountCredentials;
}

function loadServiceAccountCredentials(drive: AppDriveConfig): {
  credentials: ServiceAccountCredentials;
  sourceLabel: string;
} {
  if (drive.serviceAccountJson) {
    return {
      credentials: parseServiceAccountCredentials(
        drive.serviceAccountJson,
        'GOOGLE_SERVICE_ACCOUNT_JSON',
      ),
      sourceLabel: 'GOOGLE_SERVICE_ACCOUNT_JSON',
    };
  }

  if (drive.serviceAccountKeyFile) {
    let fileContent: string;
    try {
      fileContent = fs.readFileSync(drive.serviceAccountKeyFile, 'utf8');
    } catch (err) {
      throw new DriveAuthError(
        `Unable to read Google service account key file at "${drive.serviceAccountKeyFile}".`,
        { reason: err instanceof Error ? err.message : String(err) },
      );
    }
    return {
      credentials: parseServiceAccountCredentials(fileContent, 'GOOGLE_SERVICE_ACCOUNT_KEY_FILE'),
      sourceLabel: 'GOOGLE_SERVICE_ACCOUNT_KEY_FILE',
    };
  }

  throw new DriveAuthError(
    'Service Account auth mode requires GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_SERVICE_ACCOUNT_KEY_FILE to be configured.',
  );
}

function selectAutoMode(drive: AppDriveConfig): DriveAuthMode {
  if (hasServiceAccountConfig(drive)) {
    return 'service-account';
  }
  if (hasOAuthConfig(drive)) {
    return 'oauth';
  }
  if (hasApiKeyConfig(drive)) {
    return 'api-key';
  }
  return 'none';
}

export function getDriveAuthStatus(appConfig: AppConfig): DriveAuthStatus {
  const drive = appConfig.drive;
  const requested = drive.authMode;

  if (requested === 'none') {
    return {
      mode: 'none',
      canWrite: false,
      configured: false,
      detail: 'Google Drive authentication is disabled (GOOGLE_DRIVE_AUTH_MODE=none).',
    };
  }

  const effectiveMode: DriveAuthMode =
    requested === 'auto' ? selectAutoMode(drive) : requested;

  if (effectiveMode === 'service-account') {
    if (!hasServiceAccountConfig(drive)) {
      return {
        mode: 'service-account',
        canWrite: false,
        configured: false,
        detail:
          'Missing service account credentials. Set GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_SERVICE_ACCOUNT_KEY_FILE.',
      };
    }
    const source = drive.serviceAccountJson
      ? 'GOOGLE_SERVICE_ACCOUNT_JSON'
      : 'GOOGLE_SERVICE_ACCOUNT_KEY_FILE';
    return {
      mode: 'service-account',
      canWrite: true,
      configured: true,
      detail: `Authenticated via Service Account (${source}). Read and write enabled.`,
    };
  }

  if (effectiveMode === 'oauth') {
    if (!hasOAuthConfig(drive)) {
      return {
        mode: 'oauth',
        canWrite: false,
        configured: false,
        detail:
          'Missing OAuth2 credentials. Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REFRESH_TOKEN.',
      };
    }
    return {
      mode: 'oauth',
      canWrite: true,
      configured: true,
      detail: 'Authenticated via OAuth2 refresh token. Read and write enabled.',
    };
  }

  if (effectiveMode === 'api-key') {
    if (!hasApiKeyConfig(drive)) {
      return {
        mode: 'api-key',
        canWrite: false,
        configured: false,
        detail: 'Missing Google Drive API key. Set GOOGLE_DRIVE_API_KEY.',
      };
    }
    return {
      mode: 'api-key',
      canWrite: false,
      configured: true,
      detail:
        'Authenticated via API Key (read-only). Can inspect and download public files, but cannot upload back to Google Drive.',
    };
  }

  return {
    mode: 'none',
    canWrite: false,
    configured: false,
    detail:
      'No Google Drive credentials configured. Set Service Account, OAuth2, or GOOGLE_DRIVE_API_KEY in environment variables.',
  };
}

export function resolveDriveAuth(appConfig: AppConfig): DriveAuthContext {
  const drive = appConfig.drive;
  const requested = drive.authMode;

  if (requested === 'none') {
    throw new DriveAuthError(
      'Google Drive authentication is disabled (GOOGLE_DRIVE_AUTH_MODE=none).',
    );
  }

  const effectiveMode: DriveAuthMode =
    requested === 'auto' ? selectAutoMode(drive) : requested;

  if (effectiveMode === 'service-account') {
    const { credentials, sourceLabel } = loadServiceAccountCredentials(drive);
    const authClient = new google.auth.GoogleAuth({
      credentials,
      scopes: DRIVE_SCOPES,
    });
    return {
      mode: 'service-account',
      canWrite: true,
      authClient,
      detail: `Authenticated via Service Account (${sourceLabel}). Read and write enabled.`,
    };
  }

  if (effectiveMode === 'oauth') {
    const clientId = drive.oauthClientId;
    const clientSecret = drive.oauthClientSecret;
    const refreshToken = drive.oauthRefreshToken;

    if (!clientId || !clientSecret || !refreshToken) {
      throw new DriveAuthError(
        'OAuth2 auth mode requires GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REFRESH_TOKEN to be configured.',
      );
    }

    const oauth2Client = new google.auth.OAuth2(
      clientId,
      clientSecret,
      drive.oauthRedirectUri,
    );
    oauth2Client.setCredentials({ refresh_token: refreshToken });

    return {
      mode: 'oauth',
      canWrite: true,
      authClient: oauth2Client,
      detail: 'Authenticated via OAuth2 refresh token. Read and write enabled.',
    };
  }

  if (effectiveMode === 'api-key') {
    if (!drive.apiKey) {
      throw new DriveAuthError(
        'API Key auth mode requires GOOGLE_DRIVE_API_KEY to be configured.',
      );
    }

    return {
      mode: 'api-key',
      canWrite: false,
      authClient: drive.apiKey,
      detail:
        'Authenticated via API Key (read-only). Can inspect and download public files, but cannot upload back to Google Drive.',
    };
  }

  throw new DriveAuthError(
    'No Google Drive credentials configured. Set GOOGLE_SERVICE_ACCOUNT_JSON / GOOGLE_SERVICE_ACCOUNT_KEY_FILE (read/write), GOOGLE_OAUTH_CLIENT_ID + GOOGLE_OAUTH_CLIENT_SECRET + GOOGLE_OAUTH_REFRESH_TOKEN (read/write), or GOOGLE_DRIVE_API_KEY (read-only).',
  );
}
