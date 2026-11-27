import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAMERA_BOUNDS,
  TARGET_BOUNDS,
  clampVectorToBounds,
  getZoneCamera,
} from './camera.ts';
import { ZONES } from './palette.ts';

function isInsideBounds(vector, bounds) {
  return vector.every((coordinate, index) =>
    coordinate >= bounds.min[index] && coordinate <= bounds.max[index]
  );
}

test('every showroom zone has a camera and target inside the safe room bounds', () => {
  for (const zone of ZONES) {
    const camera = getZoneCamera(zone.id);
    assert.ok(isInsideBounds(camera.cam, CAMERA_BOUNDS), `${zone.id} camera is in bounds`);
    assert.ok(isInsideBounds(camera.target, TARGET_BOUNDS), `${zone.id} target is in bounds`);
  }
});

test('camera and target coordinates are clamped to their safe bounds', () => {
  const camera = { x: -99, y: 99, z: 99 };
  const target = { x: 99, y: -99, z: -99 };

  clampVectorToBounds(camera, CAMERA_BOUNDS);
  clampVectorToBounds(target, TARGET_BOUNDS);

  assert.deepEqual(camera, {
    x: CAMERA_BOUNDS.min[0],
    y: CAMERA_BOUNDS.max[1],
    z: CAMERA_BOUNDS.max[2],
  });
  assert.deepEqual(target, {
    x: TARGET_BOUNDS.max[0],
    y: TARGET_BOUNDS.min[1],
    z: TARGET_BOUNDS.min[2],
  });
});
