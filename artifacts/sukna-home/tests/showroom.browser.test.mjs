import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

const port = 43000 + Math.floor(Math.random() * 1000);
const baseUrl = `http://127.0.0.1:${port}`;
const executablePath = process.env.CHROMIUM_PATH ??
  (process.platform === 'linux' ? '/repl/tools/bin/chromium' : execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim());

let server;
let browser;
let page;

async function waitForServer() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/tests/showroom-fixture.html`);
      if (response.ok) return;
    } catch {}
    await delay(250);
  }
  throw new Error('Showroom browser fixture did not start.');
}

async function startTour() {
  await page.getByTestId('button-toggle-tour').click();
  await assertTourState(page, true);
}

async function assertTourState(targetPage, active) {
  await targetPage.getByTestId('button-toggle-tour').waitFor({ state: 'visible' });
  assert.equal(await targetPage.getByTestId('button-toggle-tour').getAttribute('aria-pressed'), String(active));
  assert.equal(await targetPage.getByTestId('showroom').getAttribute('data-tour-active'), String(active));
}

async function resetMainPage() {
  if (page.url() !== `${baseUrl}/tests/showroom-fixture.html`) {
    await page.goto(`${baseUrl}/tests/showroom-fixture.html`);
  }
  await page.getByTestId('showroom').waitFor({ state: 'visible' });
  const tourButton = page.getByTestId('button-toggle-tour');
  if (await tourButton.getAttribute('aria-pressed') === 'true') await tourButton.click();
  if (await page.getByTestId('showroom').getAttribute('data-zone') !== 'home') {
    await page.getByTestId('button-zone-home').click();
  }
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
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--use-angle=swiftshader',
    ],
  });
  const context = await browser.newContext({ hasTouch: true });
  page = await context.newPage();
  await resetMainPage();
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await Promise.race([once(server, 'exit'), delay(3_000)]);
  }
});

test('browser: changing showroom zones updates the selected view', async () => {
  for (const zone of ['home', 'beds', 'bedroom-sets', 'desks', 'wardrobes', 'shoe-cabinets']) {
    await page.getByTestId(`button-zone-${zone}`).click();
    assert.equal(await page.getByTestId('showroom').getAttribute('data-zone'), zone);
    assert.equal(await page.getByTestId(`button-zone-${zone}`).getAttribute('aria-pressed'), 'true');
  }
});

test('browser: the automatic tour advances to another showroom zone', async () => {
  await resetMainPage();
  const initialZone = await page.getByTestId('showroom').getAttribute('data-zone');
  await startTour();
  await page.waitForFunction(
    (zone) => document.querySelector('[data-testid="showroom"]')?.getAttribute('data-zone') !== zone,
    initialZone,
    { timeout: 9_500 },
  );
  await page.getByTestId('button-toggle-tour').click();
  await assertTourState(page, false);
});

test('browser: dragging the camera stops the automatic tour', async () => {
  await resetMainPage();
  await startTour();
  const canvas = page.locator('canvas');
  const box = await canvas.boundingBox();
  assert.ok(box, 'WebGL canvas is present');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 70, box.y + box.height / 2 + 35, { steps: 4 });
  await page.mouse.up();
  await assertTourState(page, false);
});

test('browser: touch input stops the automatic tour', async () => {
  await resetMainPage();
  await startTour();
  const canvas = page.locator('canvas');
  const box = await canvas.boundingBox();
  assert.ok(box, 'WebGL canvas is present');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await assertTourState(page, false);
});

test('browser: scrolling over the showroom stops the automatic tour', async () => {
  await resetMainPage();
  await startTour();
  const canvas = page.locator('canvas');
  const box = await canvas.boundingBox();
  assert.ok(box, 'WebGL canvas is present');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 120);
  await assertTourState(page, false);
});

test('browser: reduced motion disables the tour and prevents automatic zone changes', async () => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const reducedPage = await context.newPage();
  await reducedPage.goto(`${baseUrl}/tests/showroom-fixture.html`);
  await reducedPage.getByTestId('showroom').waitFor({ state: 'visible' });
  const tourButton = reducedPage.getByTestId('button-toggle-tour');
  await tourButton.waitFor({ state: 'visible' });
  assert.equal(await tourButton.isDisabled(), true);
  await assertTourState(reducedPage, false);
  const initialZone = await reducedPage.getByTestId('showroom').getAttribute('data-zone');
  await delay(8_200);
  assert.equal(await reducedPage.getByTestId('showroom').getAttribute('data-zone'), initialZone);
  await context.close();
});
