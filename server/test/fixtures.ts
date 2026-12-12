import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { Edition } from '../../shared/src/contracts.js';
import { readConfig } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';

export const defaults = readConfig({}).initialSettings;

export function testStore(t: TestContext, edition: Edition = defaults.edition) {
  const db = openDatabase(':memory:');
  t.after(() => { if (db.isOpen) db.close(); });
  migrate(db, { ...defaults, edition });
  return db;
}

export function tempDirectory(t: TestContext): string {
  const path = mkdtempSync(join(tmpdir(), 'infoflex-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
