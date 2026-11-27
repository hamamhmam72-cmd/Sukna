import assert from "node:assert/strict";
import test from "node:test";
import {
  readShowroomPreferences,
  saveShowroomDimensions,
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

test("showroom finish persists with dimensions scoped to the selected product", () => {
  saveShowroomFinish("#784420");
  saveShowroomDimensions("bed-1", { lengthCm: 210, widthCm: 170, heightCm: 50 });
  saveShowroomDimensions("desk-1", { lengthCm: 140, widthCm: 70, heightCm: 75 });

  assert.deepEqual(readShowroomPreferences("bed-1"), {
    finishHex: "#784420",
    dimensions: { lengthCm: 210, widthCm: 170, heightCm: 50 },
  });
  assert.deepEqual(readShowroomPreferences("desk-1"), {
    finishHex: "#784420",
    dimensions: { lengthCm: 140, widthCm: 70, heightCm: 75 },
  });
  assert.deepEqual(readShowroomPreferences("wardrobe-1"), {
    finishHex: "#784420",
    dimensions: undefined,
  });
});

test("invalid stored preferences are ignored", () => {
  storage.set("sukna-showroom-preferences", JSON.stringify({
    finishHex: "not-a-color",
    dimensionsByProduct: {
      "bed-1": { lengthCm: 0, widthCm: 160, heightCm: 40 },
    },
  }));

  assert.deepEqual(readShowroomPreferences("bed-1"), {
    finishHex: undefined,
    dimensions: undefined,
  });
});
