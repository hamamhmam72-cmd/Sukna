import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

const port = 45500 + Math.floor(Math.random() * 1000);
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
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {}
    await delay(250);
  }
  throw new Error('Product image browser test server did not start.');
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
  page = await browser.newPage({ viewport: { width: 402, height: 874 } });
  await page.goto(baseUrl);
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await Promise.race([once(server, 'exit'), delay(3_000)]);
  }
});

test('browser: product photos are resized and compressed for storage', async () => {
  const result = await page.evaluate(async () => {
    const { optimizeProductImage, validateProductImage } = await import('/src/lib/product-image.ts');
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 1800;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas context is unavailable.');
    const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, '#6b4328');
    gradient.addColorStop(0.5, '#d4b58a');
    gradient.addColorStop(1, '#f7f3ea');
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#203b5e';
    context.fillRect(400, 300, 1300, 900);
    const sourceBlob = await new Promise((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('Source image generation failed.')),
      'image/png',
    ));
    const source = new File([sourceBlob], 'IMG_7484.PNG', { type: 'image/png' });
    const optimized = await optimizeProductImage(source);
    const decoded = await createImageBitmap(optimized);
    const output = {
      sourceSize: source.size,
      outputSize: optimized.size,
      outputType: optimized.type,
      outputName: optimized.name,
      width: decoded.width,
      height: decoded.height,
      sourceValidationError: validateProductImage(source),
    };
    decoded.close();
    return output;
  });

  assert.ok(result.width <= 1400);
  assert.ok(result.height <= 1400);
  assert.ok(result.outputSize > 0 && result.outputSize <= 10 * 1024 * 1024);
  assert.ok(['image/webp', 'image/jpeg'].includes(result.outputType));
  assert.match(result.outputName, /\.(webp|jpg)$/);
  assert.equal(result.sourceValidationError, null);
});

test('browser: source size limit rejects files above 15 MB before decoding', async () => {
  const errorMessage = await page.evaluate(async () => {
    const { optimizeProductImage } = await import('/src/lib/product-image.ts');
    const oversized = new File([new Uint8Array(15 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' });
    try {
      await optimizeProductImage(oversized);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  });

  assert.equal(errorMessage, 'يجب ألا يتجاوز حجم الصورة الأصلية 15 ميغابايت.');
});

test('browser: common decodable formats are accepted and SVG is excluded', async () => {
  const validation = await page.evaluate(async () => {
    const { validateProductImage } = await import('/src/lib/product-image.ts');
    const formats = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'image/bmp'];
    return {
      accepted: formats.map((type) => validateProductImage(new File([new Uint8Array([1])], `photo.${type.split('/')[1]}`, { type }))),
      svg: validateProductImage(new File(['<svg/>'], 'image.svg', { type: 'image/svg+xml' })),
      inferred: validateProductImage(new File([new Uint8Array([1])], 'photo.png')),
    };
  });
  assert.deepEqual(validation.accepted, [null, null, null, null, null, null]);
  assert.match(validation.svg ?? '', /JPG أو PNG/);
  assert.equal(validation.inferred, null);
});
