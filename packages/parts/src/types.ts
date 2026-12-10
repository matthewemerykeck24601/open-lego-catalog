/**
 * Parts library types.
 *
 * Grid units used everywhere in ImagiDraft:
 *   x, z : studs (1 stud = 8 mm = 20 LDraw units)
 *   y    : plates (1 plate = 3.2 mm = 8 LDraw units; 1 brick = 3 plates)
 *   +y is up, +z is the front ("south", toward the default camera), +x is east.
 *
 * Every part is described at rotation 0 inside its footprint box
 * [0, w] x [0, h] x [0, d] (x, y, z). Positions of studs and sockets are
 * continuous centres (a 1x1 cell's stud is at x = 0.5, z = 0.5).
 */

export type Vec3 = [number, number, number];

export type PartCategory =
  | "baseplate"
  | "brick"
  | "plate"
  | "tile"
  | "slope"
  | "slope-inverted"
  | "slope-ridge"
  | "slope-corner"
  | "curved"
  | "arch"
  | "round"
  | "cone"
  | "window"
  | "glass"
  | "door-frame"
  | "door"
  | "panel"
  | "fence"
  | "wedge"
  | "bracket"
  | "special"
  | "plant";

/** How a renderer should draw the part. Clients may substitute real LDraw meshes later. */
export type RenderShape =
  | { kind: "cells" } // union of occupied cells (boxes), with studs
  | { kind: "slope"; profile: Array<[number, number]> } // (z, y) polygon at rot 0, extruded along x
  | { kind: "cylinder" } // round brick/plate/tile filling the footprint
  | { kind: "cone"; topRadius: number } // radius at top as a fraction of the footprint radius
  | { kind: "dome" }
  | { kind: "arch"; openH: number } // arch: legs at the ends, curved opening openH plates tall
  | { kind: "frame"; door?: boolean } // window/door frame: posts, lintel and sill around an opening
  | { kind: "glass" } // thin transparent pane, centred in the footprint depth
  | { kind: "door" } // thin slab, centred in the footprint depth
  | { kind: "plant"; style: "bush" | "pine" | "flower" | "leaves" }
  | { kind: "bar" }; // thin vertical post (antenna, lamp post)

export interface PartDef {
  /** Rebrickable part number (the id used everywhere in ImagiDraft). */
  id: string;
  /** BrickLink item number (usually equal to id). */
  bricklinkId: string;
  /** LDraw file name, e.g. "3001.dat". */
  ldraw: string;
  /**
   * How the LDraw part sits relative to ImagiDraft's rotation-0 frame, from
   * scripts/import-ldraw.ts: extra rotation about y (degrees) and where the
   * LDraw origin is relative to the body's centre-top, in LDraw units/axes.
   */
  ldrawFrame?: { rot: number; offset: [number, number, number] };
  name: string;
  category: PartCategory;
  /** Footprint width (x studs), depth (z studs), height (y plates) at rotation 0. */
  size: { w: number; d: number; h: number };
  /** Occupied unit cells (integer x, y, z) at rotation 0, used for collisions. */
  cells: Vec3[];
  /** Stud centres on top surfaces: [x, y, z] where y is the surface height in plates. */
  studs: Vec3[];
  /** Anti-stud (socket) centres on bottom surfaces: [x, y, z] where y is the surface height. */
  sockets: Vec3[];
  /** Side studs (SNOT). Stored for the future; the v1 engine does not connect them. */
  sideStuds?: Vec3[];
  /** For glass and doors: the frame slot this part fits into. */
  insert?: string;
  /** For frames: the slot this part provides. */
  slot?: string;
  /** True when the part has a front (slopes, windows, doors): rotation matters visually. */
  directional?: boolean;
  render: RenderShape;
  tags: string[];
  /** Short note shown to the designer AI. */
  note?: string;
  /** Rebrickable color ids this part is known to exist in. */
  colors: number[];
  /** True when `colors` lists every color the part was made in. */
  colorsComplete: boolean;
  /** Rebrickable's count of colors this part was made in. */
  colorCount: number;
  /** Estimated unit price in USD and where it came from. */
  priceUsd: number;
  priceSource: "estimate" | "bricklink-price-guide";
}

export interface ColorDef {
  /** Rebrickable color id (ImagiDraft uses these everywhere). */
  id: number;
  name: string;
  rgb: string;
  ldraw: number;
  bricklink: number;
  transparent?: boolean;
}

export interface PartsLibrary {
  id: string;
  version: string;
  attribution: string;
  parts: PartDef[];
  colors: ColorDef[];
  /** Themes for the picker at the start of a session. */
  themes?: Array<{ id: string; label: string; description: string; colors: Array<{ id: number; name: string; rgb: string }> }>;
}
