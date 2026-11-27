import { ZONES, type Zone } from './palette.ts';

export type CameraBounds = {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
};

export type MutableVector3 = { x: number; y: number; z: number };

export const CAMERA_BOUNDS: CameraBounds = {
  min: [-3.4, 0.5, -2.3],
  max: [3.4, 2.5, 3.5],
};

export const TARGET_BOUNDS: CameraBounds = {
  min: [-3.2, 0.45, -2.35],
  max: [3.2, 2.35, 3.25],
};

export function getZoneCamera(zone: Zone) {
  return ZONES.find((item) => item.id === zone) ?? ZONES[0];
}

export function clampVectorToBounds(vector: MutableVector3, bounds: CameraBounds) {
  vector.x = Math.min(bounds.max[0], Math.max(bounds.min[0], vector.x));
  vector.y = Math.min(bounds.max[1], Math.max(bounds.min[1], vector.y));
  vector.z = Math.min(bounds.max[2], Math.max(bounds.min[2], vector.z));
}
