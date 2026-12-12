import { backup, DatabaseSync } from 'node:sqlite';
import { chmod, mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AppError } from '../errors.js';

const keep = 30;

export async function createDatabaseBackup(source: DatabaseSync, databasePath: string, now = Date.now()) {
  if (!databasePath || databasePath === ':memory:') throw new AppError('BACKUP_FAILED');
  const directory = join(dirname(databasePath), 'backups');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stamp = new Date(now).toISOString().replaceAll(':', '-').replaceAll('.', '-');
  const destination = join(directory, `infoflex-${stamp}.sqlite`);
  await backup(source, destination);
  await chmod(destination, 0o600).catch(() => undefined);
  const names = (await readdir(directory)).filter((name) => /^infoflex-\d{4}-\d\d-\d\dT.*\.sqlite$/.test(name)).sort().reverse();
  await Promise.all(names.slice(keep).map((name) => rm(join(directory, name), { force: true })));
  return { fileName: destination.split(/[\\/]/).pop()!, createdAt: new Date(now).toISOString(), retained: Math.min(names.length, keep) };
}

export function backupFilePath(databasePath: string, fileName: string) {
  if (!/^infoflex-\d{4}-\d\d-\d\dT[\d-]+Z\.sqlite$/.test(fileName)) throw new AppError('NOT_FOUND');
  return join(dirname(databasePath), 'backups', fileName);
}
