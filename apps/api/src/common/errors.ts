import { HttpException } from '@nestjs/common';

/** Domain error with a stable machine-readable code. */
export class AppError extends HttpException {
  constructor(status: number, public readonly code: string, message?: string) {
    super({ statusCode: status, code, message: message ?? code }, status);
  }
}

export const notFound = (code = 'NOT_FOUND', msg?: string) => new AppError(404, code, msg);
export const conflict = (code: string, msg?: string) => new AppError(409, code, msg);
export const badRequest = (code: string, msg?: string) => new AppError(400, code, msg);
export const unauthorized = (code = 'UNAUTHORIZED', msg?: string) => new AppError(401, code, msg);
export const paymentRequired = (code: string, msg?: string) => new AppError(402, code, msg);

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function requireUuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw badRequest('INVALID_INPUT', `${field} must be a UUID`);
  return value;
}
