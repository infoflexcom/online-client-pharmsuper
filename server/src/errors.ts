import en from '../../shared/resources/en.json' with { type: 'json' };

export type ErrorCode = keyof typeof en.errors;

export class AppError extends Error {
  readonly retryAfter: number | undefined;

  constructor(readonly code: ErrorCode, options?: ErrorOptions & { retryAfter?: number }) {
    super(en.errors[code], options);
    this.name = 'AppError';
    this.retryAfter = options?.retryAfter;
  }
}

// Reconstruct the public message from a known code. Never echo a driver error,
// the exception's cause, a request body or a stack trace to a client or log.
export function safeError(error: unknown) {
  const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
  return { code, message: en.errors[code] };
}
