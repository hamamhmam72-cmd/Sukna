import assert from "node:assert/strict";
import { test } from "node:test";
import { clearProductSpaceThumbnails, readProductSpaceTest, saveProductSpaceTest } from "./room-space-preferences.ts";

const room = { lengthCm: 420, widthCm: 360, heightCm: 270 };
const thumbnail = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==";
const photoPath = "/objects/uploads/123e4567-e89b-42d3-a456-426614174000";

test("product space measurements and room image stay scoped to that product", () => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };

  assert.equal(saveProductSpaceTest("bed-1", {
    roomDimensions: room,
    roomPhotoPath: photoPath,
    roomPhotoThumbnail: thumbnail,
  }), true);
  assert.deepEqual(readProductSpaceTest("bed-1"), {
    roomDimensions: room,
    roomPhotoPath: photoPath,
    roomPhotoThumbnail: thumbnail,
  });
  assert.equal(readProductSpaceTest("desk-1"), null);
  clearProductSpaceThumbnails();
  assert.deepEqual(readProductSpaceTest("bed-1"), {
    roomDimensions: room,
    roomPhotoPath: photoPath,
    roomPhotoThumbnail: null,
  });
  delete globalThis.localStorage;
});

test("product space preferences reject invalid dimensions and malformed photo paths", () => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };

  assert.equal(saveProductSpaceTest("bed-1", {
    roomDimensions: { lengthCm: 0, widthCm: 360, heightCm: 270 },
    roomPhotoPath: "/objects/uploads/not-a-uuid",
    roomPhotoThumbnail: "data:text/html;base64,PHNjcmlwdD4=",
  }), false);
  assert.equal(readProductSpaceTest("bed-1"), null);
  delete globalThis.localStorage;
});
