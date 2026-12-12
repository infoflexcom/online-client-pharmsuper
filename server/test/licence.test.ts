import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateLicenceCountdown, serverLicenceCountdown } from '../src/db/licence.js';
import { testStore } from './fixtures.js';

test('licence countdown is UTC calendar-based from 30 days through expiry', () => {
  for (let n = 30; n >= 0; n--) {
    const state = calculateLicenceCountdown('2027-01-31', new Date(Date.UTC(2027, 0, 31 - n)).toISOString().slice(0, 10));
    assert.equal(state.daysLeft, n);
    assert.equal(state.status, 'ACTIVE');
    assert.equal(state.message, n === 0 ? 'expires today' : `Your licence expires in ${n} days on 2027-01-31`);
    assert.equal(state.colour, n <= 7 ? 'red' : n <= 14 ? 'orange' : 'yellow');
  }
  assert.equal(calculateLicenceCountdown('2027-01-31', '2027-02-01').message, 'expired');
  assert.equal(calculateLicenceCountdown('2027-01-31', '2027-02-01').status, 'EXPIRED');
});

test('unlicensed and distant dates do not display an expiry banner', () => {
  assert.equal(calculateLicenceCountdown(null, '2027-01-01').status, 'UNLICENSED');
  assert.equal(calculateLicenceCountdown('2027-03-01', '2027-01-01').colour, null);
});

test('server countdown persists last-seen UTC date and rejects clock rollback', (t) => {
  const db = testStore(t);
  db.prepare("UPDATE license_state SET status='ACTIVE', expires_at='2027-01-31' WHERE id=1").run();
  assert.equal(serverLicenceCountdown(db, Date.UTC(2027, 0, 10)).daysLeft, 21);
  assert.equal(db.prepare('SELECT last_seen_date FROM license_state WHERE id=1').get()?.last_seen_date, '2027-01-10');
  assert.throws(() => serverLicenceCountdown(db, Date.UTC(2027, 0, 9)), { code: 'LICENCE_CLOCK_ROLLBACK' });
});
