export type ErrorCode =
  | 'VALIDATION'
  | 'FLOW_INVALID'
  | 'FLOW_NOT_FOUND'
  | 'FLOW_ALREADY_EXISTS'
  | 'SESSION_NOT_FOUND'
  | 'SESSION_NOT_AWAITING'
  | 'FLOW_STEP_LIMIT'
  | 'WEBHOOK_FAILED'
  | 'WEBHOOK_LIMIT'
  | 'VARIABLE_TOO_LARGE'
  | 'NOT_FOUND'
  | 'INTERNAL';

/** Erro de negócio esperado. `code` é estável e é o que a camada HTTP mapeia para status. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }
}

export const isAppError = (value: unknown): value is AppError => value instanceof AppError;
