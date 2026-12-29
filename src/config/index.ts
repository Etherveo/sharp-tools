import 'dotenv/config';
import { z } from 'zod';

const optionalString = z
  .string()
  .optional()
  .transform((val) => {
    if (val === undefined) {
      return undefined;
    }
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  });

const positiveInt = (fallback: number, max?: number) =>
  z
    .string()
    .optional()
    .transform((val) => (val === undefined || val.trim() === '' ? fallback : Number(val)))
    .refine((num) => Number.isInteger(num) && num >= 1 && (max === undefined || num <= max), {
      message:
        max === undefined
          ? 'Expected a positive integer'
          : `Expected an integer between 1 and ${max}`,
    });

const boundedInt = (fallback: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((val) => (val === undefined || val.trim() === '' ? fallback : Number(val)))
    .refine((num) => Number.isInteger(num) && num >= min && num <= max, {
      message: `Expected an integer between ${min} and ${max}`,
    });

const envSchema = z.object({
  PORT: boundedInt(3000, 1, 65535),
  HOST: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : '0.0.0.0')),
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .optional()
    .transform((val) => val ?? 'development'),
  BASE_URL: z
    .string()
    .optional()
    .transform((val) =>
      val && val.trim().length > 0 ? val.trim().replace(/\/+$/, '') : 'http://localhost:3000',
    ),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .optional()
    .transform((val) => val ?? 'info'),

  MAX_FILE_SIZE_MB: positiveInt(25, 1024),
  MAX_BATCH_FILES: positiveInt(50, 1000),
  MAX_INPUT_PIXELS: positiveInt(100_000_000),
  MAX_DIMENSION: positiveInt(16_384, 65_536),
  MAX_CONCURRENCY: positiveInt(4, 64),
  DEFAULT_QUALITY: boundedInt(80, 1, 100),
  DEFAULT_EFFORT: boundedInt(4, 0, 9),

  CACHE_DIR: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : './.cache')),
  OUTPUT_DIR: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : './output')),
  SOURCE_DIR: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : './assets')),
  TEMP_DIR: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : './.tmp')),
  CACHE_MAX_ITEMS: positiveInt(200, 100_000),
  CACHE_TTL_MS: positiveInt(3_600_000),

  CORS_ORIGIN: z
    .string()
    .optional()
    .transform((val): '*' | readonly string[] => {
      if (!val || val.trim() === '' || val.trim() === '*') {
        return '*';
      }
      const list = val
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      return list.length === 0 ? '*' : list;
    }),
  API_KEY: optionalString,
  RATE_LIMIT_MAX: positiveInt(100),
  RATE_LIMIT_WINDOW_MS: positiveInt(60_000),
  TRANSFORM_URL_ALLOWLIST: z
    .string()
    .optional()
    .transform((val): readonly string[] => {
      if (!val || val.trim() === '') {
        return [];
      }
      return val
        .split(',')
        .map((item) => item.trim().toLowerCase().replace(/\.+$/, ''))
        .filter((item) => item.length > 0);
    }),

  GOOGLE_DRIVE_AUTH_MODE: z
    .enum(['auto', 'service-account', 'oauth', 'api-key', 'none'])
    .optional()
    .transform((val) => val ?? 'auto'),
  GOOGLE_SERVICE_ACCOUNT_KEY_FILE: optionalString,
  GOOGLE_SERVICE_ACCOUNT_JSON: optionalString,
  GOOGLE_OAUTH_CLIENT_ID: optionalString,
  GOOGLE_OAUTH_CLIENT_SECRET: optionalString,
  GOOGLE_OAUTH_REDIRECT_URI: z
    .string()
    .optional()
    .transform((val) =>
      val && val.trim().length > 0
        ? val.trim()
        : 'http://localhost:3000/oauth2callback',
    ),
  GOOGLE_OAUTH_REFRESH_TOKEN: optionalString,
  GOOGLE_DRIVE_API_KEY: optionalString,
  GOOGLE_DRIVE_DEFAULT_OUTPUT_FOLDER: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : 'output')),
});

export type DriveAuthConfigMode = 'auto' | 'service-account' | 'oauth' | 'api-key' | 'none';

export interface AppDriveConfig {
  readonly authMode: DriveAuthConfigMode;
  readonly serviceAccountKeyFile?: string;
  readonly serviceAccountJson?: string;
  readonly oauthClientId?: string;
  readonly oauthClientSecret?: string;
  readonly oauthRedirectUri: string;
  readonly oauthRefreshToken?: string;
  readonly apiKey?: string;
  readonly defaultOutputFolder: string;
}

export interface AppConfig {
  readonly port: number;
  readonly host: string;
  readonly nodeEnv: 'development' | 'production' | 'test';
  readonly baseUrl: string;
  readonly logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  readonly maxFileSizeMb: number;
  readonly maxFileSizeBytes: number;
  readonly maxBatchFiles: number;
  readonly maxInputPixels: number;
  readonly maxDimension: number;
  readonly maxConcurrency: number;
  readonly defaultQuality: number;
  readonly defaultEffort: number;
  readonly cacheDir: string;
  readonly outputDir: string;
  readonly sourceDir: string;
  readonly tempDir: string;
  readonly cacheMaxItems: number;
  readonly cacheTtlMs: number;
  readonly corsOrigin: '*' | readonly string[];
  readonly apiKey?: string;
  readonly rateLimitMax: number;
  readonly rateLimitWindowMs: number;
  readonly transformUrlAllowlist: readonly string[];
  readonly drive: AppDriveConfig;
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

export function loadConfig(
  envOverride?: Record<string, string | undefined>,
): Readonly<AppConfig> {
  const source = envOverride ?? process.env;
  const parsed = envSchema.parse({
    PORT: source.PORT,
    HOST: source.HOST,
    NODE_ENV: source.NODE_ENV,
    BASE_URL: source.BASE_URL,
    LOG_LEVEL: source.LOG_LEVEL,
    MAX_FILE_SIZE_MB: source.MAX_FILE_SIZE_MB,
    MAX_BATCH_FILES: source.MAX_BATCH_FILES,
    MAX_INPUT_PIXELS: source.MAX_INPUT_PIXELS,
    MAX_DIMENSION: source.MAX_DIMENSION,
    MAX_CONCURRENCY: source.MAX_CONCURRENCY,
    DEFAULT_QUALITY: source.DEFAULT_QUALITY,
    DEFAULT_EFFORT: source.DEFAULT_EFFORT,
    CACHE_DIR: source.CACHE_DIR,
    OUTPUT_DIR: source.OUTPUT_DIR,
    SOURCE_DIR: source.SOURCE_DIR,
    TEMP_DIR: source.TEMP_DIR,
    CACHE_MAX_ITEMS: source.CACHE_MAX_ITEMS,
    CACHE_TTL_MS: source.CACHE_TTL_MS,
    CORS_ORIGIN: source.CORS_ORIGIN,
    API_KEY: source.API_KEY,
    RATE_LIMIT_MAX: source.RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_MS: source.RATE_LIMIT_WINDOW_MS,
    TRANSFORM_URL_ALLOWLIST: source.TRANSFORM_URL_ALLOWLIST,
    GOOGLE_DRIVE_AUTH_MODE: source.GOOGLE_DRIVE_AUTH_MODE,
    GOOGLE_SERVICE_ACCOUNT_KEY_FILE: source.GOOGLE_SERVICE_ACCOUNT_KEY_FILE,
    GOOGLE_SERVICE_ACCOUNT_JSON: source.GOOGLE_SERVICE_ACCOUNT_JSON,
    GOOGLE_OAUTH_CLIENT_ID: source.GOOGLE_OAUTH_CLIENT_ID,
    GOOGLE_OAUTH_CLIENT_SECRET: source.GOOGLE_OAUTH_CLIENT_SECRET,
    GOOGLE_OAUTH_REDIRECT_URI: source.GOOGLE_OAUTH_REDIRECT_URI,
    GOOGLE_OAUTH_REFRESH_TOKEN: source.GOOGLE_OAUTH_REFRESH_TOKEN,
    GOOGLE_DRIVE_API_KEY: source.GOOGLE_DRIVE_API_KEY,
    GOOGLE_DRIVE_DEFAULT_OUTPUT_FOLDER: source.GOOGLE_DRIVE_DEFAULT_OUTPUT_FOLDER,
  });

  const cfg: AppConfig = {
    port: parsed.PORT,
    host: parsed.HOST,
    nodeEnv: parsed.NODE_ENV,
    baseUrl: parsed.BASE_URL,
    logLevel: parsed.LOG_LEVEL,
    maxFileSizeMb: parsed.MAX_FILE_SIZE_MB,
    maxFileSizeBytes: parsed.MAX_FILE_SIZE_MB * 1024 * 1024,
    maxBatchFiles: parsed.MAX_BATCH_FILES,
    maxInputPixels: parsed.MAX_INPUT_PIXELS,
    maxDimension: parsed.MAX_DIMENSION,
    maxConcurrency: parsed.MAX_CONCURRENCY,
    defaultQuality: parsed.DEFAULT_QUALITY,
    defaultEffort: parsed.DEFAULT_EFFORT,
    cacheDir: parsed.CACHE_DIR,
    outputDir: parsed.OUTPUT_DIR,
    sourceDir: parsed.SOURCE_DIR,
    tempDir: parsed.TEMP_DIR,
    cacheMaxItems: parsed.CACHE_MAX_ITEMS,
    cacheTtlMs: parsed.CACHE_TTL_MS,
    corsOrigin: parsed.CORS_ORIGIN,
    apiKey: parsed.API_KEY,
    rateLimitMax: parsed.RATE_LIMIT_MAX,
    rateLimitWindowMs: parsed.RATE_LIMIT_WINDOW_MS,
    transformUrlAllowlist: parsed.TRANSFORM_URL_ALLOWLIST,
    drive: {
      authMode: parsed.GOOGLE_DRIVE_AUTH_MODE,
      serviceAccountKeyFile: parsed.GOOGLE_SERVICE_ACCOUNT_KEY_FILE,
      serviceAccountJson: parsed.GOOGLE_SERVICE_ACCOUNT_JSON,
      oauthClientId: parsed.GOOGLE_OAUTH_CLIENT_ID,
      oauthClientSecret: parsed.GOOGLE_OAUTH_CLIENT_SECRET,
      oauthRedirectUri: parsed.GOOGLE_OAUTH_REDIRECT_URI,
      oauthRefreshToken: parsed.GOOGLE_OAUTH_REFRESH_TOKEN,
      apiKey: parsed.GOOGLE_DRIVE_API_KEY,
      defaultOutputFolder: parsed.GOOGLE_DRIVE_DEFAULT_OUTPUT_FOLDER,
    },
  };

  return deepFreeze(cfg);
}

export const config: Readonly<AppConfig> = loadConfig();
