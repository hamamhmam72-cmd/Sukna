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
let context;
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
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
    ],
  });
  context = await browser.newContext({ viewport: { width: 402, height: 1000 } });
  await context.grantPermissions(['camera'], { origin: baseUrl });
  await context.addInitScript(() => {
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.getUserMedia) return;
    const original = mediaDevices.getUserMedia.bind(mediaDevices);
    window.__roomCameraState = { constraints: null, tracks: [] };
    mediaDevices.getUserMedia = async (constraints) => {
      window.__roomCameraState.constraints = constraints;
      const stream = await original(constraints);
      window.__roomCameraState.tracks = stream.getTracks();
      return stream;
    };
  });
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
  await page.getByText('المساحة المرتبطة: 450 × 360 × 270 سم', { exact: true }).waitFor();
  await page.getByText('قياسات الغرفة المرفقة: 450 × 360 × 270 سم', { exact: true }).waitFor();
  assert.deepEqual(pageErrors, []);
});

test('browser: camera opens on click, freezes a photo, and stops its tracks', async () => {
  await page.setViewportSize({ width: 402, height: 1000 });
  await page.goto(`${baseUrl}/room-planner`);
  await page.getByRole('button', { name: 'فتح الكاميرا' }).click();
  await page.waitForFunction(() => {
    const video = document.querySelector('video');
    return video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  });
  const camera = await page.evaluate(() => ({
    facingMode: window.__roomCameraState?.constraints?.video?.facingMode,
    previewWidth: document.querySelector('video')?.videoWidth ?? 0,
  }));
  assert.equal(camera.facingMode, 'environment');
  assert.ok(camera.previewWidth > 0);
  const box = page.getByRole('group', { name: /إطار قطعة مقترحة/ });
  const originalBox = await box.boundingBox();
  await page.mouse.move(originalBox.x + originalBox.width / 2, originalBox.y + originalBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(originalBox.x + originalBox.width / 2 + 28, originalBox.y + originalBox.height / 2 + 18);
  await page.mouse.up();
  const movedBox = await box.boundingBox();
  assert.ok(movedBox.x > originalBox.x);
  assert.ok(movedBox.y > originalBox.y);
  const resizeHandle = page.getByRole('button', { name: 'تغيير حجم إطار الأثاث' });
  const originalHandle = await resizeHandle.boundingBox();
  await page.mouse.move(originalHandle.x + originalHandle.width / 2, originalHandle.y + originalHandle.height / 2);
  await page.mouse.down();
  await page.mouse.move(originalHandle.x + originalHandle.width / 2 - 18, originalHandle.y + originalHandle.height / 2 + 14);
  await page.mouse.up();
  assert.ok((await box.boundingBox()).height > movedBox.height);
  await page.getByRole('button', { name: 'التقاط الصورة وتجميدها' }).click();
  await page.getByRole('img', { name: 'صورة مساحة الغرفة' }).waitFor();
  await page.waitForFunction(() => window.__roomCameraState?.tracks?.every((track) => track.readyState === 'ended'));
  assert.equal(await page.locator('video').count(), 0);
  assert.ok(await page.getByRole('button', { name: 'إزالة الصورة' }).isVisible());
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
});

test('browser: denied camera leaves gallery and manual dimensions available', async () => {
  const deniedPage = await context.newPage();
  await deniedPage.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          throw new DOMException('camera blocked', 'NotAllowedError');
        },
      },
    });
  });
  await deniedPage.goto(`${baseUrl}/room-planner`);
  await deniedPage.getByRole('button', { name: 'فتح الكاميرا' }).click();
  await deniedPage.getByRole('alert').filter({ hasText: 'لم يسمح المتصفح بالوصول إلى الكاميرا' }).waitFor();
  assert.ok(await deniedPage.getByText('رفع صورة من المعرض', { exact: true }).isVisible());
  assert.ok(await deniedPage.locator('#room-space-lengthCm').isVisible());
  await deniedPage.locator('input[type="file"]').setInputFiles({
    name: 'room.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pZkAAAAASUVORK5CYII=', 'base64'),
  });
  await deniedPage.getByRole('img', { name: 'صورة مساحة الغرفة' }).waitFor();
  await deniedPage.getByRole('button', { name: 'إزالة الصورة' }).click();
  await deniedPage.getByRole('button', { name: 'احفظ وأكمل' }).click();
  await deniedPage.getByRole('status').filter({ hasText: 'تم حفظ قياسات المساحة' }).waitFor();
  await deniedPage.close();
});
