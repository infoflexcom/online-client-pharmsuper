import { roles, type Role } from '../../../shared/src/contracts.js';
import { AppError } from '../errors.js';

export function fields(input: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !Object.keys(input).length || Object.keys(input).some((key) => !keys.includes(key))) {
    throw new AppError('INVALID_REQUEST');
  }
  return input as Record<string, unknown>;
}

export function username(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,39}$/.test(value.trim())) {
    throw new AppError('INVALID_USERNAME');
  }
  return value.trim();
}

export function displayName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80 || /\p{Cc}/u.test(value)) {
    throw new AppError('INVALID_DISPLAY_NAME');
  }
  return value.trim();
}

export function role(value: unknown): Role {
  const result = roles.find((code) => code === value);
  if (!result) throw new AppError('INVALID_ROLE');
  return result;
}

export function newPassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < 12 || value.length > 128 || !value.trim()) {
    throw new AppError('INVALID_PASSWORD');
  }
  return value;
}
