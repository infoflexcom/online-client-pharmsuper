import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { LoginResponse, Permission, SessionInfo, UserIdentity } from '../../../shared/src/auth.js';
import { transaction } from '../db/connection.js';
import { hashPassword, verifyPassword } from '../db/credentials.js';
import { AppError } from '../errors.js';
import { audit } from './audit.js';
import { grants } from './permissions.js';
import { fields } from './validation.js';

const failureLimit = 5;
const lockoutMs = 15 * 60_000;
const maximumSessionMs = 12 * 60 * 60_000;

type Account = UserIdentity & {
  passwordHash: string;
  active: number;
  failures: number;
  lockedUntil: number | null;
};

type SessionRow = UserIdentity & { createdAt: number; expiresAt: number };

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function sessionKey(authorization: string | undefined) {
  const token = /^Bearer ([\w-]{43})$/i.exec(authorization ?? '')?.[1];
  if (!token) throw new AppError('SIGN_IN_REQUIRED');
  return digest(token);
}

function identity({ id, username, displayName, role }: UserIdentity): UserIdentity {
  return { id, username, displayName, role };
}

export class Sessions {
  // Unknown and disabled users still pay the normal Argon2 verification cost.
  private readonly dummy = hashPassword(randomBytes(32).toString('base64url'));

  constructor(
    private readonly db: DatabaseSync,
    private readonly idleMs: number,
    readonly now: () => number = Date.now,
  ) {}

  private account(username: string) {
    return this.db.prepare(`
      SELECT u.id, username, display_name AS displayName, r.code AS role, password_hash AS passwordHash,
             is_active AS active, failed_attempts AS failures, locked_until_ms AS lockedUntil
      FROM users u JOIN roles r ON u.role_id = r.id WHERE username = ?
    `).get(username) as Account | undefined;
  }

  private expire(now: number) {
    const rows = this.db.prepare('DELETE FROM auth_sessions WHERE expires_at_ms <= ? RETURNING user_id').all(now);
    for (const row of rows) audit(this.db, 'SESSION_EXPIRED', Number(row.user_id));
  }

  async login(input: unknown): Promise<LoginResponse> {
    const { username, password } = fields(input, ['username', 'password']);
    if (typeof username !== 'string' || !username.trim() || username.length > 100 ||
        typeof password !== 'string' || !password || password.length > 128) {
      throw new AppError('INVALID_REQUEST');
    }
    const name = username.trim();
    const before = this.account(name);
    if (before?.active && before.lockedUntil && before.lockedUntil > this.now()) {
      audit(this.db, 'LOGIN_LOCKED', before.id);
      throw new AppError('ACCOUNT_LOCKED', { retryAfter: Math.ceil((before.lockedUntil - this.now()) / 1000) });
    }
    const encoded = before?.active ? before.passwordHash : await this.dummy;
    const correct = await verifyPassword(encoded, password);

    // Re-read under the write lock: attempts may overlap, and another Admin may
    // have reset the password or disabled the account during async verification.
    const result = transaction(this.db, () => {
      const user = this.account(name);
      const now = this.now();
      if (!user?.active || !before?.active || before.id !== user.id || user.passwordHash !== encoded) {
        audit(this.db, 'LOGIN_FAILED', user?.id ?? null);
        return new AppError('INVALID_CREDENTIALS');
      }
      if (user.lockedUntil !== null && user.lockedUntil > now) {
        audit(this.db, 'LOGIN_LOCKED', user.id);
        return new AppError('ACCOUNT_LOCKED', { retryAfter: Math.ceil((user.lockedUntil - now) / 1000) });
      }
      if (!correct) {
        const failures = user.lockedUntil === null ? user.failures + 1 : 1;
        const lock = failures >= failureLimit;
        this.db.prepare('UPDATE users SET failed_attempts = ?, locked_until_ms = ? WHERE id = ?')
          .run(failures, lock ? now + lockoutMs : null, user.id);
        audit(this.db, 'LOGIN_FAILED', user.id);
        if (lock) {
          audit(this.db, 'ACCOUNT_LOCKED', user.id);
          return new AppError('ACCOUNT_LOCKED', { retryAfter: lockoutMs / 1000 });
        }
        return new AppError('INVALID_CREDENTIALS');
      }

      this.db.prepare('UPDATE users SET failed_attempts = 0, locked_until_ms = NULL, last_login_ms = ? WHERE id = ?')
        .run(now, user.id);
      this.expire(now);
      const token = randomBytes(32).toString('base64url');
      const expiresAt = now + Math.min(this.idleMs, maximumSessionMs);
      this.db.prepare(`INSERT INTO auth_sessions (token_hash, user_id, created_at_ms, expires_at_ms)
                       VALUES (?, ?, ?, ?)`).run(digest(token), user.id, now, expiresAt);
      audit(this.db, 'LOGIN_SUCCESS', user.id);
      return { token, user: identity(user), permissions: grants[user.role], expiresAt };
    });
    // Throw only after committing the failure counter and append-only evidence.
    if (result instanceof AppError) throw result;
    return result;
  }

  authorize(header: string | undefined, permission?: Permission): SessionInfo {
    const key = sessionKey(header);
    const row = this.db.prepare(`
      SELECT u.id, u.username, u.display_name AS displayName, r.code AS role,
             s.created_at_ms AS createdAt, s.expires_at_ms AS expiresAt
      FROM auth_sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id
      WHERE s.token_hash = ? AND u.is_active = 1
    `).get(key) as SessionRow | undefined;
    if (!row) throw new AppError('SIGN_IN_REQUIRED');
    const now = this.now();
    if (row.expiresAt <= now) {
      transaction(this.db, () => this.expire(now));
      throw new AppError('SESSION_EXPIRED');
    }
    const permissions = grants[row.role];
    if (permission && !permissions.includes(permission)) {
      audit(this.db, 'ACCESS_DENIED', row.id, permission);
      throw new AppError('FORBIDDEN');
    }
    const expiresAt = Math.min(now + this.idleMs, row.createdAt + maximumSessionMs);
    // Avoid serializing read-heavy bursts behind one SQLite write per API call.
    // Sliding expiry remains effectively minute-granular; long idle gaps always
    // extend it on the next authorized action.
    if (expiresAt - row.expiresAt >= 60_000) {
      this.db.prepare('UPDATE auth_sessions SET expires_at_ms = ? WHERE token_hash = ?').run(expiresAt, key);
    }
    return { user: identity(row), permissions, expiresAt };
  }

  logout(header: string | undefined, actor: number) {
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(sessionKey(header));
      audit(this.db, 'LOGOUT', actor);
    });
  }
}
