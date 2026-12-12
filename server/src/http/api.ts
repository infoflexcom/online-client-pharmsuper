import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createSecureServer, type ServerOptions } from 'node:https';
import { permissions, type Permission } from '../../../shared/src/auth.js';
import type { DatabaseSync } from 'node:sqlite';
import type { ErrorResponse, HealthResponse } from '../../../shared/src/contracts.js';
import { Sessions } from '../auth/sessions.js';
import { createUser, editUser, listUsers, resetPassword, initialiseAdmin } from '../auth/users.js';
import {
  finalizeOrder,
  importProducts,
  parseImportRows,
  pendingOrders,
  processReturn,
  receivePurchase,
  saveOrder,
  saveProduct,
  searchProducts,
  setStock,
  stockSummary,
} from '../db/pos.js';
import readXlsxFile from 'read-excel-file/node';
import { parse as parseCsv } from 'csv-parse/sync';
import { readSettings, receiptSettings, storeIdentity, updateReceiptSettings } from '../db/settings.js';
import { serverLicenceCountdown } from '../db/licence.js';
import { auditDailyAccount, dailyAccountReport, inventoryReport } from '../db/reports.js';
import { AppError, type ErrorCode, safeError } from '../errors.js';
import type { Logger } from '../logger.js';
import { serveAsset } from './static.js';
import { createDatabaseBackup, backupFilePath } from '../db/backup.js';
import { readFile } from 'node:fs/promises';

// Every route must declare its access requirement. The permission probe evaluates
// exactly the same server-side guard as an operation; it never grants access.
export const endpoints = {
  'GET /api/health': 'public',
  'GET /api/setup/status': 'public',
  'POST /api/setup/initialize': 'public',
  'GET /api/store': 'public',
  'GET /api/reports/summary': 'dailyTotals.view',
  'GET /api/reports/inventory': 'reports.view',
  'GET /api/reports/audit': 'accounts.audit',
  'POST /api/reports/audit': 'accounts.audit',
  'GET /api/settings/receipt': 'settings.manage',
  'PUT /api/settings/receipt': 'settings.manage',
  'POST /api/auth/login': 'public',
  'POST /api/mobile/login': 'public',
  'GET /api/mobile/dashboard': 'authenticated',
  'GET /api/auth/me': 'authenticated',
  'GET /api/licence/status': 'authenticated',
  'POST /api/maintenance/backup': 'authenticated',
  'GET /api/maintenance/backup/:file': 'authenticated',
  'POST /api/auth/logout': 'authenticated',
  'GET /api/auth/permissions/:permission': 'requested',
  'GET /api/users': 'users.manage',
  'POST /api/users': 'users.manage',
  'PATCH /api/users/:id': 'users.manage',
  'PUT /api/users/:id/password': 'users.manage',
  'GET /api/products': 'products.pick',
  'POST /api/products': 'stock.edit',
  'PATCH /api/products/:id': 'stock.edit',
  'GET /api/stock': 'stock.view',
  'POST /api/stock/adjust': 'stock.edit',
  'GET /api/stock/alerts': 'stock.view',
  'POST /api/products/import/preview': 'uploads.manage',
  'POST /api/products/import': 'uploads.manage',
  'POST /api/orders': 'orders.create',
  'GET /api/orders/pending': 'payments.take',
  'POST /api/orders/:id/finalize': 'payments.take',
  'POST /api/purchases': 'stock.edit',
  'POST /api/returns': 'returns.process',
  'GET /api/invoices/:id': 'receipts.print',
} as const satisfies Record<string, 'public' | 'authenticated' | 'requested' | Permission>;

type Endpoint = keyof typeof endpoints;
const routes = (Object.keys(endpoints) as Endpoint[]).map((key) => {
  const [method, path] = key.split(' ') as [string, string];
  const pattern = path.replace(':id', '([1-9]\\d{0,15})').replace(':permission', '([a-zA-Z.]+)').replace(':file', '([A-Za-z0-9_.-]{1,100})');
  return { key, method, match: new RegExp(`^${pattern}$`) };
});

const errorStatus: Partial<Record<ErrorCode, number>> = {
  INVALID_REQUEST: 400,
  INVALID_USERNAME: 400,
  INVALID_DISPLAY_NAME: 400,
  INVALID_ROLE: 400,
  INVALID_PASSWORD: 400,
  INVALID_CREDENTIALS: 401,
  SIGN_IN_REQUIRED: 401,
  SESSION_EXPIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  USERNAME_TAKEN: 409,
  ADMIN_EXISTS: 409,
  PASSWORD_MISMATCH: 400,
  SELF_ACCESS_CHANGE: 409,
  BODY_TOO_LARGE: 413,
  JSON_REQUIRED: 415,
  ACCOUNT_LOCKED: 429,
  LICENCE_EXPIRED: 423,
  LICENCE_CLOCK_ROLLBACK: 423,
  DB_UNAVAILABLE: 503,
  INVALID_PRODUCT: 400,
  PRODUCT_CONFLICT: 409,
  INVALID_QUANTITY: 400,
  INSUFFICIENT_STOCK: 409,
  INVALID_ORDER: 400,
  INVALID_PAYMENT: 400,
  INVALID_RETURN: 400,
  DUPLICATE_REQUEST: 409,
  INVALID_IMPORT: 400,
  INVALID_SUPPLIER: 400,
  INVALID_DISCOUNT: 400,
  INVALID_SETTINGS: 400,
  INVALID_REPORT: 400,
  DAY_ALREADY_AUDITED: 409,
};

async function body(request: IncomingMessage): Promise<unknown> {
  if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new AppError('JSON_REQUIRED');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 3_000_000) throw new AppError('BODY_TOO_LARGE');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AppError('INVALID_REQUEST');
  }
}

function send(response: ServerResponse, status: number, value?: unknown) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(value === undefined ? undefined : JSON.stringify(value));
}

export interface ApiOptions {
  now?: () => number;
  sessionMinutes?: number;
  databasePath?: string;
  tls?: ServerOptions;
}

export function createApi(db: DatabaseSync, logger: Logger, options: ApiOptions = {}) {
  const sessions = new Sessions(db, (options.sessionMinutes ?? 30) * 60_000, options.now);
  const mobileLoginAttempts = new Map<string, { count: number; resetAt: number }>();

  async function dispatch(request: IncomingMessage, response: ServerResponse) {
    const path = request.url?.split('?', 1)[0] ?? '';
    if ((request.method === 'GET' || request.method === 'HEAD') && serveAsset(path, response)) return;
    const matches = routes.filter((route) => route.match.test(path));
    if (!matches.length) throw new AppError('NOT_FOUND');
    const route = matches.find(({ method }) => method === request.method);
    if (!route) {
      response.setHeader('Allow', matches.map(({ method }) => method).join(', '));
      throw new AppError('METHOD_NOT_ALLOWED');
    }
    const { key } = route;
    const rule = endpoints[key];
    const argument = route.match.exec(path)?.[1];
    const ttl = (expiresAt: number) =>
      response.setHeader('X-Session-TTL-Ms', Math.max(0, expiresAt - sessions.now()));
    if (rule === 'public') {
      if (key === 'GET /api/setup/status') {
        const initialized = Boolean(db.prepare('SELECT 1 FROM users LIMIT 1').get());
        const remote = request.socket.remoteAddress ?? '';
        const local = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
        return send(response, 200, { needsSetup: !initialized, localSetupAllowed: local });
      }
      if (key === 'POST /api/setup/initialize') {
        const remote = request.socket.remoteAddress ?? '';
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) throw new AppError('FORBIDDEN');
        const input = await body(request) as Record<string, unknown>;
        if (typeof input.storeName !== 'string' || typeof input.username !== 'string' || typeof input.displayName !== 'string' ||
            typeof input.password !== 'string' || typeof input.confirmPassword !== 'string') throw new AppError('INVALID_REQUEST');
        if (input.password !== input.confirmPassword) throw new AppError('PASSWORD_MISMATCH');
        await initialiseAdmin(db, input.storeName, {
          username: input.username, displayName: input.displayName, password: input.password,
        });
        return send(response, 201, { initialized: true });
      }
      if (key === 'POST /api/mobile/login') {
        if (!(request.socket as typeof request.socket & { encrypted?: boolean }).encrypted) throw new AppError('FORBIDDEN');
        const ip = request.socket.remoteAddress ?? 'unknown';
        const now = sessions.now();
        const attempt = mobileLoginAttempts.get(ip);
        if (attempt && attempt.resetAt > now && attempt.count >= 8) throw new AppError('ACCOUNT_LOCKED', { retryAfter: Math.ceil((attempt.resetAt - now) / 1000) });
        let result;
        try { result = await sessions.login(await body(request)); }
        catch (error) {
          const current = mobileLoginAttempts.get(ip);
          mobileLoginAttempts.set(ip, { count: current && current.resetAt > now ? current.count + 1 : 1, resetAt: current && current.resetAt > now ? current.resetAt : now + 60_000 });
          throw error;
        }
        if (result.user.role !== 'ADMIN') {
          sessions.logout(`Bearer ${result.token}`, result.user.id);
          throw new AppError('FORBIDDEN');
        }
        mobileLoginAttempts.delete(ip);
        ttl(result.expiresAt);
        return send(response, 200, result);
      }
      if (key === 'POST /api/auth/login') {
        const login = await sessions.login(await body(request));
        ttl(login.expiresAt);
        return send(response, 200, login);
      }
      try {
        if (key === 'GET /api/store') return send(response, 200, storeIdentity(db));
        readSettings(db);
        return send(response, 200, { status: 'ok' } satisfies HealthResponse);
      } catch (cause) {
        throw new AppError('DB_UNAVAILABLE', { cause });
      }
    }

    const header = request.headers.authorization;
    const permission =
      rule === 'requested'
        ? permissions.find((p) => p === argument)
        : rule === 'authenticated'
          ? undefined
          : rule;
    if (rule === 'requested' && !permission) throw new AppError('NOT_FOUND');
    const authorize = () => {
      const session = sessions.authorize(header, permission);
      ttl(session.expiresAt);
      return session;
    };
    const session = authorize();
    if (key.startsWith('GET /api/mobile/') || key.startsWith('POST /api/mobile/')) {
      if (!(request.socket as typeof request.socket & { encrypted?: boolean }).encrypted) throw new AppError('FORBIDDEN');
      if (session.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
    }
    const actor = () => authorize().user.id;
    // Read-only account export, status/renewal UI, sign-out and completing an
    // already pending checkout remain reachable while an expired store is locked.
    const licence = serverLicenceCountdown(db, sessions.now());
    if (licence.status === 'EXPIRED' && ![
      'GET /api/licence/status', 'GET /api/mobile/dashboard', 'POST /api/maintenance/backup', 'GET /api/maintenance/backup/:file', 'POST /api/auth/logout', 'GET /api/reports/audit',
      'POST /api/orders/:id/finalize',
    ].includes(key)) throw new AppError('LICENCE_EXPIRED');
    switch (key) {
      case 'GET /api/auth/me':
        return send(response, 200, session);
      case 'GET /api/mobile/dashboard': {
        const day = new Date(sessions.now()).toISOString().slice(0, 10);
        const month = `${day.slice(0, 7)}-01`;
        const daily = db.prepare("SELECT COALESCE(SUM(total_minor),0) AS total FROM invoices WHERE status='PAID' AND date(issued_at)=?").get(day);
        const monthly = db.prepare("SELECT COALESCE(SUM(total_minor),0) AS total FROM invoices WHERE status='PAID' AND date(issued_at)>=? AND date(issued_at)<=?").get(month, day);
        const identity = storeIdentity(db) as { storeName: string; currencyCode: string; minorDigits: number };
        const licence = serverLicenceCountdown(db, sessions.now());
        if (licence.daysLeft !== null && licence.daysLeft <= 30) {
          db.prepare(`INSERT OR IGNORE INTO licence_notifications(notification_date,days_left,channel,user_id) VALUES(?,?,'MOBILE',?)`).run(day, licence.daysLeft, session.user.id);
        }
        return send(response, 200, { storeName: identity.storeName, currencyCode: identity.currencyCode, minorDigits: identity.minorDigits, dailySalesMinor: Number(daily?.total ?? 0), monthlySalesMinor: Number(monthly?.total ?? 0), licence: { visible: licence.daysLeft !== null && licence.daysLeft <= 30, ...licence } });
      }
      case 'POST /api/maintenance/backup': {
        if (session.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
        if (!options.databasePath) throw new AppError('BACKUP_FAILED');
        try { return send(response, 201, await createDatabaseBackup(db, options.databasePath, sessions.now())); }
        catch (cause) { throw new AppError('BACKUP_FAILED', { cause }); }
      }
      case 'GET /api/maintenance/backup/:file': {
        if (session.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
        if (!options.databasePath) throw new AppError('BACKUP_FAILED');
        try {
          const path = backupFilePath(options.databasePath, String(argument));
          const data = await readFile(path);
          response.writeHead(200, { 'Content-Type': 'application/vnd.sqlite3', 'Content-Length': data.length,
            'Content-Disposition': `attachment; filename=\"${String(argument)}\"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
          response.end(data);
          return;
        } catch { throw new AppError('NOT_FOUND'); }
      }
      case 'GET /api/licence/status': {
        const state = serverLicenceCountdown(db, sessions.now());
        // Staff remain unaware by default. The Admin receives the authoritative
        // server-derived date/countdown; clients never calculate expiry locally.
        if (session.user.role !== 'ADMIN') {
          const notifyStaff = Boolean(db.prepare('SELECT notify_staff FROM license_state WHERE id=1').get()?.notify_staff);
          if (!notifyStaff || state.daysLeft === null || state.daysLeft > 7) return send(response, 200, { visible: false });
          return send(response, 200, { visible: true, staff: true, ...state, message: `Licence expiring in ${Math.max(0, state.daysLeft)} days. Please tell the Admin.` });
        }
        if (state.daysLeft !== null && state.daysLeft <= 30) {
          db.prepare(`INSERT OR IGNORE INTO licence_notifications(notification_date,days_left,channel,user_id) VALUES(?,?,'DASHBOARD',?)`)
            .run(new Date(sessions.now()).toISOString().slice(0, 10), state.daysLeft, session.user.id);
        }
        return send(response, 200, { visible: state.daysLeft !== null && state.daysLeft <= 30, ...state });
      }
      case 'POST /api/auth/logout':
        sessions.logout(header, session.user.id);
        return send(response, 204);
      case 'GET /api/auth/permissions/:permission':
        return send(response, 200, { permission, allowed: true });
      case 'GET /api/reports/summary': {
        const params = new URL(request.url ?? '/', 'http://local').searchParams;
        return send(response, 200, dailyAccountReport(db, params.get('from'), params.get('to')));
      }
      case 'GET /api/reports/inventory': {
        const params = new URL(request.url ?? '/', 'http://local').searchParams;
        return send(response, 200, inventoryReport(db, params.get('from'), params.get('to')));
      }
      case 'GET /api/reports/audit': {
        const params = new URL(request.url ?? '/', 'http://local').searchParams;
        const summary = dailyAccountReport(db, params.get('date'), params.get('date'));
        return send(response, 200, summary.byDay[0]);
      }
      case 'POST /api/reports/audit':
        return send(response, 201, auditDailyAccount(db, await body(request), actor()));
      case 'GET /api/settings/receipt':
        return send(response, 200, receiptSettings(db));
      case 'PUT /api/settings/receipt':
        return send(response, 200, updateReceiptSettings(db, await body(request), actor()));
      case 'GET /api/users':
        return send(response, 200, { users: listUsers(db, sessions.now()) });
      case 'POST /api/users':
        return send(response, 201, { user: await createUser(db, await body(request), actor) });
      case 'PATCH /api/users/:id': {
        const input = await body(request);
        return send(response, 200, { user: editUser(db, actor(), Number(argument), input, sessions.now()) });
      }
      case 'PUT /api/users/:id/password':
        await resetPassword(db, Number(argument), await body(request), actor);
        return send(response, 204);
      case 'GET /api/products': {
        const url = new URL(request.url ?? '/', 'http://local');
        const mode = url.searchParams.get('mode') === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
        return send(response, 200, { products: searchProducts(db, url.searchParams.get('q') ?? '', mode) });
      }
      case 'POST /api/products': {
        const input = await body(request);
        const result = saveProduct(db, input, actor());
        return send(response, 201, result);
      }
      case 'PATCH /api/products/:id': {
        const input = await body(request);
        return send(response, 200, saveProduct(db, input, actor(), Number(argument)));
      }
      case 'GET /api/stock':
        return send(response, 200, {
          stock: stockSummary(db).map((row) => ({ ...row, batches: JSON.parse(String(row.batches)) })),
        });
      case 'POST /api/stock/adjust':
        setStock(db, await body(request), actor());
        return send(response, 201, { status: 'adjusted' });
      case 'GET /api/stock/alerts': {
        const low = db.prepare(`SELECT p.id,p.sku,p.name,p.reorder_level AS reorderLevel,
          COALESCE(SUM(s.quantity),0) quantity,'LOW_STOCK' AS type,NULL AS expiryDate,NULL AS batchNo
          FROM products p LEFT JOIN stock_on_hand s ON s.product_id=p.id WHERE p.is_active=1
          GROUP BY p.id HAVING COALESCE(SUM(s.quantity),0)<=p.reorder_level`).all();
        const expiry = db.prepare(`SELECT p.id,p.sku,p.name,p.reorder_level AS reorderLevel,
          s.quantity,'NEAR_EXPIRY' AS type,b.expiry_date AS expiryDate,b.batch_no AS batchNo
          FROM products p JOIN stock_on_hand s ON s.product_id=p.id JOIN product_batches b ON b.id=s.batch_id
          WHERE p.is_active=1 AND s.quantity>0 AND b.expiry_date<=date('now','+90 days')
          ORDER BY b.expiry_date,p.name`).all();
        return send(response, 200, { alerts: [...low, ...expiry] });
      }
      case 'POST /api/products/import/preview':
      case 'POST /api/products/import': {
        const input = (await body(request)) as Record<string, unknown>;
        let rows: unknown = input.rows;
        if (typeof input.base64 === 'string' && typeof input.fileName === 'string') {
          if (input.base64.length > 2_700_000 || !/\.(csv|xlsx)$/i.test(input.fileName))
            throw new AppError('INVALID_IMPORT');
          try {
            const buffer = Buffer.from(input.base64, 'base64');
            if (input.fileName.toLowerCase().endsWith('.csv')) {
              rows = parseCsv(buffer, { columns: true, bom: true, skip_empty_lines: true, relax_column_count: false, max_record_size: 16384 });
            } else {
              const sheets = await readXlsxFile(buffer);
              const data = sheets[0]?.data;
              if (!data?.length) throw new Error('EMPTY');
              const headers = data[0]!.map((cell) => String(cell ?? '').trim());
              rows = data.slice(1, 2001).filter((row) => row.some((cell) => cell !== null && cell !== '')).map((row) =>
                Object.fromEntries(headers.map((header, i) => [header, row[i] instanceof Date ? row[i]!.toISOString().slice(0, 10) : row[i] ?? ''])),
              );
              if (data.length > 2001) throw new Error('TOO_MANY_ROWS');
            }
          } catch {
            throw new AppError('INVALID_IMPORT');
          }
        }
        if (typeof input.base64 === 'string' && (!Array.isArray(rows) || rows.length > 2000))
          throw new AppError('INVALID_IMPORT');
        if (key === 'POST /api/products/import/preview')
          return send(response, 200, parseImportRows(rows, db));
        return send(response, 201, importProducts(db, rows, actor()));
      }
      case 'POST /api/orders': {
        const result = saveOrder(
          db,
          await body(request),
          actor(),
          session.permissions.includes('discounts.apply'),
        );
        return send(response, 201, result);
      }
      case 'GET /api/orders/pending':
        return send(response, 200, { orders: pendingOrders(db) });
      case 'POST /api/orders/:id/finalize':
        return send(response, 201, finalizeOrder(db, Number(argument), await body(request), actor()));
      case 'POST /api/purchases':
        return send(response, 201, receivePurchase(db, await body(request), actor()));
      case 'POST /api/returns':
        return send(response, 201, processReturn(db, await body(request), actor()));
      case 'GET /api/invoices/:id': {
        const invoice = db
          .prepare(
            `SELECT inv.id,inv.invoice_number AS invoiceNumber,inv.total_minor AS totalMinor,
          inv.subtotal_minor AS subtotalMinor,inv.discount_minor AS discountMinor,inv.tax_minor AS taxMinor,inv.issued_at AS issuedAt,
          inv.receipt_store_name AS storeName,inv.receipt_address AS address,inv.receipt_phone AS phone,
          inv.receipt_tax_number AS taxNumber,inv.receipt_footer AS footer,inv.receipt_currency_code AS currencyCode,
          inv.receipt_minor_digits AS minorDigits,inv.receipt_tax_rate_bps AS taxRateBps,
          o.order_number AS orderNumber,o.price_type AS priceType,u.display_name AS cashier,
          (SELECT COALESCE(SUM(amount_minor),0) FROM payments WHERE invoice_id=inv.id) AS amountPaidMinor,0 AS changeMinor,
          (SELECT json_group_array(json_object('id',oi.id,'sku',p.sku,'name',p.name,'quantity',oi.quantity,'unitPriceMinor',oi.unit_price_minor,'lineTotalMinor',oi.line_total_minor,'batchNo',b.batch_no,'expiryDate',b.expiry_date)) FROM order_items oi JOIN products p ON p.id=oi.product_id LEFT JOIN product_batches b ON b.id=oi.batch_id WHERE oi.order_id=o.id) AS items,
          (SELECT json_group_array(json_object('method',method,'amountMinor',amount_minor,'reference',reference)) FROM payments WHERE invoice_id=inv.id) AS payments
          FROM invoices inv JOIN orders o ON o.id=inv.order_id JOIN users u ON u.id=inv.issued_by WHERE inv.id=?`,
          )
          .get(Number(argument)) as Record<string, unknown> | undefined;
        if (!invoice) throw new AppError('NOT_FOUND');
        return send(response, 200, {
          ...invoice,
          settings: {
            storeName: invoice.storeName, address: invoice.address, phone: invoice.phone,
            taxNumber: invoice.taxNumber, footer: invoice.footer, currencyCode: invoice.currencyCode,
            minorDigits: invoice.minorDigits, taxRateBps: invoice.taxRateBps,
          },
          items: JSON.parse(String(invoice.items)),
          duplicate: false,
          payments: JSON.parse(String(invoice.payments)),
        });
      }
      default:
        throw new AppError('NOT_FOUND');
    }
  }

  function handler(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    void dispatch(request, response).catch((error: unknown) => {
      const safe = safeError(error);
      const status = errorStatus[safe.code] ?? 500;
      if (status >= 500) logger.error(error);
      if (error instanceof AppError && error.retryAfter) response.setHeader('Retry-After', error.retryAfter);
      send(response, status, { error: safe } satisfies ErrorResponse);
    });
  }
  return options.tls ? createSecureServer(options.tls, handler) : createServer(handler);
}
