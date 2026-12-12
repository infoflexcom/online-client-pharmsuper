import type { DatabaseSync } from 'node:sqlite';
import { AppError } from '../errors.js';

export type LicenceState = 'UNLICENSED' | 'TRIAL' | 'ACTIVE' | 'EXPIRED' | 'REVOKED';
export type LicenceCountdown = {
  status: LicenceState;
  expiryDate: string | null;
  daysLeft: number | null;
  message: string;
  colour: 'yellow' | 'orange' | 'red' | null;
};

/** UTC calendar days, not elapsed 24-hour periods; avoids DST and client-clock drift. */
export function calculateLicenceCountdown(expiryDate: string | null, today: string): LicenceCountdown {
  if (!expiryDate) return { status: 'UNLICENSED', expiryDate: null, daysLeft: null, message: 'Licence not activated', colour: null };
  const expiry = Date.parse(`${expiryDate}T00:00:00.000Z`);
  const current = Date.parse(`${today}T00:00:00.000Z`);
  if (!Number.isFinite(expiry) || !Number.isFinite(current) || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    throw new AppError('INVALID_SETTINGS');
  }
  const daysLeft = Math.round((expiry - current) / 86_400_000);
  const status = daysLeft < 0 ? 'EXPIRED' : 'ACTIVE';
  const message = daysLeft < 0 ? 'expired' : daysLeft === 0 ? 'expires today' : `Your licence expires in ${daysLeft} days on ${expiryDate}`;
  const colour = daysLeft <= 7 ? 'red' : daysLeft <= 14 ? 'orange' : daysLeft <= 30 ? 'yellow' : null;
  return { status, expiryDate, daysLeft, message, colour };
}

function utcDate(milliseconds: number) {
  return new Date(milliseconds).toISOString().slice(0, 10);
}

/** Server-side authoritative date. Persisted date prevents backward wall-clock movement. */
export function serverLicenceCountdown(db: DatabaseSync, now = Date.now()): LicenceCountdown {
  const actualDate = utcDate(now);
  const row = db.prepare('SELECT status, expires_at AS expiryDate, last_seen_date AS lastSeenDate FROM license_state WHERE id=1').get() as
    { status: LicenceState; expiryDate: string | null; lastSeenDate: string | null } | undefined;
  if (!row) throw new AppError('DB_UNAVAILABLE');
  if (row.lastSeenDate && actualDate < row.lastSeenDate) throw new AppError('LICENCE_CLOCK_ROLLBACK');
  db.prepare('UPDATE license_state SET last_seen_date=? WHERE id=1').run(actualDate);
  const calculated = calculateLicenceCountdown(row.expiryDate, actualDate);
  if (row.status === 'REVOKED') return { ...calculated, status: 'REVOKED', message: 'Licence revoked' };
  if (row.status === 'UNLICENSED') return calculated;
  return calculated;
}

export function recordLicenceNotice(db: DatabaseSync, date: string, daysLeft: number, channel: string, userId: number | null = null) {
  db.prepare(`INSERT OR IGNORE INTO licence_notifications(notification_date,days_left,channel,user_id) VALUES(?,?,?,?)`)
    .run(date, daysLeft, channel, userId);
}
