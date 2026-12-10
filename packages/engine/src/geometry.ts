/**
 * Coordinate transforms between a part's local frame (rotation 0) and the
 * model's world grid. Rotation is about +y; the placement position is always
 * the min corner of the rotated footprint, so rotating never moves the part
 * out of its box.
 *
 *   rot 0   : front faces +z (south)
 *   rot 90  : front faces -x (west)
 *   rot 180 : front faces -z (north)
 *   rot 270 : front faces +x (east)
 */
import type { PartDef, Vec3 } from "@imagidraft/parts";
import type { Placement, Rotation } from "./types.ts";

export function rotatedSize(def: PartDef, rot: Rotation): { w: number; d: number; h: number } {
  const { w, d, h } = def.size;
  return rot === 90 || rot === 270 ? { w: d, d: w, h } : { w, d, h };
}

/** Rotate a local (x, z) point inside a w x d footprint. */
export function rotateXZ(px: number, pz: number, w: number, d: number, rot: Rotation): [number, number] {
  switch (rot) {
    case 0:
      return [px, pz];
    case 90:
      return [d - pz, px];
    case 180:
      return [w - px, d - pz];
    case 270:
      return [pz, w - px];
  }
}

/** Inverse of rotateXZ: world-relative point back into the local frame. */
export function unrotateXZ(qx: number, qz: number, w: number, d: number, rot: Rotation): [number, number] {
  switch (rot) {
    case 0:
      return [qx, qz];
    case 90:
      return [qz, d - qx];
    case 180:
      return [w - qx, d - qz];
    case 270:
      return [w - qz, qx];
  }
}

export function toWorldPoint(p: Placement, def: PartDef, v: Vec3): Vec3 {
  const [x, z] = rotateXZ(v[0], v[2], def.size.w, def.size.d, p.rot);
  return [p.x + x, p.y + v[1], p.z + z];
}

/** World cells occupied by a placement, as min corners [x, y, z] (x, z may be .5 for offset parts). */
export function worldCells(p: Placement, def: PartDef): Vec3[] {
  return def.cells.map(([cx, cy, cz]) => {
    const [x, z] = rotateXZ(cx + 0.5, cz + 0.5, def.size.w, def.size.d, p.rot);
    return [p.x + x - 0.5, p.y + cy, p.z + z - 0.5];
  });
}

/** Keys of the half-stud cells a placement occupies (4 per unit cell). */
export function halfCellKeys(p: Placement, def: PartDef): string[] {
  const keys: string[] = [];
  for (const [x, y, z] of worldCells(p, def)) {
    const hx = Math.round(x * 2);
    const hz = Math.round(z * 2);
    keys.push(`${hx},${y},${hz}`, `${hx + 1},${y},${hz}`, `${hx},${y},${hz + 1}`, `${hx + 1},${y},${hz + 1}`);
  }
  return keys;
}

/** Key of a connector point (stud or socket centre) on the half-stud grid. */
export function pointKey(v: Vec3): string {
  return `${Math.round(v[0] * 2)},${Math.round(v[1])},${Math.round(v[2] * 2)}`;
}

export function worldStuds(p: Placement, def: PartDef): Vec3[] {
  return def.studs.map((s) => toWorldPoint(p, def, s));
}

export function worldSockets(p: Placement, def: PartDef): Vec3[] {
  return def.sockets.map((s) => toWorldPoint(p, def, s));
}

export interface Box {
  min: Vec3;
  max: Vec3;
}

export function placementBox(p: Placement, def: PartDef): Box {
  const s = rotatedSize(def, p.rot);
  return { min: [p.x, p.y, p.z], max: [p.x + s.w, p.y + s.h, p.z + s.d] };
}

export function unionBox(a: Box | null, b: Box): Box {
  if (!a) return { min: [...b.min] as Vec3, max: [...b.max] as Vec3 };
  return {
    min: [Math.min(a.min[0], b.min[0]), Math.min(a.min[1], b.min[1]), Math.min(a.min[2], b.min[2])],
    max: [Math.max(a.max[0], b.max[0]), Math.max(a.max[1], b.max[1]), Math.max(a.max[2], b.max[2])],
  };
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[1] < b.max[1] && b.min[1] < a.max[1] && a.min[2] < b.max[2] && b.min[2] < a.max[2];
}

export function normRot(r: number): Rotation {
  const v = (((Math.round(r / 90) * 90) % 360) + 360) % 360;
  return v as Rotation;
}
