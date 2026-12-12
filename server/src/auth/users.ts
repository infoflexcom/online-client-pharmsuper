import type { DatabaseSync } from 'node:sqlite';
import type { StaffAccount } from '../../../shared/src/auth.js';
import { transaction } from '../db/connection.js';
import { hashPassword } from '../db/credentials.js';
import { AppError } from '../errors.js';
import { audit } from './audit.js';
import * as validate from './validation.js';

// Never return full user rows. In particular the PHC string is server-only.
const projection = `SELECT u.id, u.username, display_name AS displayName, r.code AS role,
  is_active AS isActive, locked_until_ms AS lockedUntil, last_login_ms AS lastLogin
  FROM users u JOIN roles r ON r.id = u.role_id`;

type AccountRow = Omit<StaffAccount, 'isActive'> & { isActive: number };

function toAccount(row: AccountRow, now: number): StaffAccount {
  return {
    ...row,
    isActive: row.isActive === 1,
    lockedUntil: row.lockedUntil && row.lockedUntil > now ? row.lockedUntil : null,
  };
}

export function listUsers(db: DatabaseSync, now: number) {
  const rows = db.prepare(`${projection} ORDER BY display_name COLLATE NOCASE, u.id`).all() as AccountRow[];
  return rows.map((row) => toAccount(row, now));
}

function findUser(db: DatabaseSync, id: number, now: number) {
  const row = db.prepare(`${projection} WHERE u.id = ?`).get(id) as AccountRow | undefined;
  if (!row) throw new AppError('NOT_FOUND');
  return toAccount(row, now);
}

function checkUsername(db: DatabaseSync, username: string, exceptId = 0) {
  if (db.prepare('SELECT 1 FROM users WHERE username = ? AND id <> ?').get(username, exceptId)) {
    throw new AppError('USERNAME_TAKEN');
  }
}

async function prepareNewAccount(input: unknown) {
  const data = validate.fields(input, ['username', 'displayName', 'role', 'password']);
  return {
    username: validate.username(data.username),
    displayName: validate.displayName(data.displayName),
    role: validate.role(data.role),
    encoded: await hashPassword(validate.newPassword(data.password)),
  };
}

function insertUser(db: DatabaseSync, account: Awaited<ReturnType<typeof prepareNewAccount>>, creator: number | null) {
  checkUsername(db, account.username);
  const result = db.prepare(`
    INSERT INTO users (username, display_name, role_id, password_hash, created_by)
    VALUES (?, ?, (SELECT id FROM roles WHERE code = ?), ?, ?)
  `).run(account.username, account.displayName, account.role, account.encoded, creator);
  return Number(result.lastInsertRowid);
}

// Local provisioning only. There is deliberately no HTTP route to this function.
export async function initialiseAdmin(db: DatabaseSync, storeName: string, input: {
  username: string; displayName: string; password: string;
}) {
  const store = validate.displayName(storeName);
  const account = await prepareNewAccount({ ...input, role: 'ADMIN' });
  transaction(db, () => {
    if (db.prepare('SELECT 1 FROM users LIMIT 1').get()) throw new AppError('ADMIN_EXISTS');
    const id = insertUser(db, account, null);
    db.prepare('UPDATE store_settings SET store_name = ? WHERE id = 1').run(store);
    audit(db, 'ADMIN_INITIALISED', id);
  });
}

// Re-authorise after every asynchronous hash, just before the synchronous write.
export async function createUser(db: DatabaseSync, input: unknown, currentAdmin: () => number) {
  const account = await prepareNewAccount(input);
  const actor = currentAdmin();
  return transaction(db, () => {
    const id = insertUser(db, account, actor);
    audit(db, 'USER_CREATED', actor, id);
    return findUser(db, id, Date.now());
  });
}

export function editUser(db: DatabaseSync, actor: number, id: number, input: unknown, now: number) {
  const data = validate.fields(input, ['username', 'displayName', 'role', 'isActive']);
  return transaction(db, () => {
    const old = findUser(db, id, now);
    const username = 'username' in data ? validate.username(data.username) : old.username;
    const displayName = 'displayName' in data ? validate.displayName(data.displayName) : old.displayName;
    const role = 'role' in data ? validate.role(data.role) : old.role;
    const active = 'isActive' in data ? data.isActive : old.isActive;
    if (typeof active !== 'boolean') throw new AppError('INVALID_REQUEST');
    if (id === actor && (!active || role !== 'ADMIN')) throw new AppError('SELF_ACCESS_CHANGE');
    checkUsername(db, username, id);
    db.prepare(`UPDATE users SET username = ?, display_name = ?, role_id = (SELECT id FROM roles WHERE code = ?),
                is_active = ? WHERE id = ?`).run(username, displayName, role, Number(active), id);
    if (username !== old.username || displayName !== old.displayName) audit(db, 'USER_EDITED', actor, id);
    if (role !== old.role) audit(db, 'USER_ROLE_CHANGED', actor, id);
    if (active !== old.isActive) audit(db, active ? 'USER_ENABLED' : 'USER_DISABLED', actor, id);
    return findUser(db, id, now);
  });
}

export async function resetPassword(db: DatabaseSync, id: number, input: unknown, currentAdmin: () => number) {
  const { password } = validate.fields(input, ['password']);
  const encoded = await hashPassword(validate.newPassword(password));
  const actor = currentAdmin();
  transaction(db, () => {
    const updated = db.prepare(`UPDATE users SET password_hash = ?, failed_attempts = 0,
                                locked_until_ms = NULL WHERE id = ?`).run(encoded, id);
    if (!updated.changes) throw new AppError('NOT_FOUND');
    audit(db, 'USER_PASSWORD_RESET', actor, id);
  });
}
