import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { initialiseAdmin } from '../../src/auth/users.js';
import { createApi } from '../../src/http/api.js';
import { createLogger } from '../../src/logger.js';
import { testStore } from '../fixtures.js';

test('desktop sign-in, staff management, restricted access and sign-out', async (t) => {
  const db = testStore(t);
  const secret = () => randomBytes(24).toString('base64url');
  const admin = { username: 'owner', displayName: 'Store Admin', password: secret() };
  await initialiseAdmin(db, 'Garden View Pharmacy', admin);
  const api = createApi(db, createLogger('error'), { sessionMinutes: 1 });
  api.listen(0, '0.0.0.0');
  await once(api, 'listening');
  const addr = api.address();
  assert.ok(addr && typeof addr !== 'string');
  t.after(async () => {
    const closed = once(api, 'close');
    api.closeAllConnections();
    api.close();
    await closed;
  });
  const executablePath = process.env.INFOFLEX_TEST_BROWSER;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(8000);
  await page.goto(`http://127.0.0.1:${addr.port}`);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const submit = async (username: string, password: string) => {
    await page.getByLabel('Username', { exact: true }).fill(username);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button('Sign in').click();
  };
  await page.getByText('Garden View Pharmacy', { exact: true }).waitFor();
  const logo = page.getByRole('img', { name: 'Infoflex' });
  assert.ok(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth > 0));
  await button('Show password').click();
  assert.equal(await page.locator('[name=password]').getAttribute('type'), 'text');
  await button('Hide password').click();
  await button('Forgot password?').click();
  await dialog.getByText(/Contact your store administrator to reset your password/).waitFor();
  await page.keyboard.press('Escape');
  await page.getByLabel('Remember username').check();
  await submit(admin.username, admin.password);
  await button('Add account').waitFor();
  assert.ok(
    await page.evaluate(() => localStorage.length === 1 && sessionStorage.length === 0 && !document.cookie),
  );

  await button('Add account').click();
  await dialog.getByLabel('Display name').fill('Sam');
  await dialog.getByLabel('Username').fill('sam');
  await dialog.getByLabel('Role').selectOption('SUPERVISOR');
  const first = secret();
  await dialog.getByLabel('New password', { exact: true }).fill(first);
  await dialog.getByLabel('Confirm password', { exact: true }).fill(first);
  await button('Create account').click();
  const staffRow = page.getByRole('row').filter({ hasText: 'Sam' });
  await staffRow.getByText('Active', { exact: true }).waitFor();
  await staffRow.getByRole('button', { name: 'Edit' }).click();
  await dialog.getByLabel('Account enabled').uncheck();
  await button('Save changes').click();
  await staffRow.getByText('Disabled', { exact: true }).waitFor();
  await staffRow.getByRole('button', { name: 'Edit' }).click();
  await dialog.getByLabel('Account enabled').check();
  await dialog.getByLabel('Role').selectOption('ACCOUNT');
  await button('Save changes').click();
  await staffRow.getByText('Active', { exact: true }).waitFor();
  await staffRow.getByRole('button', { name: 'Reset password' }).click();
  const changed = secret();
  await dialog.getByLabel('New password', { exact: true }).fill(changed);
  await dialog.getByLabel('Confirm password', { exact: true }).fill(changed);
  await dialog.getByRole('button', { name: 'Reset password', exact: true }).click();
  await page.getByText('Password reset. Previous sessions have been signed out.', { exact: true }).waitFor();
  await button('POS and inventory').click();
  await button('Reports and accounting').click();
  await page.getByRole('heading', { name: 'Reports and accounting', exact: true }).waitFor();
  await page.getByText('Stock valuation', { exact: true }).waitFor();
  const excelDownload = page.waitForEvent('download');
  await button('Export Excel').click();
  assert.match((await excelDownload).suggestedFilename(), /\.xlsx$/);
  const csvDownload = page.waitForEvent('download');
  await button('Export CSV').click();
  assert.match((await csvDownload).suggestedFilename(), /\.csv$/);
  await button('Products').click();
  await page.getByLabel('SKU').fill('RICE-UI');
  await page.getByLabel('Product').fill('Test rice');
  await page.getByLabel('Category', { exact: true }).fill('Grains');
  await page.getByLabel('Kind').selectOption('MART');
  await page.getByLabel('Unit').fill('bag');
  await page.getByLabel('Retail price (minor)').fill('250');
  await page.getByLabel('Wholesale price (minor)').fill('200');
  await page.getByLabel('Reorder level').fill('2');
  await button('Save product').click();
  await page.getByText('Product and prices saved.', { exact: true }).waitFor();
  await button('Edit').click();
  await page.getByLabel('Retail price (minor)').fill('275');
  await button('Save changes').click();
  await page.getByText('Product and prices saved.', { exact: true }).waitFor();
  await button('Receive stock').click();
  await page.getByLabel('Supplier').fill('Test supplier');
  await page.locator('select[name="productId"]').selectOption({ label: 'Test rice · RICE-UI' });
  await page.getByLabel('Quantity').fill('5');
  await page.getByLabel('Unit cost (minor)').fill('100');
  await page.locator('form').getByRole('button', { name: 'Receive stock' }).click();
  await page.getByText('Stock receipt recorded.', { exact: true }).waitFor();
  await button('New order').click();
  await page
    .getByRole('button', { name: /Test rice/ })
    .first()
    .click();
  await page.route('**/api/orders', (route) => route.abort('failed'));
  await button('Save order for payment').click();
  await page.getByText(/waiting to sync/).waitFor();
  await page.unroute('**/api/orders');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByText('Queued order sync complete.', { exact: true }).waitFor();
  await button('Sign out').click();
  assert.equal(await page.getByLabel('Username', { exact: true }).inputValue(), admin.username);
  assert.equal(await page.getByLabel('Password', { exact: true }).inputValue(), '');
  await page.getByLabel('Remember username').uncheck();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await submit('sam', changed);
  await page.getByRole('heading', { name: 'Orders awaiting payment' }).waitFor();
  const payment = page.locator('.payment-row');
  await payment.getByLabel('Payment method', { exact: true }).selectOption('CARD');
  await payment.getByLabel('Split payment method').selectOption('TRANSFER');
  await payment.getByLabel('First tender amount').fill('100');
  await payment.getByRole('button', { name: 'Take payment' }).click();
  await page.getByText(/Latest invoice:/).waitFor();
  assert.equal(await button('Add account').count(), 0);
  assert.ok(
    await page.evaluate(
      () =>
        !localStorage.getItem('infoflex.rememberedUsername') &&
        localStorage.getItem('infoflex.orderQueue.v1') === '[]' &&
        !sessionStorage.length,
    ),
  );
  await button('Sign out').click();
  await button('Sign in').waitFor();
});
