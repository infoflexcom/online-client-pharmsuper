import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test, type TestContext } from 'node:test';
import { permissions, type Permission } from '../../shared/src/auth.js';
import { roles, type Role } from '../../shared/src/contracts.js';
import { initialiseAdmin } from '../src/auth/users.js';
import { createApi, endpoints } from '../src/http/api.js';
import { createLogger } from '../src/logger.js';
import { testStore } from './fixtures.js';

const secret = () => randomBytes(24).toString('base64url');
const credentials = (username: string) => ({ username, password: secret() });

async function fixture(t: TestContext, sessionMinutes = 30) {
  const db = testStore(t);
  let now = Date.now();
  const advance = (minutes: number) => {
    now += minutes * 60_000;
  };
  const logs: string[] = [];
  const admin = credentials('admin.one');
  await initialiseAdmin(db, 'Community Mart', { ...admin, displayName: 'First Admin' });
  const server = createApi(
    db,
    createLogger('info', (line) => logs.push(line)),
    { now: () => now, sessionMinutes },
  );
  server.listen(0, '0.0.0.0');
  await once(server, 'listening');
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const request = async (method: string, path: string, token?: string, input?: unknown) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(input ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(input ? { body: JSON.stringify(input) } : {}),
    });
    const json = response.status === 204 ? null : await response.json();
    return { status: response.status, headers: response.headers, json };
  };
  const login = (input = admin) => request('POST', '/api/auth/login', undefined, input);
  const actions = () =>
    db
      .prepare('SELECT action FROM audit_logs ORDER BY id')
      .all()
      .map((row) => row.action);
  return { db, request, admin, login, advance, logs, actions, base };
}

// These expectations are independent of the production role grants. A new
// capability or HTTP endpoint without a corresponding matrix row fails CI.
const allowed: Record<Permission, Role[]> = {
  'users.manage': ['ADMIN'],
  'stock.view': ['ADMIN', 'SUPERVISOR'],
  'stock.edit': ['ADMIN'],
  'prices.edit': ['ADMIN'],
  'uploads.manage': ['ADMIN'],
  'reports.view': ['ADMIN'],
  'settings.manage': ['ADMIN'],
  'licence.manage': ['ADMIN'],
  'products.pick': ['ADMIN', 'USER'],
  'orders.create': ['ADMIN', 'USER'],
  'discounts.apply': ['ADMIN'],
  'orderSlips.generate': ['ADMIN', 'USER'],
  'payments.take': ['ADMIN', 'ACCOUNT'],
  'receipts.print': ['ADMIN', 'ACCOUNT'],
  'returns.process': ['ADMIN', 'ACCOUNT'],
  'dailyTotals.view': ['ADMIN', 'ACCOUNT', 'SUPERVISOR'],
  'accounts.audit': ['ADMIN', 'SUPERVISOR'],
};

test('HTTP permission matrix: anonymous and every role on every endpoint and capability', async (t) => {
  const { admin, request, login, actions } = await fixture(t);
  const accounts = {
    ADMIN: admin,
    ACCOUNT: credentials('till'),
    USER: credentials('picker'),
    SUPERVISOR: credentials('lead'),
  };
  const setup = (await login()).json.token;
  const staff = Object.entries(accounts).filter(([role]) => role !== 'ADMIN');
  for (const [role, input] of staff) {
    assert.equal(
      (await request('POST', '/api/users', setup, { ...input, role, displayName: role })).status,
      201,
    );
  }
  const target = (
    await request('POST', '/api/users', setup, {
      ...credentials('target'),
      displayName: 'Second picker',
      role: 'USER',
    })
  ).json.user.id;
  assert.deepEqual(Object.keys(allowed).sort(), [...permissions].sort());
  const exercised = new Set<string>();
  for (const role of [null, ...roles]) {
    await t.test(role ?? 'anonymous', async () => {
      const signedIn = await login(role ? accounts[role] : admin);
      exercised.add('POST /api/auth/login');
      assert.equal(signedIn.status, 200);
      const token = role ? signedIn.json.token : undefined;
      const cases: [keyof typeof endpoints, number, unknown?][] = [
        ['GET /api/health', 200],
        ['GET /api/setup/status', 200],
        ['POST /api/setup/initialize', 409, { storeName: 'Store', username: 'first.admin', displayName: 'First Admin', password: 'Local-Only-Setup-Password-Check-1234', confirmPassword: 'Local-Only-Setup-Password-Check-1234' }],
        ['GET /api/store', 200],
        ['GET /api/reports/summary', role === 'ADMIN' || role === 'ACCOUNT' || role === 'SUPERVISOR' ? 400 : role ? 403 : 401],
        ['GET /api/reports/inventory', role === 'ADMIN' ? 400 : role ? 403 : 401],
        ['GET /api/reports/audit', role === 'ADMIN' || role === 'SUPERVISOR' ? 400 : role ? 403 : 401],
        ['POST /api/reports/audit', role === 'ADMIN' || role === 'SUPERVISOR' ? 400 : role ? 403 : 401, {}],
        ['GET /api/settings/receipt', role === 'ADMIN' ? 200 : role ? 403 : 401],
        ['PUT /api/settings/receipt', role === 'ADMIN' ? 400 : role ? 403 : 401, {}],
        ['GET /api/auth/me', role ? 200 : 401],
        ['GET /api/licence/status', role ? 200 : 401],
        ['GET /api/mobile/dashboard', role ? 403 : 401],
        ['GET /api/maintenance/backup/:file', role === 'ADMIN' ? 500 : role ? 403 : 401],
        ['POST /api/maintenance/backup', role === 'ADMIN' ? 500 : role ? 403 : 401],
        ['POST /api/mobile/login', 403, { username: 'unused', password: secret() }],
        ['GET /api/users', role === 'ADMIN' ? 200 : role ? 403 : 401],
        [
          'POST /api/users',
          role === 'ADMIN' ? 201 : role ? 403 : 401,
          { ...credentials(`created.${role}`), displayName: 'Staff', role: 'ACCOUNT' },
        ],
        ['PATCH /api/users/:id', role === 'ADMIN' ? 200 : role ? 403 : 401, { displayName: 'Edited' }],
        ['PUT /api/users/:id/password', role === 'ADMIN' ? 204 : role ? 403 : 401, { password: secret() }],
        [
          'GET /api/products',
          role === 'ADMIN' || role === 'USER' ? 200 : role ? 403 : 401,
        ],
        ['POST /api/products', role === 'ADMIN' ? 400 : role ? 403 : 401, {}],
        ['PATCH /api/products/:id', role === 'ADMIN' ? 400 : role ? 403 : 401, {}],
        ['GET /api/stock', role === 'ADMIN' || role === 'SUPERVISOR' ? 200 : role ? 403 : 401],
        ['POST /api/stock/adjust', role === 'ADMIN' ? 400 : role ? 403 : 401, {}],
        ['GET /api/stock/alerts', role === 'ADMIN' || role === 'SUPERVISOR' ? 200 : role ? 403 : 401],
        ['POST /api/products/import/preview', role === 'ADMIN' ? 400 : role ? 403 : 401, {}],
        ['POST /api/products/import', role === 'ADMIN' ? 400 : role ? 403 : 401, {}],
        [
          'POST /api/orders',
          role === 'ADMIN' || role === 'USER' ? 400 : role ? 403 : 401,
          {},
        ],
        ['GET /api/orders/pending', role === 'ADMIN' || role === 'ACCOUNT' ? 200 : role ? 403 : 401],
        [
          'POST /api/orders/:id/finalize',
          role === 'ADMIN' || role === 'ACCOUNT' ? 400 : role ? 403 : 401,
          {},
        ],
        ['POST /api/purchases', role === 'ADMIN' ? 400 : role ? 403 : 401, {}],
        ['POST /api/returns', role === 'ADMIN' || role === 'ACCOUNT' ? 400 : role ? 403 : 401, {}],
        ['GET /api/invoices/:id', role === 'ADMIN' || role === 'ACCOUNT' ? 404 : role ? 403 : 401],
      ];
      for (const [endpoint, status, input] of cases) {
        const [method, path] = endpoint.split(' ') as [string, string];
        const response = await request(method, path.replace(':id', target).replace(':file', 'infoflex-2027-01-01T00-00-00-000Z.sqlite'), token, input);
        exercised.add(endpoint);
        assert.equal(response.status, status, endpoint);
        if (endpoint === 'GET /api/auth/me' && role) {
          assert.deepEqual(
            response.json.permissions.sort(),
            permissions.filter((p) => allowed[p].includes(role)).sort(),
          );
          assert.equal(response.json.user.role, role);
        }
        assert.doesNotMatch(JSON.stringify(response.json), /password|token_hash|argon2id/i);
      }
      for (const permission of permissions) {
        const result = await request('GET', `/api/auth/permissions/${permission}`, token);
        exercised.add('GET /api/auth/permissions/:permission');
        assert.equal(result.status, !role ? 401 : allowed[permission].includes(role) ? 200 : 403, permission);
      }
      const logout = await request('POST', '/api/auth/logout', token);
      exercised.add('POST /api/auth/logout');
      assert.equal(logout.status, role ? 204 : 401);
      assert.equal((await request('GET', '/api/auth/me', token)).status, 401);
    });
  }
  assert.deepEqual([...exercised].sort(), Object.keys(endpoints).sort());
  assert.equal(actions().filter((action) => action === 'USER_CREATED').length, 5);
  assert.ok(actions().includes('ACCESS_DENIED'));
  assert.ok(actions().includes('LOGOUT'));
});

test('five failures lock an account for 15 minutes, then a valid sign-in clears the counter', async (t) => {
  const { db, login, admin, advance, logs, actions } = await fixture(t);
  const invalid = credentials(admin.username.toUpperCase());
  const unknown = await login(credentials('missing'));
  assert.equal(unknown.status, 401);
  for (let attempt = 1; attempt < 5; attempt++) {
    const result = await login(invalid);
    assert.equal(result.status, 401);
    assert.deepEqual(result.json, unknown.json);
  }
  const locked = await login(invalid);
  assert.equal(locked.status, 429);
  assert.equal(locked.headers.get('Retry-After'), '900');
  advance(14);
  const blocked = await login();
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('Retry-After'), '60');
  advance(1);
  const valid = await login();
  assert.equal(valid.status, 200);
  assert.equal(db.prepare('SELECT failed_attempts FROM users').get()?.failed_attempts, 0);
  assert.deepEqual(actions().slice(-4), ['LOGIN_FAILED', 'ACCOUNT_LOCKED', 'LOGIN_LOCKED', 'LOGIN_SUCCESS']);
  const key = db.prepare('SELECT token_hash FROM auth_sessions').get()?.token_hash;
  assert.ok(key === createHash('sha256').update(valid.json.token).digest('hex'));
  const publicData = JSON.stringify([logs, db.prepare('SELECT * FROM audit_logs').all()]);
  for (const value of [admin.password, invalid.password, valid.json.token, key, 'argon2id']) {
    assert.ok(!publicData.includes(String(value)));
  }
});

test('idle time slides only on authorised calls and a session always ends by 12 hours', async (t) => {
  const { login, request, advance, actions } = await fixture(t, 600);
  let token = (await login()).json.token;
  advance(599);
  assert.equal((await request('GET', '/api/auth/me', token)).status, 200);
  advance(2);
  assert.equal((await request('GET', '/api/auth/me', token)).status, 200);
  advance(119);
  assert.equal((await request('GET', '/api/auth/me', token)).status, 401);
  token = (await login()).json.token;
  advance(600);
  assert.equal((await request('GET', '/api/users', token)).status, 401);
  assert.equal(actions().filter((a) => a === 'SESSION_EXPIRED').length, 2);
});

test('Admin manages staff without registration, stale sessions, role overrides or self-lockout', async (t) => {
  const { db, login, admin, request, actions } = await fixture(t);
  await assert.rejects(initialiseAdmin(db, 'Other', { ...admin, displayName: 'Another' }), {
    code: 'ADMIN_EXISTS',
  });
  const owner = (await login()).json;
  const auth = owner.token;
  const user = credentials('alex');
  const form = { ...user, displayName: 'Alex', role: 'USER' };
  assert.equal((await request('POST', '/api/auth/register', undefined, form)).status, 404);
  assert.equal((await request('POST', '/api/users', auth, { ...form, role: 'OTHER' })).status, 400);
  assert.equal(
    (await request('POST', '/api/users', auth, { ...form, password: secret().slice(0, 3) })).status,
    400,
  );
  const id = (await request('POST', '/api/users', auth, form)).json.user.id;
  const url = `/api/users/${id}`;
  assert.equal((await request('POST', '/api/users', auth, { ...form, username: 'ALEX' })).status, 409);
  assert.equal(
    (await request('PATCH', `/api/users/${owner.user.id}`, auth, { isActive: false })).status,
    409,
  );
  assert.equal(
    (await request('PATCH', `/api/users/${owner.user.id}`, auth, { role: 'ACCOUNT' })).status,
    409,
  );
  assert.equal((await request('PATCH', url, auth, { password: secret() })).status, 400);
  assert.equal((await request('POST', '/api/auth/login', undefined, { ...user, role: 'ADMIN' })).status, 400);
  const first = (await login(user)).json.token;
  const second = (await login(user)).json.token;
  assert.equal((await request('PATCH', url, auth, { role: 'ACCOUNT', displayName: 'Alex B' })).status, 200);
  for (const token of [first, second])
    assert.equal((await request('GET', '/api/auth/me', token)).status, 401);
  const cashier = (await login(user)).json;
  assert.equal(cashier.user.role, 'ACCOUNT');
  assert.equal((await request('PATCH', url, auth, { isActive: false })).status, 200);
  assert.equal((await login(user)).status, 401);
  assert.equal((await request('PATCH', url, auth, { isActive: true })).status, 200);
  assert.equal((await request('GET', '/api/auth/me', cashier.token)).status, 401);
  const prior = (await login(user)).json.token;
  const replacement = credentials(user.username);
  assert.equal(
    (await request('PUT', `${url}/password`, auth, { password: replacement.password })).status,
    204,
  );
  assert.equal((await request('GET', '/api/auth/me', prior)).status, 401);
  assert.equal((await login(user)).status, 401);
  assert.equal((await login(replacement)).status, 200);
  for (const action of [
    'USER_CREATED',
    'USER_EDITED',
    'USER_ROLE_CHANGED',
    'USER_DISABLED',
    'USER_ENABLED',
    'USER_PASSWORD_RESET',
  ]) {
    assert.ok(actions().includes(action), action);
  }
  assert.equal(
    db.prepare("SELECT user_id FROM audit_logs WHERE action = 'USER_PASSWORD_RESET'").get()?.user_id,
    owner.user.id,
  );
});
