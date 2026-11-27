import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import { CreateOrderResponse } from "../../../../lib/api-zod/src/generated/api.ts";
import { createOrRecoverOrder } from "./order-idempotency.ts";
import { mapOrderConfirmation } from "./order-confirmation.ts";

const databaseUrl = process.env.SUKNA_IDEMPOTENCY_TEST_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    "Set SUKNA_IDEMPOTENCY_TEST_DATABASE_URL to a disposable local database named sukna_idempotency_test_*.",
  );
}

const parsedDatabaseUrl = new URL(databaseUrl);
const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const databaseName = decodeURIComponent(parsedDatabaseUrl.pathname.slice(1));
const matchesConfiguredTarget = (configuredUrl) => {
  if (!configuredUrl) return false;
  try {
    const configured = new URL(configuredUrl);
    return configured.hostname === parsedDatabaseUrl.hostname
      && (configured.port || "5432") === (parsedDatabaseUrl.port || "5432")
      && configured.pathname === parsedDatabaseUrl.pathname;
  } catch {
    return false;
  }
};
if (
  !localHosts.has(parsedDatabaseUrl.hostname)
  || !databaseName.startsWith("sukna_idempotency_test_")
  || matchesConfiguredTarget(process.env.DATABASE_URL)
  || matchesConfiguredTarget(process.env.SUPABASE_DATABASE_URL)
) {
  throw new Error(
    "The idempotency integration test only accepts a disposable local sukna_idempotency_test_* database.",
  );
}

const pool = new Pool({ connectionString: databaseUrl, max: 4 });
const testSchema = `sukna_idempotency_${process.pid}_${randomUUID().replaceAll("-", "")}`;
const qualified = (table) => `"${testSchema}"."${table}"`;

before(async () => {
  await pool.query(`CREATE SCHEMA "${testSchema}"`);
  await pool.query(`
    CREATE TABLE ${qualified("sukna_orders")} (
      id text PRIMARY KEY,
      checkout_attempt_key text,
      full_name text NOT NULL,
      phone text NOT NULL,
      payment_method text NOT NULL,
      cliq_reference text,
       receipt_path text,
       room_photo_path text,
      room_dimensions jsonb,
      notes text,
      grand_total_jod numeric NOT NULL,
      stage text NOT NULL DEFAULT 'received',
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX sukna_orders_checkout_attempt_key_idx
      ON ${qualified("sukna_orders")}(checkout_attempt_key)
      WHERE checkout_attempt_key IS NOT NULL
  `);
  await pool.query(`
    CREATE TABLE ${qualified("sukna_order_items")} (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      order_id text NOT NULL REFERENCES ${qualified("sukna_orders")}(id),
      product_name_ar text NOT NULL,
      color_name_ar text NOT NULL,
      color_hex text NOT NULL,
      dimensions jsonb NOT NULL,
      notes text NOT NULL,
      wood_type_ar text NOT NULL,
      thickness_mm integer,
      price_jod numeric NOT NULL,
      quantity integer NOT NULL,
      image_url text
    )
  `);
  await pool.query(`
    CREATE TABLE ${qualified("sukna_products")} (
      id text PRIMARY KEY,
      stock_quantity integer NOT NULL CHECK (stock_quantity >= 0)
    )
  `);
  await pool.query(`
    CREATE TABLE ${qualified("sukna_uploads")} (
      object_path text PRIMARY KEY,
      purpose text NOT NULL,
      expires_at timestamptz NOT NULL,
      uploaded_at timestamptz,
      claimed_order_id text,
      cleanup_run_id text
    )
  `);
});

after(async () => {
  try {
    await pool.query(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
  } finally {
    await pool.end();
  }
});

async function confirmationForAttempt(checkoutAttemptKey) {
  const { rows: [order] } = await pool.query(
    `SELECT * FROM ${qualified("sukna_orders")} WHERE checkout_attempt_key = $1 LIMIT 1`,
    [checkoutAttemptKey],
  );
  if (!order) return null;

  const { rows: items } = await pool.query(
    `SELECT * FROM ${qualified("sukna_order_items")} WHERE order_id = $1 ORDER BY id`,
    [order.id],
  );

  return CreateOrderResponse.parse(mapOrderConfirmation({
    id: order.id,
    stage: order.stage,
    fullName: order.full_name,
    phone: order.phone,
    paymentMethod: order.payment_method,
    cliqReference: order.cliq_reference,
    roomDimensions: order.room_dimensions,
    notes: order.notes,
    grandTotalJod: order.grand_total_jod,
    createdAt: order.created_at,
  }, items.map((item) => ({
    productNameAr: item.product_name_ar,
    colorNameAr: item.color_name_ar,
    colorHex: item.color_hex,
    dimensions: item.dimensions,
    notes: item.notes,
    woodTypeAr: item.wood_type_ar,
    thicknessMm: item.thickness_mm,
    priceJod: item.price_jod,
    quantity: item.quantity,
    imageUrl: item.image_url,
  })), (path) => path ?? null));
}

async function insertOrder(checkoutAttemptKey, input, options = {}) {
  const {
    stockReservation = null,
    receiptPath = null,
    roomPhotoPath = null,
    failAfterUploadClaim = false,
  } = options;
  const client = await pool.connect();
  const orderId = `SK-${randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`;
  try {
    await client.query("BEGIN");
    if (stockReservation) {
      const { rows: [product] } = await client.query(
        `SELECT stock_quantity FROM ${qualified("sukna_products")} WHERE id = $1 FOR UPDATE`,
        [stockReservation.productId],
      );
      if (!product || product.stock_quantity < stockReservation.quantity) {
        throw new Error("insufficient tracked stock");
      }
    }
    await client.query(
      `INSERT INTO ${qualified("sukna_orders")}
        (id, checkout_attempt_key, full_name, phone, payment_method, cliq_reference,
         receipt_path, room_photo_path, room_dimensions, notes, grand_total_jod, stage)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'received')`,
      [
        orderId,
        checkoutAttemptKey,
        input.fullName,
        input.phone,
        input.paymentMethod,
        input.cliqReference,
        receiptPath,
        roomPhotoPath,
        input.roomDimensions ?? null,
        input.notes ?? null,
        input.grandTotalJod,
      ],
    );
    const uploadPaths = [...new Set([receiptPath, roomPhotoPath].filter(Boolean))];
    if (uploadPaths.length) {
      const { rows: claimed } = await client.query(
        `UPDATE ${qualified("sukna_uploads")}
         SET claimed_order_id = $1
         WHERE object_path = ANY($2::text[])
           AND expires_at > now()
           AND uploaded_at IS NOT NULL
           AND claimed_order_id IS NULL
           AND cleanup_run_id IS NULL
         RETURNING object_path`,
        [orderId, uploadPaths],
      );
      if (claimed.length !== uploadPaths.length) {
        throw new Error("uploaded file could not be claimed");
      }
    }
    if (failAfterUploadClaim) throw new Error("simulated order detail failure");
    await client.query(
      `INSERT INTO ${qualified("sukna_order_items")}
        (order_id, product_name_ar, color_name_ar, color_hex, dimensions, notes,
         wood_type_ar, thickness_mm, price_jod, quantity, image_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        orderId,
        input.items[0].productNameAr,
        input.items[0].colorNameAr,
        input.items[0].colorHex,
        input.items[0].dimensions,
        input.items[0].notes,
        input.items[0].woodTypeAr,
        input.items[0].thicknessMm,
        input.items[0].priceJod,
        input.items[0].quantity,
        input.items[0].imageUrl,
      ],
    );
    if (stockReservation) {
      await client.query(
        `UPDATE ${qualified("sukna_products")}
         SET stock_quantity = GREATEST(0, stock_quantity - $2)
         WHERE id = $1`,
        [stockReservation.productId, stockReservation.quantity],
      );
    }
    await client.query("COMMIT");
    return { value: await confirmationForAttempt(checkoutAttemptKey), error: null };
  } catch (error) {
    await client.query("ROLLBACK");
    return { value: null, error };
  } finally {
    client.release();
  }
}

async function seedTrackedProduct(productId, stockQuantity) {
  await pool.query(
    `INSERT INTO ${qualified("sukna_products")} (id, stock_quantity) VALUES ($1, $2)`,
    [productId, stockQuantity],
  );
}

async function trackedStockQuantity(productId) {
  const { rows: [product] } = await pool.query(
    `SELECT stock_quantity FROM ${qualified("sukna_products")} WHERE id = $1`,
    [productId],
  );
  return product?.stock_quantity ?? null;
}

async function seedReceiptUpload(objectPath) {
  await pool.query(
    `INSERT INTO ${qualified("sukna_uploads")}
       (object_path, purpose, expires_at, uploaded_at)
     VALUES ($1, 'receipt', now() + interval '1 day', now())`,
    [objectPath],
  );
}

async function claimedOrderForUpload(objectPath) {
  const { rows: [upload] } = await pool.query(
    `SELECT claimed_order_id FROM ${qualified("sukna_uploads")} WHERE object_path = $1`,
    [objectPath],
  );
  return upload?.claimed_order_id ?? null;
}

async function orderCountForAttempt(checkoutAttemptKey) {
  const { rows: [result] } = await pool.query(
    `SELECT count(*)::integer AS count FROM ${qualified("sukna_orders")} WHERE checkout_attempt_key = $1`,
    [checkoutAttemptKey],
  );
  return result.count;
}

function sampleConfirmation(orderId) {
  return {
    orderId,
    status: "received",
    fullName: "سامي أحمد خالد",
    phone: "+962790000000",
    paymentMethod: "cash",
    cliqReference: null,
    roomDimensions: null,
    notes: null,
    grandTotalJod: 240,
    createdAt: new Date().toISOString(),
    items: [{
      productNameAr: "سرير خشبي",
      colorNameAr: "جوز",
      colorHex: "#604020",
      dimensions: { lengthCm: 200, widthCm: 160, heightCm: 90 },
      notes: "",
      woodTypeAr: "بلوط",
      thicknessMm: 18,
      priceJod: 240,
      quantity: 1,
      imageUrl: null,
    }],
  };
}

test("concurrent submissions persist one order and return the same API confirmation", async () => {
  const checkoutAttemptKey = `integration-${randomUUID()}`;
  const productId = `tracked-product-${randomUUID()}`;
  const requestedQuantity = 2;
  const startingStock = 9;
  const input = sampleConfirmation("unused-before-insert");
  await seedTrackedProduct(productId, startingStock);
  let lookupCount = 0;
  let releaseInitialLookups;
  const initialLookupsFinished = new Promise((resolve) => {
    releaseInitialLookups = resolve;
  });
  const findExisting = async () => {
    const existing = await confirmationForAttempt(checkoutAttemptKey);
    if (lookupCount < 2) {
      lookupCount += 1;
      if (lookupCount === 2) releaseInitialLookups();
      await initialLookupsFinished;
    }
    return existing;
  };
  const submit = () => createOrRecoverOrder(
    findExisting,
    () => insertOrder(checkoutAttemptKey, input, {
      stockReservation: { productId, quantity: requestedQuantity },
    }),
  );

  const results = await Promise.all([submit(), submit()]);
  const confirmations = results.map((result) => {
    assert.ok("value" in result);
    return result.value;
  });
  const { rows: [count] } = await pool.query(
    `SELECT count(*)::integer AS count FROM ${qualified("sukna_orders")} WHERE checkout_attempt_key = $1`,
    [checkoutAttemptKey],
  );

  assert.deepEqual(confirmations[0], confirmations[1]);
  assert.match(confirmations[0].orderId, /^SK-[A-F0-9]{20}$/);
  assert.equal(count.count, 1);
  assert.equal(confirmations[0].items.length, 1);
  assert.equal(await trackedStockQuantity(productId), startingStock - requestedQuantity);
});

test("a duplicate-key insert failure does not reserve tracked stock again", async () => {
  const checkoutAttemptKey = `integration-${randomUUID()}`;
  const productId = `tracked-product-${randomUUID()}`;
  const requestedQuantity = 2;
  const input = sampleConfirmation("unused-before-insert");
  await seedTrackedProduct(productId, 9);

  const winner = await insertOrder(checkoutAttemptKey, input, {
    stockReservation: { productId, quantity: requestedQuantity },
  });
  assert.equal(winner.error, null);
  const stockAfterWinner = await trackedStockQuantity(productId);
  assert.equal(stockAfterWinner, 7);

  const failedDuplicate = await insertOrder(
    checkoutAttemptKey,
    sampleConfirmation("SK-DUPLICATE"),
    { stockReservation: { productId, quantity: requestedQuantity } },
  );

  assert.equal(failedDuplicate.error?.code, "23505");
  assert.equal(await orderCountForAttempt(checkoutAttemptKey), 1);
  assert.equal(await trackedStockQuantity(productId), stockAfterWinner);
});

test("a failed order transaction releases its receipt for a valid retry", async () => {
  const checkoutAttemptKey = `integration-${randomUUID()}`;
  const receiptPath = `uploads/receipts/${randomUUID()}.png`;
  const input = sampleConfirmation("unused-before-insert");
  await seedReceiptUpload(receiptPath);

  const failedAttempt = await insertOrder(checkoutAttemptKey, input, {
    receiptPath,
    failAfterUploadClaim: true,
  });

  assert.match(failedAttempt.error?.message ?? "", /simulated order detail failure/);
  assert.equal(await orderCountForAttempt(checkoutAttemptKey), 0);
  assert.equal(await claimedOrderForUpload(receiptPath), null);

  const retry = await insertOrder(checkoutAttemptKey, input, { receiptPath });

  assert.equal(retry.error, null);
  assert.ok(retry.value);
  assert.equal(await orderCountForAttempt(checkoutAttemptKey), 1);
  assert.equal(await claimedOrderForUpload(receiptPath), retry.value.orderId);
});

test("a retry after a committed insert and lost response returns the original confirmation", async () => {
  const checkoutAttemptKey = `integration-${randomUUID()}`;
  const original = sampleConfirmation("unused-before-insert");

  await assert.rejects(createOrRecoverOrder(
    () => confirmationForAttempt(checkoutAttemptKey),
    async () => {
      await insertOrder(checkoutAttemptKey, original);
      throw new Error("connection closed before the response arrived");
    },
  ), /connection closed/);

  const retry = await createOrRecoverOrder(
    () => confirmationForAttempt(checkoutAttemptKey),
    () => insertOrder(checkoutAttemptKey, sampleConfirmation("SK-DUPLICATE")),
  );
  const { rows: [count] } = await pool.query(
    `SELECT count(*)::integer AS count FROM ${qualified("sukna_orders")} WHERE checkout_attempt_key = $1`,
    [checkoutAttemptKey],
  );

  assert.deepEqual(retry, {
    value: await confirmationForAttempt(checkoutAttemptKey),
    replayed: true,
  });
  assert.notEqual(retry.value.orderId, "SK-DUPLICATE");
  assert.equal(count.count, 1);
});
