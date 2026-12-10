/**
 * Packing: turn sets of cells into real rectangular parts.
 */
import { PARTS, type PartDef } from "@imagidraft/parts";
import type { Model } from "./model.ts";
import type { Rotation } from "./types.ts";

export type FillKind = "brick" | "plate" | "tile";
export type WallStyle = "brick" | "masonry" | "log";

export interface RectSize {
  part: string;
  w: number; // along x at rot 0
  d: number; // along z at rot 0
}

function fullRect(p: PartDef) {
  return p.cells.length === p.size.w * p.size.d * p.size.h;
}

const cache = new Map<string, RectSize[]>();

/** Rectangular parts of a kind, largest first. */
export function rectSizes(kind: FillKind): RectSize[] {
  const hit = cache.get(kind);
  if (hit) return hit;
  const list = PARTS.filter((p) => {
    if (!fullRect(p) || p.render.kind !== "cells") return false;
    if (kind === "brick") return p.category === "brick" && p.size.h === 3;
    if (kind === "plate") return p.category === "plate" && p.size.h === 1;
    return p.category === "tile" && p.size.h === 1 && p.tags.includes("finish");
  })
    .map((p) => ({ part: p.id, w: p.size.w, d: p.size.d }))
    .sort((a, b) => b.w * b.d - a.w * a.d || b.w - a.w);
  cache.set(kind, list);
  return list;
}

/** 1-wide pieces for straight walls by style: length -> part id. */
export function lineParts(style: WallStyle): Map<number, string> {
  if (style === "masonry") return new Map([[1, "3005"], [2, "98283"], [3, "3622"], [4, "15533"]]);
  if (style === "log") return new Map([[1, "3005"], [2, "30136"]]);
  const m = new Map<number, string>();
  for (const s of rectSizes("brick")) if (s.d === 1) m.set(s.w, s.part);
  return m;
}

export function plateLineParts(): Map<number, string> {
  const m = new Map<number, string>();
  for (const s of rectSizes("plate")) if (s.d === 1) m.set(s.w, s.part);
  return m;
}

/**
 * Split a line of `len` studs into piece lengths with running-bond seams:
 * even courses start with a full piece, odd courses with a half piece.
 */
export function packLine(len: number, parity: number, lengths: Map<number, string>): number[] {
  const avail = [...lengths.keys()].sort((a, b) => b - a);
  const main = avail.includes(4) ? 4 : avail[0] >= 2 ? Math.min(2, avail[0]) : 1;
  const half = Math.max(1, Math.floor(main / 2));
  const out: number[] = [];
  let pos = 0;
  let first = true;
  while (pos < len) {
    const want = first && parity % 2 === 1 ? half : main;
    first = false;
    let L = Math.min(want, len - pos);
    while (L > 1 && !lengths.has(L)) L--;
    out.push(L);
    pos += L;
  }
  return out;
}

export interface Piece {
  part: string;
  x: number;
  z: number;
  rot: Rotation;
}

/**
 * Greedy rectangle packing of a set of (x, z) cells. `course` alternates the
 * scan direction and preferred orientation so stacked layers overlap seams.
 */
export function packArea(cells: Array<[number, number]>, kind: FillKind, course = 0, sizes = rectSizes(kind)): Piece[] {
  const left = new Set(cells.map(([x, z]) => `${x},${z}`));
  const order = [...cells].sort((a, b) => (course % 2 ? a[0] - b[0] || a[1] - b[1] : a[1] - b[1] || a[0] - b[0]));
  const fits = (x: number, z: number, w: number, d: number) => {
    for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) if (!left.has(`${x + i},${z + j}`)) return false;
    return true;
  };
  const out: Piece[] = [];
  for (const [x, z] of order) {
    if (!left.has(`${x},${z}`)) continue;
    let placed = false;
    for (const s of sizes) {
      const opts: Array<{ w: number; d: number; rot: Rotation }> =
        s.w === s.d
          ? [{ w: s.w, d: s.d, rot: 0 }]
          : course % 2
            ? [{ w: s.d, d: s.w, rot: 90 }, { w: s.w, d: s.d, rot: 0 }]
            : [{ w: s.w, d: s.d, rot: 0 }, { w: s.d, d: s.w, rot: 90 }];
      for (const o of opts) {
        if (fits(x, z, o.w, o.d)) {
          for (let i = 0; i < o.w; i++) for (let j = 0; j < o.d; j++) left.delete(`${x + i},${z + j}`);
          out.push({ part: s.part, x, z, rot: o.rot });
          placed = true;
          break;
        }
      }
      if (placed) break;
    }
    if (!placed) throw new Error(`packArea: no ${kind} fits cell ${x},${z}`);
  }
  return out;
}

export interface MacroResult {
  placed: string[];
  removed: number;
  skipped: string[];
  notes: string[];
}

export function emptyResult(): MacroResult {
  return { placed: [], removed: 0, skipped: [], notes: [] };
}

/** Place pieces, collecting failures instead of throwing. */
export function placeAll(model: Model, pieces: Array<Piece & { y: number; color: number | string; group?: string }>, res: MacroResult) {
  for (const pc of pieces) {
    const r = model.add({ part: pc.part, color: pc.color, x: pc.x, y: pc.y, z: pc.z, rot: pc.rot, group: pc.group });
    if (r.ok) res.placed.push(r.uid);
    else res.skipped.push(`${pc.part} at (${pc.x},${pc.y},${pc.z}): ${r.reason}`);
  }
}

/**
 * Fill arbitrary unit cells (x, y, z) with bricks where a column is free for
 * 3 plates, otherwise plates. Used to patch walls after cutting openings.
 */
export function refill(model: Model, cells: Array<[number, number, number]>, color: number | string, group: string | undefined, res: MacroResult) {
  const cols = new Map<string, Set<number>>();
  for (const [x, y, z] of cells) {
    if (!model.isFree(x, y, z)) continue;
    const k = `${x},${z}`;
    if (!cols.has(k)) cols.set(k, new Set());
    cols.get(k)!.add(y);
  }
  const ys = [...new Set(cells.map((c) => c[1]))].sort((a, b) => a - b);
  for (const y of ys) {
    const brickCols: Array<[number, number]> = [];
    const plateCols: Array<[number, number]> = [];
    for (const [k, set] of cols) {
      if (!set.has(y)) continue;
      const [x, z] = k.split(",").map(Number);
      if (set.has(y + 1) && set.has(y + 2)) {
        brickCols.push([x, z]);
        set.delete(y);
        set.delete(y + 1);
        set.delete(y + 2);
      } else {
        plateCols.push([x, z]);
        set.delete(y);
      }
    }
    if (brickCols.length) placeAll(model, packArea(brickCols, "brick", y / 3).map((p) => ({ ...p, y, color, group })), res);
    if (plateCols.length) placeAll(model, packArea(plateCols, "plate", y).map((p) => ({ ...p, y, color, group })), res);
  }
}
