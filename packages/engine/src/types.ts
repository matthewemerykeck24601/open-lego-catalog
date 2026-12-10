export type Rotation = 0 | 90 | 180 | 270;

/** One part placed in the model. Position is the min corner of the rotated footprint. */
export interface Placement {
  uid: string;
  /** Part id (Rebrickable part number). */
  part: string;
  /** Rebrickable color id. */
  color: number;
  /** Studs; multiples of 0.5 allowed for jumper offsets. */
  x: number;
  /** Plates; the bottom of the part. Ground (top of the baseplate) is y = 0. */
  y: number;
  z: number;
  rot: Rotation;
  /** Optional label of the macro or sub-assembly that placed it (e.g. "wall:north"). */
  group?: string;
}

export type Severity = "error" | "warning";

export interface Issue {
  severity: Severity;
  code: string;
  message: string;
  parts?: string[];
  at?: [number, number, number];
}

export type Facing = "north" | "south" | "east" | "west";

/** Rotation that makes a directional part's front face the given side. */
export const FACING_TO_ROT: Record<Facing, Rotation> = { south: 0, west: 90, north: 180, east: 270 };
export const ROT_TO_FACING: Record<Rotation, Facing> = { 0: "south", 90: "west", 180: "north", 270: "east" };
