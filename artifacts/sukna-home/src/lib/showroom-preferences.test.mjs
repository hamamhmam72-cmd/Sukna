import assert from "node:assert/strict";
import test from "node:test";
import {
  readShowroomPreferences,
  saveShowroomFinish,
} from "../components/showroom/palette.ts";

const storage = new Map();

test.beforeEach(() => {
  storage.clear();
  globalThis.window = {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  };
});

test("showroom finish persists without saving product dimensions", () => {
  saveShowroomFinish("#784420");
  assert.deepEqual(readShowroomPreferences(), { finishHex: "#784420" });
  assert.deepEqual(JSON.parse(storage.get("sukna-showroom-preferences")), { finishHex: "#784420" });
});

test("legacy room-dimension preferences are discarded", () => {
  storage.set("sukna-showroom-preferences", JSON.stringify({
    finishHex: "not-a-color",
    dimensionsByProduct: {
      "bed-1": { lengthCm: 200, widthCm: 160, heightCm: 40 },
    },
  }));

  assert.deepEqual(readShowroomPreferences(), {});
  assert.deepEqual(JSON.parse(storage.get("sukna-showroom-preferences")), {});
});
