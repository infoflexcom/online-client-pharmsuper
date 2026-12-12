import { resolve } from 'node:path';
import { editions, type StoreSettings } from '../../shared/src/contracts.js';
import { AppError } from './errors.js';
import type { LogLevel } from './logger.js';

export interface Config {
  databasePath: string;
  port: number;
  sessionMinutes: number;
  tls?: { certPath: string; keyPath: string };
  logLevel: LogLevel;
  initialSettings: StoreSettings;
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const path = (env.INFOFLEX_DB_PATH ?? 'data/infoflex.sqlite').trim();
  const port = env.INFOFLEX_PORT ?? '4310';
  const sessionMinutes = env.INFOFLEX_SESSION_MINUTES ?? '30';
  const certPath = env.INFOFLEX_TLS_CERT_PATH;
  const keyPath = env.INFOFLEX_TLS_KEY_PATH;
  const logLevel = env.INFOFLEX_LOG_LEVEL ?? 'info';
  const edition = editions.find((e) => e === (env.INFOFLEX_EDITION ?? 'PHARM_MART'));
  const currencyCode = env.INFOFLEX_CURRENCY ?? 'NGN';
  const minorDigits = env.INFOFLEX_MINOR_DIGITS ?? '2';

  if (!path || path === ':memory:' || /^[\\/]{2}/.test(path)) throw new AppError('INVALID_DB_PATH');
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw new AppError('INVALID_PORT');
  if (!/^[1-9]\d{0,2}$/.test(sessionMinutes) || Number(sessionMinutes) > 720) throw new AppError('INVALID_SESSION_TIMEOUT');
  if (Boolean(certPath) !== Boolean(keyPath)) throw new AppError('INVALID_TLS');
  if (logLevel !== 'info' && logLevel !== 'error') throw new AppError('INVALID_LOG_LEVEL');
  if (!edition) throw new AppError('INVALID_EDITION');
  if (!/^[A-Z]{3}$/.test(currencyCode)) throw new AppError('INVALID_CURRENCY');
  if (!/^[0-4]$/.test(minorDigits)) throw new AppError('INVALID_MINOR_DIGITS');

  return {
    databasePath: resolve(path),
    port: Number(port),
    sessionMinutes: Number(sessionMinutes),
    ...(certPath && keyPath ? { tls: { certPath, keyPath } } : {}),
    logLevel,
    initialSettings: { edition, currencyCode, minorDigits: Number(minorDigits) },
  };
}
