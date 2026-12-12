import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import type { DatabaseSync } from 'node:sqlite';
import { Writable } from 'node:stream';
import en from '../../../shared/resources/en.json' with { type: 'json' };
import { AppError } from '../errors.js';
import { initialiseAdmin } from './users.js';

export async function setupAdministrator(db: DatabaseSync) {
  if (db.prepare('SELECT 1 FROM users LIMIT 1').get()) throw new AppError('ADMIN_EXISTS');
  if (!stdin.isTTY || !stdout.isTTY) throw new AppError('TERMINAL_REQUIRED');
  const prompts = en.setup;
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) stdout.write(chunk);
      done();
    },
  });
  const ui = createInterface({ input: stdin, output, historySize: 0, terminal: true });
  const hidden = async (label: string) => {
    stdout.write(label);
    muted = true;
    try {
      return await ui.question('');
    } finally {
      muted = false;
      stdout.write('\n');
    }
  };
  try {
    const storeName = await ui.question(prompts.storeName);
    const username = await ui.question(prompts.username);
    const displayName = await ui.question(prompts.displayName);
    const password = await hidden(prompts.password);
    if (password !== await hidden(prompts.confirm)) throw new AppError('PASSWORD_MISMATCH');
    await initialiseAdmin(db, storeName, { username, displayName, password });
  } finally {
    ui.close();
  }
}
