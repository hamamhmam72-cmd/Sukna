import test from "node:test";
import assert from "node:assert/strict";
import { isSafeCleanupObjectPath, parseCleanupOptions } from "./sukna-upload-cleanup.ts";

test("cleanup defaults to a bounded dry run", () => {
  assert.deepEqual(parseCleanupOptions([]), {
    execute: false,
    graceDays: 30,
    limit: 25,
    approvedGraceDays: null,
    approveProductionDeletion: false,
  });
});

test("destructive runs require the exact grace approval and production approval", () => {
  assert.throws(() => parseCleanupOptions(["--execute"]), /approve-grace-days/);
  assert.throws(() => parseCleanupOptions([
    "--execute", "--grace-days=30", "--approve-grace-days=30",
  ]), /approve-production-deletion/);
  assert.throws(() => parseCleanupOptions([
    "--execute", "--grace-days=30", "--approve-grace-days=60", "--approve-production-deletion",
  ]), /matching the selected grace period/);
  assert.throws(() => parseCleanupOptions([
    "--execute", "--grace-days=60", "--approve-grace-days=60", "--approve-production-deletion",
  ]), /approved only for 30 days/);
  assert.deepEqual(parseCleanupOptions([
    "--execute", "--grace-days=30", "--approve-grace-days=30", "--approve-production-deletion",
  ]), {
    execute: true,
    graceDays: 30,
    limit: 25,
    approvedGraceDays: 30,
    approveProductionDeletion: true,
  });
});

test("cleanup bounds reject unbounded or duplicate options", () => {
  assert.throws(() => parseCleanupOptions(["--limit=101"]), /between 1 and 100/);
  assert.throws(() => parseCleanupOptions(["--grace-days=0"]), /between 1 and 365/);
  assert.throws(() => parseCleanupOptions(["--limit=10", "--limit=20"]), /Duplicate option/);
  assert.throws(() => parseCleanupOptions(["--execute", "--dry-run"]), /Choose either/);
});

test("cleanup paths are limited to generated guest receipt and room object names", () => {
  const uuid = "0c5d7f19-24a1-46b0-9f75-a5c11b60b456";
  assert.equal(isSafeCleanupObjectPath(`receipt/${uuid}.jpg`), true);
  assert.equal(isSafeCleanupObjectPath(`room-photo/${uuid}.mp4`), true);
  assert.equal(isSafeCleanupObjectPath(`product-image/${uuid}.webp`), false);
  assert.equal(isSafeCleanupObjectPath(`receipt/../../orders.json`), false);
  assert.equal(isSafeCleanupObjectPath(`receipt/${uuid}.exe`), false);
});
