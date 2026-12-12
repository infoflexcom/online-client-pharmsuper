import { copyFile, rename, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AppError } from '../errors.js';

/** Offline maintenance restore. Call before the server opens its live database. */
export async function restoreDatabaseBackup(sourcePath: string, targetPath: string) {
  const source = resolve(sourcePath);
  const target = resolve(targetPath);
  if (source === target || basename(source).startsWith('.restore-')) throw new AppError('BACKUP_INVALID');
  let check: DatabaseSync | undefined;
  try {
    check = new DatabaseSync(source, { readOnly: true });
    if (check.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('INTEGRITY');
    const version = Number(check.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()?.version ?? 0);
    if (version < 1) throw new Error('SCHEMA');
  } catch (cause) { throw new AppError('BACKUP_INVALID', { cause }); }
  finally { check?.close(); }

  const staging = join(dirname(target), `.restore-${process.pid}-${Date.now()}.sqlite`);
  const safetyCopy = join(dirname(target), `${basename(target)}.before-restore-${Date.now()}`);
  let movedOriginal = false;
  try {
    await copyFile(source, staging);
    try { await rename(target, safetyCopy); movedOriginal = true; } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await rename(staging, target);
    await Promise.all([rm(`${target}-wal`, { force: true }), rm(`${target}-shm`, { force: true })]);
    return { safetyCopy };
  } catch (cause) {
    await rm(staging, { force: true });
    if (movedOriginal) await rename(safetyCopy, target).catch(() => undefined);
    throw new AppError('BACKUP_FAILED', { cause });
  }
}
