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
const swatches = [
  { id: "latte", nameAr: "لاتيه", hex: "#C9B59A", finish: "مطفي" },
  { id: "white", nameAr: "الأبيض", hex: "#F4F2EC", finish: "مطفي" },
  { id: "walnut", nameAr: "العسلي الجوزي", hex: "#784420", finish: "ملمس خشبي" },
];
const products = [
  {
    id: "shelf-bed",
    slug: "shelf-bed",
    nameAr: "سرير سكنى بالرفوف",
    category: "beds",
    descriptionAr: "سرير عملي بلوح خلفي ورفوف مدمجة.",
    imageUrl: "/assets/bed-white.webp",
    images: ["/assets/bed-white.webp", "/assets/preset-bed-headboard.webp", "/assets/preset-bed-frame.webp"],
    basePriceJod: 220,
    discountPercent: 0,
    standardDimensions: "200 × 120 × 110",
    woodTypeAr: "MDF مغلف",
    accessoryColors: [
      { id: "gold", nameAr: "ذهبي", hex: "#C9A54A" },
      { id: "matte-black", nameAr: "أسود مطفي", hex: "#292929" },
    ],
    suggestedFinishes: ["burnt-brown", "black", "white", "beige", "off-white-cream", "walnut-honey"],
    thicknessMm: 18,
    thicknessOptionsMm: [18],
    available: true,
    visible: true,
    stockQuantity: null,
    featured: true,
    swatches,
    variantImages: [
      { swatchId: "latte", accessoryColorId: "gold", imageUrl: "/assets/preset-bed-headboard.webp" },
      { swatchId: "walnut", accessoryColorId: "gold", imageUrl: "/assets/preset-bed-frame.webp" },
      { swatchId: "walnut", accessoryColorId: "matte-black", imageUrl: "/assets/preset-bed-headboard.webp" },
    ],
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
    accessoryColors: [
      { id: "gold", nameAr: "ذهبي", hex: "#C9A54A" },
      { id: "matte-black", nameAr: "أسود مطفي", hex: "#292929" },
    ],
    suggestedFinishes: ["black", "white", "wooden", "walnut-honey", "sakni", "greige"],
    thicknessMm: 18,
    thicknessOptionsMm: [18],
    available: true,
    visible: true,
    stockQuantity: null,
    featured: false,
    swatches,
    createdAt: "2026-11-27T00:00:00.000Z",
  },
  {
    id: "shoe-cabinet",
    slug: "shoe-cabinet",
    nameAr: "خزانة مدخل وأحذية",
    category: "shoe-cabinets",
    descriptionAr: "خزانة مدخل ببابين ومقاس ثابت.",
    imageUrl: "/assets/preset-entry-cabinet.webp",
    images: [
      "/assets/preset-entry-cabinet.webp",
      "/assets/preset-shoe-cabinet.webp",
      "/assets/shoe-cabinet-handles-black.webp",
      "/assets/shoe-cabinet-handles-silver.webp",
      "/assets/shoe-cabinet-handles-bronze.webp",
    ],
    basePriceJod: 130,
    discountPercent: 0,
    standardDimensions: "90 × 35 × 100",
    woodTypeAr: "MDF مغلف",
    accessoryColors: [
      { id: "gold", nameAr: "ذهبي", hex: "#C9A54A" },
      { id: "matte-black", nameAr: "أسود مطفي", hex: "#292929" },
      { id: "silver", nameAr: "فضي", hex: "#B9BEC4" },
      { id: "bronze", nameAr: "برونزي", hex: "#9B6A43" },
    ],
    suggestedFinishes: ["white", "black", "off-white-cream", "medium-grey", "deep-black"],
    thicknessMm: 18,
    thicknessOptionsMm: [18],
    available: true,
    visible: true,
    stockQuantity: null,
    featured: false,
    swatches,
    variantImages: [
      { swatchId: null, accessoryColorId: "gold", imageUrl: "/assets/preset-entry-cabinet.webp" },
      { swatchId: null, accessoryColorId: "matte-black", imageUrl: "/assets/shoe-cabinet-handles-black.webp" },
      { swatchId: null, accessoryColorId: "silver", imageUrl: "/assets/shoe-cabinet-handles-silver.webp" },
      { swatchId: null, accessoryColorId: "bronze", imageUrl: "/assets/shoe-cabinet-handles-bronze.webp" },
    ],
    createdAt: "2026-11-27T00:00:00.000Z",
  },
  {
    id: "shelf-winter-display",
    slug: "shelf-winter-display",
    nameAr: "وحدة رفوف عرض",
    category: "shelves",
    descriptionAr: "وحدة رفوف عرض خشب لاتيه. الأبعاد المعتمدة: العرض 80 سم، الارتفاع 160 سم، العمق 25 سم.",
    imageUrl: "/assets/shelf-winter-display.webp",
    images: ["/assets/shelf-winter-display.webp"],
    basePriceJod: 75,
    discountPercent: 0,
    standardDimensions: "160 × 25 × 80",
    woodTypeAr: "خشب لاتيه 100%",
    accessoryColors: [],
    suggestedFinishes: ["wooden", "rustic", "walnut-honey", "greige"],
    thicknessMm: 18,
    thicknessOptionsMm: [18],
    available: true,
    visible: true,
    stockQuantity: null,
    featured: false,
    swatches,
    variantImages: [{ swatchId: "latte", accessoryColorId: null, imageUrl: "/assets/shelf-winter-display.webp" }],
    createdAt: "2026-12-21T00:00:00.000Z",
  },
];

let server;
let browser;
let page;
let cliqAvailable = true;
let seasonalTheme = "default";
let winterSnowEnabled = false;
let mockAdminAuthenticated = false;
let lastAdminProductUpdate = null;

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
    const method = route.request().method();
    if (url.pathname.endsWith("/api/admin/session")) {
      await route.fulfill({ status: mockAdminAuthenticated ? 200 : 401, json: { authenticated: mockAdminAuthenticated } });
      return;
    }
    if (url.pathname.endsWith("/api/admin/login")) {
      mockAdminAuthenticated = true;
      await route.fulfill({ json: { authenticated: true } });
      return;
    }
    if (url.pathname.endsWith("/api/admin/products")) {
      if (method === "GET") await route.fulfill({ json: products });
      else if (method === "POST") {
        lastAdminProductUpdate = route.request().postDataJSON();
        await route.fulfill({ status: 201, json: products[0] });
      }
      return;
    }
    if (/\/api\/admin\/products\/[^/]+$/.test(url.pathname)) {
      lastAdminProductUpdate = route.request().postDataJSON();
      await route.fulfill({ status: 200, json: products[0] });
      return;
    }
    if (url.pathname.endsWith("/api/admin/dashboard")) {
      await route.fulfill({ json: { totalOrders: 0, pendingOrders: 0, totalProducts: products.length } });
      return;
    }
    if (url.pathname.endsWith("/api/admin/orders")) {
      await route.fulfill({ json: [] });
      return;
    }
    if (url.pathname.endsWith("/api/admin/order-cycles/current")) {
      await route.fulfill({ json: {
        cycleId: "00000000-0000-4000-8000-000000000001",
        startedAt: "2026-12-01T00:00:00.000Z",
        orderCount: 0,
        grossTotalJod: 0,
        deliveredCount: 0,
        pendingCount: 0,
        stageCounts: [],
        monthOrderCount: 0,
        monthTotalJod: 0,
        monthStartAt: "2026-12-01T00:00:00.000Z",
        monthEndAt: "2027-01-01T00:00:00.000Z",
      } });
      return;
    }
    if (url.pathname.endsWith("/api/admin/settings")) {
      await route.fulfill({ json: { whatsappPhone: "962798857367", cliqAlias: "", cliqInstructionsAr: "", deliveryLeadTimeAr: "", heroImageUrl: null, seasonalTheme: "default", winterSnowEnabled: false } });
      return;
    }
    if (url.pathname.startsWith("/api/admin/")) {
      await route.fulfill({ json: {} });
      return;
    }
    if (url.pathname.endsWith("/api/public/config")) {
      await route.fulfill({ json: { backendReady: true, whatsappPhone: "962798857367", cliqInstructionsAr: cliqAvailable ? "تواصل مع الورشة لتأكيد الدفع." : "", cliqAlias: cliqAvailable ? "SUKNA" : "", cliqAvailable, heroImageUrl: null, seasonalTheme, winterSnowEnabled } });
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

test("Latte and 18mm stay fixed alongside suggested finish and handle options", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl);
  await page.evaluate(() => localStorage.removeItem("sukna-showroom-preferences"));
  await page.reload();
  const productCard = page.getByTestId("card-product-shelf-bed");
  await productCard.getByRole("button", { name: "خصص القطعة", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "خصّص قطعتك" });
  await dialog.waitFor();
  assert.equal(await dialog.getByText("التشطيب الثابت", { exact: true }).count(), 1);
  assert.equal(await dialog.getByRole("radiogroup", { name: "الألوان المقترحة" }).count(), 1);
  assert.equal(await dialog.getByRole("radio", { name: /العسلي الجوزي/ }).count(), 1);
  assert.equal(await productCard.getByRole("group", { name: /اختر لون/ }).count(), 0);
  assert.equal(await dialog.getByText("18 ملم", { exact: true }).count(), 1);
  const mainPhoto = dialog.locator(".aspect-square img").first();
  assert.ok((await mainPhoto.getAttribute("src")).includes("preset-bed-headboard.webp"));

  await dialog.getByRole("button", { name: "أسود مطفي", exact: true }).click();
  assert.ok((await mainPhoto.getAttribute("src")).includes("bed-white.webp"));
});

test("shoe cabinet handle selection switches to the matching fixed-finish photo", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl);
  await page.getByRole("link", { name: "خزائن أحذية", exact: true }).click();
  const productCard = page.getByTestId("card-product-shoe-cabinet");
  assert.ok((await productCard.locator("img").first().getAttribute("src")).includes("preset-entry-cabinet.webp"));
  await productCard.getByRole("button", { name: "خصص القطعة", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "خصّص قطعتك" });
  const mainPhoto = dialog.locator(".aspect-square img").first();
  await dialog.getByRole("button", { name: "أسود مطفي", exact: true }).click();
  assert.ok((await mainPhoto.getAttribute("src")).includes("shoe-cabinet-handles-black.webp"));
  await dialog.getByRole("button", { name: "فضي", exact: true }).click();
  assert.ok((await mainPhoto.getAttribute("src")).includes("shoe-cabinet-handles-silver.webp"));
});

test("the new shelf product and its uploaded image appear in the gallery", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl);
  const productCard = page.getByTestId("card-product-shelf-winter-display");
  await productCard.scrollIntoViewIfNeeded();
  const image = productCard.locator("img").first();
  await page.waitForFunction((element) => element.complete && element.naturalWidth > 0, await image.elementHandle());
  assert.ok((await image.getAttribute("src")).includes("shelf-winter-display.webp"));
  assert.equal(await productCard.getByText("75.00 د.أ").count(), 1);
  assert.equal(await productCard.getByText("لاتيه · 18 ملم").count(), 1);
});

test("products without accessories hide color selection and keep cart details clean", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl);
  await page.evaluate(() => localStorage.removeItem("sukna-cart"));
  await page.reload();
  const productCard = page.getByTestId("card-product-shelf-winter-display");
  await productCard.getByRole("button", { name: "خصص القطعة", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "خصّص قطعتك" });
  await dialog.waitFor();
  assert.equal(await dialog.getByRole("group", { name: "ألوان الإكسسوارات / الأيادي" }).count(), 0);
  assert.equal(await dialog.getByText("لا يوجد إكسسوار أو لون إضافي لهذه القطعة.").count(), 1);
  await dialog.getByRole("button", { name: "أضف إلى السلة", exact: true }).click();

  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("sukna-cart") || "[]"));
  assert.equal(cart.length, 1);
  assert.equal("handleColorId" in cart[0], false);
  assert.equal("handleColorNameAr" in cart[0], false);
  await page.goto(`${baseUrl}/cart`);
  assert.equal(await page.getByText("لا يوجد إكسسوار", { exact: false }).count(), 1);
});

test("admin can disable accessory colors for an individual product", async () => {
  mockAdminAuthenticated = false;
  lastAdminProductUpdate = null;
  await page.goto(`${baseUrl}/admin-portal`);
  await page.getByLabel("البريد الإلكتروني").fill("admin@example.test");
  await page.getByLabel("كلمة المرور").fill("test-only-password-123");
  await page.getByRole("button", { name: "دخول آمن" }).click();
  await page.getByRole("heading", { name: "صباح الخير، أهل الورشة." }).waitFor();
  await page.locator('nav[aria-label="أقسام الورشة"] button').nth(1).click();
  await page.getByRole("heading", { name: "كتالوج المنتجات" }).waitFor();
  await page.getByRole("button", { name: "تعديل", exact: true }).first().click();

  const accessoriesToggle = page.locator("label").filter({ hasText: "يتوفر إكسسوار لهذه القطعة" }).getByRole("checkbox");
  assert.equal(await accessoriesToggle.isChecked(), true);
  await accessoriesToggle.uncheck();
  assert.equal(await page.getByText("تم إيقاف الإكسسوارات لهذه القطعة؛ لن يظهر للعميل اختيار لون إضافي.").count(), 1);
  const updateResponse = page.waitForResponse((response) =>
    response.url().includes("/api/admin/products/") && response.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "حفظ القطعة" }).click();
  await updateResponse;
  assert.deepEqual(lastAdminProductUpdate?.accessoryColors, []);
  assert.ok(lastAdminProductUpdate?.variantImages.every((image) => image.accessoryColorId === null));
  mockAdminAuthenticated = false;
});

test("seasonal theme is applied and winter snow respects screen and motion preferences", async () => {
  seasonalTheme = "winter";
  winterSnowEnabled = false;
  await page.goto(baseUrl);
  assert.equal(await page.getByTestId("winter-snowfall").count(), 0);

  winterSnowEnabled = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl);
  const shell = page.locator(".storefront-shell");
  assert.equal(await shell.getAttribute("data-season"), "winter");
  assert.equal(await shell.getAttribute("data-snow"), "true");
  const primary = await shell.evaluate((element) => getComputedStyle(element).getPropertyValue("--primary"));
  assert.ok(primary.trim());
  assert.notEqual(await shell.evaluate((element) => getComputedStyle(element, "::before").backgroundImage), "none");
  const snowfall = page.getByTestId("winter-snowfall");
  await page.waitForFunction(() => document.querySelector("[data-testid='winter-snowfall']")?.getAttribute("data-motion-enabled") === "true");
  const mobileSnow = await snowfall.evaluate((canvas) => ({
    fixed: getComputedStyle(canvas).position,
    pointerEvents: getComputedStyle(canvas).pointerEvents,
    zIndex: Number(getComputedStyle(canvas).zIndex),
    width: canvas.getBoundingClientRect().width,
    count: Number(canvas.dataset.particleCount),
    motion: canvas.dataset.motionEnabled,
  }));
  assert.equal(mobileSnow.fixed, "fixed");
  assert.equal(mobileSnow.pointerEvents, "none");
  assert.ok(mobileSnow.zIndex < Number(await page.locator("header").first().evaluate((header) => getComputedStyle(header).zIndex)));
  assert.equal(mobileSnow.width, 390);
  assert.ok(mobileSnow.count <= 32);
  assert.equal(mobileSnow.motion, "true");

  await page.setViewportSize({ width: 768, height: 900 });
  await page.waitForFunction(() => Number(document.querySelector("[data-testid='winter-snowfall']")?.getAttribute("data-particle-count")) > 32);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => document.querySelector("[data-testid='winter-snowfall']")?.getAttribute("data-motion-enabled") === "false");
  assert.equal(await snowfall.getAttribute("data-particle-count"), "0");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  seasonalTheme = "default";
  winterSnowEnabled = false;
});

test("product detail keeps fixed dimensions, handle choice, and Latte in cart", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl);
  await page.evaluate(() => localStorage.removeItem("sukna-cart"));
  await page.reload();
  const productCard = page.getByTestId("card-product-shelf-bed");
  await page.getByRole("button", { name: "خصص القطعة", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "خصّص قطعتك" });
  await dialog.waitFor();
  assert.equal(await dialog.getByText("18 ملم", { exact: true }).count(), 1);
  const mainPhoto = dialog.locator(".aspect-square img").first();
  const photoBox = await dialog.locator(".aspect-square").first().boundingBox();
  assert.ok(photoBox && Math.abs(photoBox.width - photoBox.height) <= 1);
  assert.equal(await mainPhoto.evaluate((image) => getComputedStyle(image).objectFit), "contain");
  const firstFinish = dialog.getByRole("radio").first();
  await firstFinish.focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await dialog.getByRole("radio", { name: /الأسود/ }).getAttribute("aria-checked"), "true");
  await dialog.getByRole("radio", { name: /العسلي الجوزي/ }).click();
  await dialog.getByRole("button", { name: "أسود مطفي", exact: true }).click();
  assert.equal(await dialog.getByText("الأبعاد الثابتة").count(), 1);
  assert.equal(await dialog.getByLabel("الطول بالسنتيمتر").count(), 0);
  await dialog.getByRole("button", { name: "أضف إلى السلة", exact: true }).click();

  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("sukna-cart") || "[]"));
  assert.equal(cart.length, 1);
  assert.equal(cart[0].thicknessMm, 18);
  assert.equal(cart[0].colorNameAr, "لاتيه");
  assert.equal(cart[0].colorHex, "#C9B59A");
  assert.equal(cart[0].handleColorId, "matte-black");
  assert.equal(cart[0].handleColorNameAr, "أسود مطفي");
  assert.equal(cart[0].suggestedFinishId, "walnut-honey");
  assert.equal(cart[0].suggestedFinishNameAr, "العسلي الجوزي");
  assert.equal(cart[0].suggestedFinishHex, "#8B3A14");
  assert.deepEqual([cart[0].dimensions.lengthCm, cart[0].dimensions.widthCm, cart[0].dimensions.heightCm], [200, 120, 110]);
  await page.evaluate(() => {
    const oldCart = JSON.parse(localStorage.getItem("sukna-cart") || "[]");
    oldCart[0].thicknessMm = 27;
    oldCart[0].colorNameAr = "العسلي الجوزي";
    oldCart[0].colorHex = "#784420";
    localStorage.setItem("sukna-cart", JSON.stringify(oldCart));
  });
  await page.goto(`${baseUrl}/cart`);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("sukna-cart") || "[]")[0].thicknessMm), 18);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("sukna-cart") || "[]")[0].colorNameAr), "لاتيه");
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("sukna-cart") || "[]")[0].colorHex), "#C9B59A");
  assert.equal(await page.locator("canvas").count(), 0);
});

test("checkout disables CliQ when the workshop has not configured payment details", async () => {
  cliqAvailable = false;
  await page.goto(baseUrl);
  await page.evaluate(() => localStorage.setItem("sukna-cart", JSON.stringify([{
    key: "bed-checkout",
    productId: "shelf-bed",
    nameAr: "سرير سكنى بالرفوف",
    price: 220,
    image: "/assets/bed-white.webp",
    woodTypeAr: "MDF مغلف",
    colorNameAr: "الأبيض",
    colorHex: "#F4F2EC",
    thicknessMm: 18,
    dimensions: { lengthCm: 200, widthCm: 120, heightCm: 110 },
    notes: "",
    quantity: 1,
  }])));
  await page.goto(`${baseUrl}/cart`);
  const cliqOption = page.getByRole("radio", { name: "كليك" });
  await cliqOption.waitFor();
  assert.equal(await cliqOption.isDisabled(), true);
  assert.match(await page.getByText("خيار كليك غير متاح حالياً حتى تُكمل الورشة بيانات الدفع.").textContent(), /غير متاح/);
  cliqAvailable = true;
});
