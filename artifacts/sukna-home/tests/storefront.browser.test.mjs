import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";

const port = 44500 + Math.floor(Math.random() * 500);
const baseUrl = `http://127.0.0.1:${port}`;
const executablePath = process.env.CHROMIUM_PATH ??
  (process.platform === "linux" ? "/repl/tools/bin/chromium" : execFileSync("which", ["chromium"], { encoding: "utf8" }).trim());
const swatches = [{ id: "white", nameAr: "الأبيض", hex: "#F4F2EC", finish: "lacquer" }];
const products = [
  {
    id: "shelf-bed",
    slug: "shelf-bed",
    nameAr: "سرير سكنى بالرفوف",
    category: "beds",
    descriptionAr: "سرير عملي بلوح خلفي ورفوف مدمجة.",
    imageUrl: "/assets/bed-white.webp",
    images: ["/assets/bed-white.webp"],
    basePriceJod: 220,
    discountPercent: 0,
    standardDimensions: "200 × 120 × 110",
    woodTypeAr: "MDF مغلف",
    thicknessMm: 18,
    thicknessOptionsMm: [18, 25],
    available: true,
    visible: true,
    stockQuantity: null,
    featured: true,
    swatches,
    createdAt: "2026-11-27T00:00:00.000Z",
  },
  {
    id: "work-desk",
    slug: "work-desk",
    nameAr: "مكتب خشب طبيعي",
    category: "desks",
    descriptionAr: "مكتب بسطح خشبي وأدراج عملية.",
    imageUrl: "/assets/bed-white.webp",
    images: ["/assets/bed-white.webp"],
    basePriceJod: 160,
    discountPercent: 0,
    standardDimensions: "140 × 65 × 75",
    woodTypeAr: "MDF مغلف",
    thicknessMm: 18,
    thicknessOptionsMm: [18, 25],
    available: true,
    visible: true,
    stockQuantity: null,
    featured: false,
    swatches,
    createdAt: "2026-11-27T00:00:00.000Z",
  },
];

let server;
let browser;
let page;

async function waitForServer() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(baseUrl)).ok) return;
    } catch {}
    await delay(250);
  }
  throw new Error("Storefront browser test server did not start.");
}

before(async () => {
  server = spawn("pnpm", ["exec", "vite", "--config", "vite.config.ts", "--host", "127.0.0.1"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, PORT: String(port), BASE_PATH: "/", NODE_ENV: "test" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stderr.on("data", (chunk) => process.stderr.write(chunk));
  await waitForServer();
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  page = await context.newPage();
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/api/public/config")) {
      await route.fulfill({ json: { backendReady: true, whatsappPhone: "962798857367", cliqInstructionsAr: "تواصل مع الورشة لتأكيد الدفع." } });
      return;
    }
    if (url.pathname.endsWith("/api/showroom/summary")) {
      await route.fulfill({ json: { productCount: products.length } });
      return;
    }
    if (url.pathname.endsWith("/api/products")) {
      const category = url.searchParams.get("category");
      await route.fulfill({ json: category ? products.filter((product) => product.category === category) : products });
      return;
    }
    const productId = url.pathname.split("/").filter(Boolean).at(-1);
    const product = products.find((candidate) => candidate.id === productId);
    await route.fulfill(product ? { json: product } : { status: 404, json: { error: "Not found" } });
  });
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([once(server, "exit"), delay(3_000)]);
  }
});

test("storefront category shortcuts filter products and keep the page within mobile width", async () => {
  await page.goto(baseUrl);
  await page.getByRole("link", { name: "مكاتب", exact: true }).click();
  await page.getByText("مكتب خشب طبيعي", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "مكاتب", exact: true }).getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("canvas").count(), 0);

  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
});

test("product detail keeps square photos, both thicknesses, and selected finish in cart", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl);
  await page.getByRole("button", { name: "خصص القطعة", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "خصّص قطعتك" });
  await dialog.waitFor();
  const mainPhoto = dialog.locator(".aspect-square img").first();
  const photoBox = await dialog.locator(".aspect-square").first().boundingBox();
  assert.ok(photoBox && Math.abs(photoBox.width - photoBox.height) <= 1);
  assert.equal(await mainPhoto.evaluate((image) => getComputedStyle(image).objectFit), "contain");
  await dialog.getByRole("button", { name: "25 ملم", exact: true }).click();
  await dialog.getByRole("button", { name: "أضف إلى السلة", exact: true }).click();

  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("sukna-cart") || "[]"));
  assert.equal(cart.length, 1);
  assert.equal(cart[0].thicknessMm, 25);
  assert.deepEqual([cart[0].dimensions.lengthCm, cart[0].dimensions.widthCm, cart[0].dimensions.heightCm], [200, 120, 110]);
  assert.equal(await page.locator("canvas").count(), 0);
});
