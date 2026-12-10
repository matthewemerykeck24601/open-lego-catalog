/**
 * Volume macros: round towers, filled boxes and layer-by-layer painting.
 */
import type { Model } from "../model.ts";
import { emptyResult, packArea, placeAll, type FillKind, type MacroResult } from "../pack.ts";
import type { Rotation } from "../types.ts";

// ---------------------------------------------------------------- round tower

export interface TowerSpec {
  /** Min corner of the tower's square footprint (diameter x diameter). */
  x: number;
  z: number;
  y?: number;
  /** Radius in studs: 1 and 2 use round bricks; 3..8 build a ring of bricks. */
  radius: number;
  /** Height in bricks. */
  courses: number;
  color: string | number;
  cap?: "none" | "cone" | "dome" | "flat" | "battlements";
  capColor?: string | number;
  group?: string;
}

function ring(r: number, inner: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const c = r;
  for (let x = 0; x < 2 * r; x++)
    for (let z = 0; z < 2 * r; z++) {
      const d = Math.hypot(x + 0.5 - c, z + 0.5 - c);
      if (d <= r && d > inner) out.push([x, z]);
    }
  return out;
}

export function buildTower(model: Model, s: TowerSpec): MacroResult {
  const res = emptyResult();
  const y0 = s.y ?? 0;
  const group = s.group ?? "tower";
  const capColor = s.capColor ?? s.color;
  const top = y0 + 3 * s.courses;
  if (s.radius === 1 || s.radius === 2) {
    const part = s.radius === 1 ? "3941" : "87081";
    for (let c = 0; c < s.courses; c++) placeAll(model, [{ part, x: s.x, z: s.z, y: y0 + 3 * c, rot: 0, color: s.color, group }], res);
    const cap = s.cap ?? "cone";
    if (cap === "cone") placeAll(model, [{ part: s.radius === 1 ? "3942c" : "3943b", x: s.x, z: s.z, y: top, rot: 0, color: capColor, group }], res);
    else if (cap === "dome" && s.radius === 1) placeAll(model, [{ part: "30367c", x: s.x, z: s.z, y: top, rot: 0, color: capColor, group }], res);
    else if (cap === "flat") placeAll(model, [{ part: s.radius === 1 ? "4032a" : "3031", x: s.x, z: s.z, y: top, rot: 0, color: capColor, group }], res);
    return res;
  }
  if (s.radius < 1 || s.radius > 8) throw new Error("radius must be 1..8");
  const cells = ring(s.radius, s.radius - 1.5);
  for (let c = 0; c < s.courses; c++) {
    placeAll(model, packArea(cells.map(([x, z]) => [s.x + x, s.z + z]), "brick", c).map((p) => ({ ...p, y: y0 + 3 * c, color: s.color, group })), res);
  }
  const cap = s.cap ?? "battlements";
  if (cap === "battlements") {
    const merlons = cells.filter(([x, z]) => (x + z) % 2 === 0);
    placeAll(model, packArea(merlons.map(([x, z]) => [s.x + x, s.z + z]), "brick", 1, [{ part: "3005", w: 1, d: 1 }]).map((p) => ({ ...p, y: top, color: capColor, group })), res);
  } else if (cap === "flat") {
    const disc = ring(s.radius, -1);
    placeAll(model, packArea(disc.map(([x, z]) => [s.x + x, s.z + z]), "plate", 0).map((p) => ({ ...p, y: top, color: capColor, group })), res);
  } else if (cap === "cone" || cap === "dome") {
    // Stepped cone: shrinking solid discs, finished with a 2x2 cone.
    let y = top;
    for (let r = s.radius; r >= 2; r--) {
      const off = s.radius - r;
      const disc = ring(r, -1).map(([x, z]) => [s.x + off + x, s.z + off + z] as [number, number]);
      const kind: FillKind = r === s.radius ? "plate" : "brick";
      placeAll(model, packArea(disc, kind, r).map((p) => ({ ...p, y, color: capColor, group })), res);
      y += kind === "plate" ? 1 : 3;
    }
    const off = s.radius - 1;
    placeAll(model, [{ part: cap === "dome" ? "30367c" : "3942c", x: s.x + off, z: s.z + off, y, rot: 0, color: capColor, group }], res);
  }
  return res;
}

// ---------------------------------------------------------------- filled box

export interface FillSpec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y: number;
  /** Height in plates. Bricks are used for whole multiples of 3 when kind is brick. */
  height: number;
  color: string | number;
  kind?: FillKind;
  /** Only fill the outline (hollow box, 1 stud thick). */
  hollow?: boolean;
  group?: string;
}

export function fillBox(model: Model, s: FillSpec): MacroResult {
  const res = emptyResult();
  const group = s.group ?? "fill";
  const cells: Array<[number, number]> = [];
  for (let x = s.x0; x <= s.x1; x++)
    for (let z = s.z0; z <= s.z1; z++) {
      if (s.hollow && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) continue;
      cells.push([x, z]);
    }
  const kind = s.kind ?? "brick";
  let y = s.y;
  let left = s.height;
  let course = 0;
  while (left > 0) {
    const layerKind: FillKind = kind === "brick" && left >= 3 ? "brick" : kind === "tile" && left > 1 ? "plate" : kind === "brick" ? "plate" : kind;
    placeAll(model, packArea(cells, layerKind, course).map((p) => ({ ...p, y, color: s.color, group })), res);
    const h = layerKind === "brick" ? 3 : 1;
    y += h;
    left -= h;
    course++;
  }
  return res;
}

// ---------------------------------------------------------------- layer painting

export interface LayerSpec {
  /** Grid origin: row 0, column 0 of every layer maps to (x, z). */
  x: number;
  z: number;
  /** Bottom of the first layer. */
  y: number;
  /** Key: one character -> color name. "." and " " are empty. */
  palette: Record<string, string>;
  layers: Array<{ kind?: FillKind; rows: string[] }>;
  group?: string;
}

/**
 * Sculpt free-form shapes: each layer is a top-down character grid (rows go
 * along +z, columns along +x). Each color region is packed into bricks or
 * plates, alternating orientation per layer so seams overlap.
 */
export function paintLayers(model: Model, s: LayerSpec): MacroResult {
  const res = emptyResult();
  const group = s.group ?? "layers";
  let y = s.y;
  s.layers.forEach((layer, i) => {
    const kind = layer.kind ?? "brick";
    const byColor = new Map<string, Array<[number, number]>>();
    layer.rows.forEach((row, rz) => {
      [...row].forEach((ch, cx) => {
        if (ch === "." || ch === " ") return;
        const color = s.palette[ch];
        if (!color) {
          res.skipped.push(`layer ${i}: no palette entry for "${ch}"`);
          return;
        }
        if (!byColor.has(color)) byColor.set(color, []);
        byColor.get(color)!.push([s.x + cx, s.z + rz]);
      });
    });
    for (const [color, cells] of byColor) {
      placeAll(model, packArea(cells, kind, i).map((p) => ({ ...p, y, color, group })), res);
    }
    y += kind === "brick" ? 3 : 1;
  });
  res.notes.push(`layers cover y ${s.y}..${y}`);
  return res;
}

export type { Rotation };
