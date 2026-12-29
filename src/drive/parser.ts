import { ValidationError } from '../utils/errors.js';
import type { DriveLinkType, ParsedDriveLink } from './types.js';

const DRIVE_ID_REGEX = /^[A-Za-z0-9_-]{10,128}$/;

const FOLDER_PATH_REGEX = /^\/drive\/(?:u\/\d+\/)?(?:mobile\/)?folders\/([^/]+)(?:\/|$)/i;
const MOBILE_FOLDER_PATH_REGEX = /^\/mobile\/folders\/([^/]+)(?:\/|$)/i;
const DRIVE_FILE_PATH_REGEX = /^\/(?:u\/\d+\/)?file\/d\/([^/]+)(?:\/|$)/i;
const DOCS_FILE_PATH_REGEX =
  /^\/(?:u\/\d+\/)?(?:document|spreadsheets|presentation|drawings|forms|file)\/d\/([^/]+)(?:\/|$)/i;
const OPEN_PATH_REGEX = /^\/open\/?$/i;
const UC_PATH_REGEX = /^\/uc\/?$/i;

function assertValidDriveId(id: string, rawInput: string): string {
  const cleaned = id.trim();
  if (!DRIVE_ID_REGEX.test(cleaned)) {
    throw new ValidationError(
      'Invalid Google Drive file or folder ID format. Expected 10 to 128 characters containing only letters, numbers, hyphens, or underscores.',
      { rawInput, extractedId: cleaned },
    );
  }
  return cleaned;
}

function makeResult(id: string, hintType: DriveLinkType, rawInput: string): ParsedDriveLink {
  return {
    id: assertValidDriveId(id, rawInput),
    hintType,
    rawInput,
  };
}

export function parseDriveLink(rawInput: string): ParsedDriveLink {
  if (typeof rawInput !== 'string') {
    throw new ValidationError('Google Drive link or ID must be a string.');
  }

  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    throw new ValidationError('Google Drive link or ID cannot be empty.');
  }

  // Format 5: Plain Drive ID
  if (DRIVE_ID_REGEX.test(trimmed)) {
    return {
      id: trimmed,
      hintType: 'unknown',
      rawInput: trimmed,
    };
  }

  // Reject bare strings that are clearly not URLs
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new ValidationError(
      'Invalid Google Drive link or ID. Provide a full https://drive.google.com/... URL or a valid Drive ID.',
      { rawInput: trimmed },
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    throw new ValidationError('Malformed Google Drive URL.', { rawInput: trimmed });
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new ValidationError('Google Drive URL must use http or https protocol.', {
      rawInput: trimmed,
      protocol: parsedUrl.protocol,
    });
  }

  const hostname = parsedUrl.hostname.toLowerCase().replace(/\.+$/, '');
  const pathname = parsedUrl.pathname;

  if (hostname === 'drive.google.com') {
    // Format 1: Folder URL
    const folderMatch =
      FOLDER_PATH_REGEX.exec(pathname) ?? MOBILE_FOLDER_PATH_REGEX.exec(pathname);
    if (folderMatch?.[1]) {
      return makeResult(folderMatch[1], 'folder', trimmed);
    }

    // Format 2: File URL
    const fileMatch = DRIVE_FILE_PATH_REGEX.exec(pathname);
    if (fileMatch?.[1]) {
      return makeResult(fileMatch[1], 'file', trimmed);
    }

    // Format 3: Open URL
    if (OPEN_PATH_REGEX.test(pathname)) {
      const id = parsedUrl.searchParams.get('id');
      if (!id) {
        throw new ValidationError('Google Drive open URL is missing the "id" query parameter.', {
          rawInput: trimmed,
        });
      }
      return makeResult(id, 'unknown', trimmed);
    }

    // Format 4: UC download URL
    if (UC_PATH_REGEX.test(pathname)) {
      const id = parsedUrl.searchParams.get('id');
      if (!id) {
        throw new ValidationError('Google Drive uc URL is missing the "id" query parameter.', {
          rawInput: trimmed,
        });
      }
      return makeResult(id, 'file', trimmed);
    }

    throw new ValidationError(
      'Unsupported Google Drive URL path. Expected a folder URL, file/d URL, open?id= URL, or uc?id= URL.',
      { rawInput: trimmed, pathname },
    );
  }

  if (hostname === 'docs.google.com') {
    const docsMatch = DOCS_FILE_PATH_REGEX.exec(pathname);
    if (docsMatch?.[1]) {
      return makeResult(docsMatch[1], 'file', trimmed);
    }

    throw new ValidationError(
      'Unsupported docs.google.com URL path. Expected a path containing /d/<ID>.',
      { rawInput: trimmed, pathname },
    );
  }

  throw new ValidationError(
    `Unsupported domain "${hostname}". Only drive.google.com and docs.google.com URLs or plain Drive IDs are accepted.`,
    { rawInput: trimmed, hostname },
  );
}

export function buildDriveFolderUrl(id: string): string {
  const validId = assertValidDriveId(id, id);
  return `https://drive.google.com/drive/folders/${encodeURIComponent(validId)}`;
}

export function buildDriveFileUrl(id: string): string {
  const validId = assertValidDriveId(id, id);
  return `https://drive.google.com/file/d/${encodeURIComponent(validId)}/view`;
}
