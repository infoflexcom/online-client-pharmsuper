import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import en from '../../shared/resources/en.json' with { type: 'json' };
import { readConfig } from '../src/config.js';
import { AppError } from '../src/errors.js';
import { createApi } from '../src/http/api.js';
import { createLogger } from '../src/logger.js';
import { testStore } from './fixtures.js';

test('server configuration validates paths, port, log level, edition and currency', () => {
  const config = readConfig({
    INFOFLEX_PORT: '8443', INFOFLEX_LOG_LEVEL: 'error', INFOFLEX_EDITION: 'PHARM',
    INFOFLEX_CURRENCY: 'KWD', INFOFLEX_MINOR_DIGITS: '3',
  });
  assert.equal(config.port, 8443);
  assert.equal(config.logLevel, 'error');
  assert.deepEqual(config.initialSettings, { edition: 'PHARM', currencyCode: 'KWD', minorDigits: 3 });
  assert.equal(config.sessionMinutes, 30);
  assert.throws(() => readConfig({ INFOFLEX_SESSION_MINUTES: '0' }), { code: 'INVALID_SESSION_TIMEOUT' });
  assert.throws(() => readConfig({ INFOFLEX_TLS_CERT_PATH: 'cert.pem' }), { code: 'INVALID_TLS' });
  for (const [key, value] of [
    ['DB_PATH', '\\\\host\\share\\store.sqlite'], ['DB_PATH', ' '], ['LOG_LEVEL', 'verbose'],
    ['PORT', '0'], ['PORT', '65536'], ['PORT', '1e3'], ['EDITION', 'OTHER'],
    ['CURRENCY', 'N'], ['CURRENCY', '123'], ['MINOR_DIGITS', '2.5'], ['MINOR_DIGITS', '-1'],
  ] as const) {
    assert.throws(() => readConfig({ [`INFOFLEX_${key}`]: value }), { code: `INVALID_${key}` });
  }
});

test('structured logging filters by level and does not serialize raw errors, extra fields or causes', () => {
  const lines: string[] = [];
  const sink = (line: string) => lines.push(line);
  const marker = randomUUID();
  const logger = createLogger('error', sink);
  logger.info('DEMO_SEEDED', { inserted: 4 });
  logger.error(new Error(marker));
  logger.error(new AppError('DB_OPEN_FAILED', { cause: marker }));
  const metrics = { port: 4200, unexpected: marker };
  createLogger('info', sink).info('SERVER_LISTENING', metrics);
  assert.equal(lines.length, 3);
  assert.equal(lines.join('').includes(marker), false);
  const logs = lines.map((line) => JSON.parse(line));
  assert.equal(logs[0].code, 'INTERNAL_ERROR');
  assert.equal(logs[1].code, 'DB_OPEN_FAILED');
  assert.equal(logs[2].port, 4200);
});

test('the HTTP boundary serves readiness and returns safe JSON for errors', async (t) => {
  const db = testStore(t);
  const lines: string[] = [];
  const api = createApi(db, createLogger('info', (line) => lines.push(line)));
  api.listen(0, '0.0.0.0');
  await once(api, 'listening');
  try {
    const address = api.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/api`;
    const setupState = await fetch(`${url}/setup/status`);
    assert.deepEqual(await setupState.json(), { needsSetup: true, localSetupAllowed: true });
    const setupBody = { storeName: 'Quickstart Store', username: 'first.admin', displayName: 'First Admin', password: 'Install-Test-Password-Only-1234', confirmPassword: 'Install-Test-Password-Only-1234' };
    const initialized = await fetch(`${url}/setup/initialize`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(setupBody) });
    assert.equal(initialized.status, 201);
    assert.deepEqual(await initialized.json(), { initialized: true });
    const setupDone = await fetch(`${url}/setup/status`);
    assert.equal((await setupDone.json()).needsSetup, false);
    const repeatedSetup = await fetch(`${url}/setup/initialize`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(setupBody) });
    assert.equal(repeatedSetup.status, 409, 'first-run provisioning is one-time only');
    const mobileLogin = await fetch(`${url}/mobile/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'someone', password: 'not-a-real-password' }) });
    assert.equal(mobileLogin.status, 403, 'mobile login must require TLS before credentials are processed');
    const mobileDashboard = await fetch(`${url}/mobile/dashboard`);
    assert.equal(mobileDashboard.status, 401, 'mobile dashboard is never public');
    const mobilePage = await fetch(`${url.replace('/api', '')}/mobile`);
    assert.equal(mobilePage.status, 200);
    assert.match(await mobilePage.text(), /manifest\.webmanifest/);
    const mobileManifest = await fetch(`${url.replace('/api', '')}/manifest.webmanifest`);
    assert.equal(mobileManifest.status, 200);
    assert.match(await mobileManifest.text(), /Infoflex Admin Mobile/);
    const health = await fetch(`${url}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok' });
    const missing = await fetch(`${url}/not-a-route`);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: { code: 'NOT_FOUND', message: en.errors.NOT_FOUND } });
    const wrongMethod = await fetch(`${url}/health`, { method: 'POST' });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get('allow'), 'GET');
    db.close();
    const marker = randomUUID();
    const unavailable = await fetch(`${url}/health?ignored=${marker}`);
    assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), { error: { code: 'DB_UNAVAILABLE', message: en.errors.DB_UNAVAILABLE } });
    assert.equal(lines.length, 1);
    assert.equal(lines.join('').includes(marker), false);
  } finally {
    const closed = once(api, 'close');
    api.close();
    await closed;
  }
});
