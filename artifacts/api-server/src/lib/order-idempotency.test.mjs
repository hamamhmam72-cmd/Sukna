import assert from "node:assert/strict";
import { test } from "node:test";
import { createOrRecoverOrder, recoverOrderConfirmation } from "./order-idempotency.ts";

function orderStore() {
  const orders = new Map();
  let insertCount = 0;

  return {
    orders,
    get insertCount() { return insertCount; },
    find: async (key) => orders.get(key) ?? null,
    insert: async (key, confirmation) => {
      insertCount += 1;
      if (orders.has(key)) return { value: confirmation, error: { code: "23505" } };
      orders.set(key, confirmation);
      return { value: confirmation, error: null };
    },
  };
}

test("simultaneous submissions create one order and share its confirmation", async () => {
  const store = orderStore();
  const key = "checkout-attempt";
  const expected = { orderId: "SK-ORIGINAL", total: 240 };
  let releaseLookups;
  const lookupsReady = new Promise((resolve) => { releaseLookups = resolve; });
  let lookupCount = 0;
  const findExisting = async () => {
    lookupCount += 1;
    if (lookupCount === 2) releaseLookups();
    await lookupsReady;
    return store.find(key);
  };
  const submit = () => createOrRecoverOrder(
    findExisting,
    () => store.insert(key, expected),
  );

  const results = await Promise.all([submit(), submit()]);

  assert.deepEqual(results.map((result) => "value" in result ? result.value : null), [expected, expected]);
  assert.equal(results.filter((result) => "replayed" in result && result.replayed).length, 1);
  assert.equal(store.insertCount, 2);
  assert.equal(store.orders.size, 1);
});

test("a retry after a committed insert with a lost response returns the original confirmation", async () => {
  const store = orderStore();
  const key = "checkout-attempt";
  const original = { orderId: "SK-ORIGINAL", total: 240 };

  await assert.rejects(createOrRecoverOrder(
    () => store.find(key),
    async () => {
      await store.insert(key, original);
      throw new Error("connection closed before the response arrived");
    },
  ), /connection closed/);

  const retry = await createOrRecoverOrder(
    () => store.find(key),
    () => store.insert(key, { orderId: "SK-DUPLICATE", total: 1 }),
  );

  assert.deepEqual(retry, { value: original, replayed: true });
  assert.equal(store.insertCount, 1);
  assert.equal(store.orders.size, 1);
});

test("recovery returns the saved confirmation without creating another order", async () => {
  const confirmation = { orderId: "SK-ORIGINAL", total: 240 };
  const result = await recoverOrderConfirmation(async () => confirmation);

  assert.deepEqual(result, { confirmation });
});

test("recovery reports an attempt that has not saved an order", async () => {
  const result = await recoverOrderConfirmation(async () => null);

  assert.deepEqual(result, { confirmation: null });
});
