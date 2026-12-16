/**
 * Errors the application layer raises; the error-handler middleware turns them into JSON
 * responses. messageAr, when set, is the Arabic text the apps show as-is.
 */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 502 | 503 = 500,
    readonly details?: unknown,
    readonly messageAr?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Sign in again', code = 'unauthorized') {
    super(code, message, 401, undefined, 'لازم تسجّل الدخول من جديد');
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends AppError {
  constructor(code: string, message: string, messageAr?: string) {
    super(code, message, 403, undefined, messageAr);
    this.name = 'ForbiddenError';
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super('validation_error', message, 400, details);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super('not_found', message, 404);
    this.name = 'NotFoundError';
  }
}
