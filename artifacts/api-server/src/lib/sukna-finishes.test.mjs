import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getDefaultSuggestedFinishIds,
  isValidSuggestedFinishIds,
  resolveSuggestedFinishIds,
  SUGGESTED_FINISHES,
} from "../../../../lib/api-zod/src/sukna-finishes.ts";

test("the finish palette contains fourteen labeled image swatches with valid colors", () => {
  assert.equal(SUGGESTED_FINISHES.length, 14);
  for (const finish of SUGGESTED_FINISHES) {
    assert.match(finish.hex, /^#[0-9A-F]{6}$/);
    assert.ok(finish.nameAr.length > 0);
    assert.ok(finish.image?.startsWith("/assets/finishes/"));
  }
});

test("category defaults contain four to six unique finish ids", () => {
  for (const category of ["beds", "desks", "bedroom-sets", "wardrobes", "shoe-cabinets", "shelves"]) {
    const ids = getDefaultSuggestedFinishIds(category);
    assert.ok(ids.length >= 4 && ids.length <= 6, `${category} has ${ids.length} suggested finishes`);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(isValidSuggestedFinishIds(ids), true);
  }
});

test("unset products receive category defaults while an explicit empty choice stays empty", () => {
  assert.deepEqual(resolveSuggestedFinishIds("shelves", null), getDefaultSuggestedFinishIds("shelves"));
  assert.deepEqual(resolveSuggestedFinishIds("shelves", []), []);
  assert.deepEqual(resolveSuggestedFinishIds("shelves", ["white", "unknown", "white"]), ["white"]);
  assert.equal(isValidSuggestedFinishIds(["white", "white"]), false);
  assert.equal(isValidSuggestedFinishIds(["unknown"]), false);
});
