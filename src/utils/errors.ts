export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(
    message: string,
    code = 'INTERNAL_ERROR',
    statusCode = 500,
    details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}

export class UnsupportedMediaError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'UNSUPPORTED_MEDIA_TYPE', 415, details);
  }
}

export class SecurityError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'SECURITY_ERROR', 403, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'NOT_FOUND', 404, details);
  }
}

export class DriveAuthError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'DRIVE_AUTH_ERROR', 401, details);
  }
}

export class DriveReadOnlyError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'DRIVE_READ_ONLY', 403, details);
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
