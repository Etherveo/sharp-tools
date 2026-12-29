import { describe, expect, it } from 'vitest';
import {
  buildDriveFileUrl,
  buildDriveFolderUrl,
  parseDriveLink,
} from '../src/drive/parser.js';
import { ValidationError } from '../src/utils/errors.js';

const SAMPLE_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz_01-23';

describe('Google Drive link parser', () => {
  it('parses folder URLs and variations', () => {
    const urls = [
      `https://drive.google.com/drive/folders/${SAMPLE_ID}`,
      `https://drive.google.com/drive/u/0/folders/${SAMPLE_ID}`,
      `https://drive.google.com/drive/folders/${SAMPLE_ID}?usp=sharing`,
      `https://drive.google.com/drive/u/2/folders/${SAMPLE_ID}?usp=drive_link`,
      `https://drive.google.com/drive/mobile/folders/${SAMPLE_ID}`,
      `https://drive.google.com/mobile/folders/${SAMPLE_ID}?usp=sharing`,
    ];

    for (const url of urls) {
      const parsed = parseDriveLink(url);
      expect(parsed.id).toBe(SAMPLE_ID);
      expect(parsed.hintType).toBe('folder');
      expect(parsed.rawInput).toBe(url);
    }
  });

  it('parses file URLs and docs.google.com variations', () => {
    const urls = [
      `https://drive.google.com/file/d/${SAMPLE_ID}/view`,
      `https://drive.google.com/file/d/${SAMPLE_ID}/view?usp=sharing`,
      `https://drive.google.com/file/d/${SAMPLE_ID}/edit`,
      `https://drive.google.com/file/d/${SAMPLE_ID}/preview`,
      `https://drive.google.com/u/0/file/d/${SAMPLE_ID}/view`,
      `https://docs.google.com/file/d/${SAMPLE_ID}/view`,
      `https://docs.google.com/document/d/${SAMPLE_ID}/edit`,
      `https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit`,
      `https://docs.google.com/presentation/d/${SAMPLE_ID}/preview`,
    ];

    for (const url of urls) {
      const parsed = parseDriveLink(url);
      expect(parsed.id).toBe(SAMPLE_ID);
      expect(parsed.hintType).toBe('file');
    }
  });

  it('parses open?id= URLs', () => {
    const url = `https://drive.google.com/open?id=${SAMPLE_ID}`;
    const parsed = parseDriveLink(url);
    expect(parsed.id).toBe(SAMPLE_ID);
    expect(parsed.hintType).toBe('unknown');

    const withExtra = `https://drive.google.com/open?authuser=0&id=${SAMPLE_ID}`;
    expect(parseDriveLink(withExtra).id).toBe(SAMPLE_ID);
  });

  it('parses uc?id=&export=download URLs', () => {
    const url = `https://drive.google.com/uc?id=${SAMPLE_ID}&export=download`;
    const parsed = parseDriveLink(url);
    expect(parsed.id).toBe(SAMPLE_ID);
    expect(parsed.hintType).toBe('file');

    const reordered = `https://drive.google.com/uc?export=download&id=${SAMPLE_ID}`;
    expect(parseDriveLink(reordered).id).toBe(SAMPLE_ID);
  });

  it('parses plain Drive IDs (alphanumeric, hyphen, underscore, length >= 10)', () => {
    const ids = [
      '1234567890',
      SAMPLE_ID,
      'abc_DEF-1234567890',
      'a'.repeat(44),
    ];

    for (const id of ids) {
      const parsed = parseDriveLink(id);
      expect(parsed.id).toBe(id);
      expect(parsed.hintType).toBe('unknown');
    }
  });

  it('rejects empty strings, non-Drive URLs, malformed short IDs, and unsupported paths', () => {
    const invalidInputs = [
      '',
      '   ',
      'short123',
      'https://example.com/drive/folders/1AbCdEfGhIjKlMnOp',
      'https://drive.google.com/drive/folders/short',
      'https://drive.google.com/open',
      'https://drive.google.com/uc?export=download',
      'https://drive.google.com/drive/my-drive',
      'https://docs.google.com/unsupported/path',
      'ftp://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view',
      'not a url at all!',
    ];

    for (const bad of invalidInputs) {
      expect(() => parseDriveLink(bad)).toThrow(ValidationError);
    }
  });

  it('builds valid folder and file URLs from IDs', () => {
    expect(buildDriveFolderUrl(SAMPLE_ID)).toBe(
      `https://drive.google.com/drive/folders/${SAMPLE_ID}`,
    );
    expect(buildDriveFileUrl(SAMPLE_ID)).toBe(
      `https://drive.google.com/file/d/${SAMPLE_ID}/view`,
    );
    expect(() => buildDriveFolderUrl('bad')).toThrow(ValidationError);
    expect(() => buildDriveFileUrl('bad')).toThrow(ValidationError);
  });
});
