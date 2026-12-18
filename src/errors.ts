export interface ToolError {
  code: string;
  message: string;
  details?: string;
}

export class AdbError extends Error {
  readonly code: string;
  readonly details?: string;

  constructor(code: string, message: string, details?: string) {
    super(message);
    this.name = 'AdbError';
    this.code = code;
    this.details = details;
  }
}

export function truncate(value: string, max = 2000): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}… (${value.length - max} more characters)`;
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

export function toToolError(error: unknown): ToolError {
  if (error instanceof AdbError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: truncate(error.details) } : {}),
    };
  }

  if (error instanceof Error) {
    return {
      code: 'INTERNAL_ERROR',
      message: truncate(error.message),
    };
  }

  return {
    code: 'INTERNAL_ERROR',
    message: truncate(String(error)),
  };
}
