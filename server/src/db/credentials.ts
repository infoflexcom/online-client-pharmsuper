import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Algorithm, hash, verify } from '@node-rs/argon2';
import { AppError } from '../errors.js';

export async function hashPassword(password: string): Promise<string> {
  if (!password.length) throw new AppError('EMPTY_CREDENTIAL');
  return hash(password, {
    algorithm: Algorithm.Argon2id,
    salt: randomBytes(16),
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

export function verifyPassword(encoded: string, password: string): Promise<boolean> {
  return verify(encoded, password);
}

// Installer boundary only. No credentials are embedded in a seed, command line or .env.
export async function provisionMasterPassword(db: DatabaseSync, password: string): Promise<boolean> {
  const encoded = await hashPassword(password);
  const result = db.prepare(`
    UPDATE store_settings SET master_password_hash = ?
    WHERE id = 1 AND master_password_hash IS NULL
  `).run(encoded);
  return result.changes === 1;
}

export async function verifyMasterPassword(db: DatabaseSync, password: string): Promise<boolean> {
  const row = db.prepare('SELECT master_password_hash FROM store_settings WHERE id = 1').get();
  return typeof row?.master_password_hash === 'string' && verifyPassword(row.master_password_hash, password);
}
