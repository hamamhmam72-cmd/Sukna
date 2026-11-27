import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

const port = 44000 + Math.floor(Math.random() * 1000);
const baseUrl = `http://127.0.0.1:${port}`;
const executablePath = process.env.CHROMIUM_PATH ??
  (process.platform === 'linux' ? '/repl/tools/bin/chromium' : execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim());
const cartItem = {
  key: 'browser-test-dimensions',
  productId: 'shelf-bed',
  nameAr: 'سرير اختبار',
  price: 200,
  image: '/assets/bed-white.webp',
  woodTypeAr: 'خشب',
  colorNameAr: 'أبيض',
  colorHex: '#F4F2EC',
  thicknessMm: 18,
  dimensions: { lengthCm: 200, widthCm: 120, heightCm: 110 },
  notes: '',
  quantity: 1,
};

let server;
let browser;
let page;

async function waitForServer() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/room-planner`);
      if (response.ok) return;
    } catch {}
    await delay(250);
  }
  throw new Error('Room planner browser test server did not start.');
}

before(async () => {
  server = spawn('pnpm', ['exec', 'vite', '--config', 'vite.config.ts', '--host', '127.0.0.1'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port), BASE_PATH: '/', NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', (chunk) => process.stderr.write(chunk));
  await waitForServer();
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ viewport: { width: 402, height: 1000 } });
  page = await context.newPage();
  await page.goto(`${baseUrl}/room-planner`);
  await page.evaluate((item) => localStorage.setItem('sukna-cart', JSON.stringify([item])), cartItem);
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await Promise.race([once(server, 'exit'), delay(3_000)]);
  }
});

test('browser: meter measurements save to the selected cart item and checkout', async () => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`${baseUrl}/room-planner?cartItem=${encodeURIComponent(cartItem.key)}`);
  await page.waitForFunction(() => document.querySelector('select')?.value === 'cart:browser-test-dimensions');

  const unitGroups = page.getByRole('group', { name: 'وحدة القياس' });
  await unitGroups.nth(0).getByRole('button', { name: 'متر' }).click();
  await page.locator('#room-space-lengthCm').fill('4.5');
  await unitGroups.nth(1).getByRole('button', { name: 'متر' }).click();
  await page.locator('#furniture-space-lengthCm').fill('2.4');
  await page.locator('#furniture-space-widthCm').fill('1.4');
  await page.locator('#furniture-space-heightCm').fill('1.2');
  await page.getByRole('button', { name: 'احفظ وأكمل' }).click();
  await page.getByRole('status').filter({ hasText: 'تم حفظ قياسات المساحة' }).waitFor();

  const stored = await page.evaluate(() => ({
    room: JSON.parse(localStorage.getItem('sukna-room') || 'null'),
    cart: JSON.parse(localStorage.getItem('sukna-cart') || '[]'),
    preferences: JSON.parse(localStorage.getItem('sukna-showroom-preferences') || '{}'),
  }));
  assert.deepEqual(
    [stored.room.lengthCm, stored.room.widthCm, stored.room.heightCm],
    [450, 360, 270],
  );
  assert.deepEqual(
    [stored.cart[0].dimensions.lengthCm, stored.cart[0].dimensions.widthCm, stored.cart[0].dimensions.heightCm],
    [240, 140, 120],
  );
  assert.deepEqual(stored.preferences.dimensionsByProduct['shelf-bed'], {
    lengthCm: 240,
    widthCm: 140,
    heightCm: 120,
  });

  await page.goto(`${baseUrl}/cart`);
  await page.getByText('240 × 140 × 120 سم').waitFor();
  await page.getByText('450 × 360 × 270 سم').waitFor();
  assert.deepEqual(pageErrors, []);
});
