/**
 * Walls: straight walls and rectangular rooms with interlocking corners and
 * running-bond seams, plus openings (windows, doors, gaps, arches) cut into
 * them afterwards.
 */
import { PARTS, getPart, resolveColor } from "@imagidraft/parts";
import type { Model } from "../model.ts";
import { emptyResult, lineParts, packLine, placeAll, refill, type MacroResult, type WallStyle } from "../pack.ts";
import type { Facing, Rotation } from "../types.ts";
import { FACING_TO_ROT } from "../types.ts";
import { rotatedSize } from "../geometry.ts";

export type OpeningKind = "window" | "tall-window" | "wide-window" | "door" | "gap" | "arch";

export interface Opening {
  kind: OpeningKind;
  /** Studs from the wall's start (its lowest x or z). */
  at: number;
  /** Bricks (courses) above the wall base where the opening starts. Default: windows 1, others 0. */
  sill?: number;
  /** For gap: width in studs. For arch: arch part length is used. */
  width?: number;
  /** For gap/arch: height in bricks of the straight part. */
  height?: number;
  /** Arch part id (default 3307, 1x6x2) or frame part override. */
  part?: string;
  /** Color for doors (default "Red") and arches (default: wall color). */
  color?: string;
}

export interface WallSpec {
  from: [number, number];
  to: [number, number];
  y?: number;
  courses: number;
  color: string | number;
  style?: WallStyle;
  facing?: Facing;
  openings?: Opening[];
  group?: string;
}

interface Line {
  axis: "x" | "z";
  fixed: number; // z for an x-wall, x for a z-wall
  start: number;
  end: number; // inclusive
}

function layLine(model: Model, line: Line, y: number, parity: number, color: string | number, style: WallStyle, group: string | undefined, res: MacroResult) {
  const len = line.end - line.start + 1;
  if (len <= 0) return;
  const parts = lineParts(style);
  let pos = line.start;
  for (const L of packLine(len, parity, parts)) {
    const part = parts.get(L)!;
    if (line.axis === "x") placeAll(model, [{ part, x: pos, z: line.fixed, rot: 0, y, color, group }], res);
    else placeAll(model, [{ part, x: line.fixed, z: pos, rot: 90, y, color, group }], res);
    pos += L;
  }
}

export function buildWall(model: Model, spec: WallSpec): MacroResult {
  const res = emptyResult();
  const [x0, z0] = spec.from;
  const [x1, z1] = spec.to;
  if (x0 !== x1 && z0 !== z1) throw new Error("Walls must be straight along x or z (from and to share x or z).");
  const axis: "x" | "z" = z0 === z1 && x0 !== x1 ? "x" : "z";
  const line: Line = axis === "x" ? { axis, fixed: z0, start: Math.min(x0, x1), end: Math.max(x0, x1) } : { axis, fixed: x0, start: Math.min(z0, z1), end: Math.max(z0, z1) };
  const y0 = spec.y ?? 0;
  const style = spec.style ?? "brick";
  const group = spec.group ?? "wall";
  for (let c = 0; c < spec.courses; c++) layLine(model, line, y0 + 3 * c, c, spec.color, style, group, res);
  const facing: Facing = spec.facing ?? (axis === "x" ? "south" : "east");
  for (const o of spec.openings ?? []) cutOpening(model, { line, y0, facing, wallColor: spec.color, group }, o, res);
  return res;
}

export interface RoomSpec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y?: number;
  courses: number;
  color: string | number;
  style?: WallStyle;
  openings?: Partial<Record<Facing, Opening[]>>;
  group?: string;
}

/** Four walls around a rectangle (inclusive corners) with interlocking corners. */
export function buildRoom(model: Model, spec: RoomSpec): MacroResult {
  const res = emptyResult();
  const { x0, z0, x1, z1 } = spec;
  if (x1 - x0 < 2 || z1 - z0 < 2) throw new Error("A room needs at least 3 x 3 studs.");
  const y0 = spec.y ?? 0;
  const style = spec.style ?? "brick";
  const g = spec.group ?? "room";
  for (let c = 0; c < spec.courses; c++) {
    const y = y0 + 3 * c;
    const nsOwnsCorners = c % 2 === 0;
    const xs = nsOwnsCorners ? [x0, x1] : [x0 + 1, x1 - 1];
    const zs = nsOwnsCorners ? [z0 + 1, z1 - 1] : [z0, z1];
    layLine(model, { axis: "x", fixed: z0, start: xs[0], end: xs[1] }, y, c, spec.color, style, `${g}:north`, res);
    layLine(model, { axis: "x", fixed: z1, start: xs[0], end: xs[1] }, y, c + 1, spec.color, style, `${g}:south`, res);
    layLine(model, { axis: "z", fixed: x0, start: zs[0], end: zs[1] }, y, c + 1, spec.color, style, `${g}:west`, res);
    layLine(model, { axis: "z", fixed: x1, start: zs[0], end: zs[1] }, y, c, spec.color, style, `${g}:east`, res);
  }
  const sides: Record<Facing, Line> = {
    north: { axis: "x", fixed: z0, start: x0, end: x1 },
    south: { axis: "x", fixed: z1, start: x0, end: x1 },
    west: { axis: "z", fixed: x0, start: z0, end: z1 },
    east: { axis: "z", fixed: x1, start: z0, end: z1 },
  };
  for (const [side, list] of Object.entries(spec.openings ?? {}) as Array<[Facing, Opening[]]>) {
    for (const o of list ?? []) cutOpening(model, { line: sides[side], y0, facing: side, wallColor: spec.color, group: `${g}:${side}` }, o, res);
  }
  return res;
}

// ---------------------------------------------------------------- openings

interface WallCtx {
  line: Line;
  y0: number;
  facing: Facing;
  wallColor: string | number;
  group: string;
}

const FRAME_FOR: Record<string, string> = { window: "60592", "tall-window": "60593", "wide-window": "60594", door: "60596" };
const REMOVABLE = new Set(["brick", "special", "plate", "panel", "tile"]);

export function insertFor(frameId: string): string | undefined {
  const slot = getPart(frameId).slot;
  return slot ? PARTS.find((p) => p.insert === slot)?.id : undefined;
}

/** World box (min corner + size) of a run along the wall line. */
function lineBox(ctx: WallCtx, along: number, len: number, y: number, h: number): { min: [number, number, number]; max: [number, number, number] } {
  const a = ctx.line.start + along;
  return ctx.line.axis === "x"
    ? { min: [a, y, ctx.line.fixed], max: [a + len, y + h, ctx.line.fixed + 1] }
    : { min: [ctx.line.fixed, y, a], max: [ctx.line.fixed + 1, y + h, a + len] };
}

/** Remove removable parts in a box and return the cells they occupied outside it. */
function clearBox(model: Model, box: { min: [number, number, number]; max: [number, number, number] }, res: MacroResult): { leftovers: Array<[number, number, number]>; blocked: string[] } {
  const hits = model.inBox(box.min, box.max);
  const blocked = hits.filter((u) => !REMOVABLE.has(model.def(u).category));
  if (blocked.length) return { leftovers: [], blocked };
  const leftovers: Array<[number, number, number]> = [];
  for (const u of hits) {
    const p = model.placements.get(u)!;
    const def = model.def(u);
    const s = rotatedSize(def, p.rot);
    model.remove(u);
    res.removed++;
    for (let x = p.x; x < p.x + s.w; x++)
      for (let z = p.z; z < p.z + s.d; z++)
        for (let y = p.y; y < p.y + s.h; y++) {
          const inside = x >= box.min[0] && x < box.max[0] && y >= box.min[1] && y < box.max[1] && z >= box.min[2] && z < box.max[2];
          if (!inside) leftovers.push([x, y, z]);
        }
  }
  return { leftovers, blocked };
}

function cutOpening(model: Model, ctx: WallCtx, o: Opening, res: MacroResult) {
  const rot: Rotation = FACING_TO_ROT[ctx.facing];
  const wallColor = ctx.wallColor;
  const sill = o.sill ?? (o.kind.includes("window") ? 1 : 0);
  const yBase = ctx.y0 + 3 * sill;
  const where = (along: number, y: number): [number, number, number] => {
    const b = lineBox(ctx, along, 1, y, 1);
    return b.min;
  };

  if (o.kind === "gap") {
    const w = o.width ?? 4;
    const h = 3 * (o.height ?? 3);
    const box = lineBox(ctx, o.at, w, yBase, h);
    const { leftovers, blocked } = clearBox(model, box, res);
    if (blocked.length) return res.skipped.push(`gap at ${o.at}: blocked by ${blocked.map((u) => model.describe(u)).join("; ")}`);
    refill(model, leftovers, wallColor, ctx.group, res);
    lintel(model, ctx, o.at, w, yBase + h, wallColor, res);
    res.notes.push(`gap ${w} wide x ${h / 3} bricks at ${o.at} on the ${ctx.facing} wall`);
    return;
  }

  if (o.kind === "arch") {
    const part = o.part ?? "3307";
    const def = getPart(part);
    if (def.category !== "arch") return res.skipped.push(`arch: ${part} is not an arch part`);
    const len = def.size.w;
    const straight = 3 * (o.height ?? 1);
    const yArch = yBase + straight;
    const box = lineBox(ctx, o.at, len, yArch, def.size.h);
    const below = lineBox(ctx, o.at + 1, len - 2, yBase, straight);
    const a = clearBox(model, box, res);
    const b = clearBox(model, below, res);
    if (a.blocked.length || b.blocked.length) return res.skipped.push(`arch at ${o.at}: blocked`);
    const [x, , z] = where(0, 0);
    const pos = ctx.line.axis === "x" ? { x: ctx.line.start + o.at, z } : { x, z: ctx.line.start + o.at };
    placeAll(model, [{ part, ...pos, y: yArch, rot: ctx.line.axis === "x" ? 0 : 90, color: o.color ?? wallColor, group: ctx.group }], res);
    refill(model, [...a.leftovers, ...b.leftovers], wallColor, ctx.group, res);
    res.notes.push(`arch ${part} at ${o.at} on the ${ctx.facing} wall, opening ${len - 2} wide`);
    return;
  }

  const frame = o.part ?? FRAME_FOR[o.kind];
  const fdef = getPart(frame);
  const fs = { w: fdef.size.w, h: fdef.size.h };
  const box = lineBox(ctx, o.at, fs.w, yBase, fs.h);
  const { leftovers, blocked } = clearBox(model, box, res);
  if (blocked.length) return res.skipped.push(`${o.kind} at ${o.at}: blocked by ${blocked.map((u) => model.describe(u)).join("; ")}`);
  const pos = { x: box.min[0], z: box.min[2] };
  // A frame along z uses rot 90/270; along x rot 0/180.
  const frot: Rotation = ctx.line.axis === "x" ? (rot === 0 || rot === 180 ? rot : 0) : rot === 90 || rot === 270 ? rot : 270;
  placeAll(model, [{ part: frame, ...pos, y: yBase, rot: frot, color: o.kind === "door" ? wallColor : "White", group: ctx.group }], res);
  const ins = insertFor(frame);
  if (ins) {
    const insColor = getPart(ins).category === "glass" ? "Trans-Clear" : resolveColor(o.color ?? "Red").name;
    placeAll(model, [{ part: ins, ...pos, y: yBase, rot: frot, color: insColor, group: ctx.group }], res);
  }
  refill(model, leftovers, wallColor, ctx.group, res);
  res.notes.push(`${o.kind} ${frame}${ins ? `+${ins}` : ""} at ${o.at} on the ${ctx.facing} wall, y ${yBase}..${yBase + fs.h}`);
}

/** Put one long brick across the top of a gap so the wall above is carried. */
function lintel(model: Model, ctx: WallCtx, at: number, w: number, y: number, color: string | number, res: MacroResult) {
  const parts = lineParts("brick");
  const need = w + 2;
  const L = [...parts.keys()].sort((a, b) => a - b).find((n) => n >= need);
  const box = lineBox(ctx, at - 1, need, y, 3);
  const above = model.inBox(box.min, box.max);
  if (!above.length) return; // nothing above the gap
  if (!L) return res.notes.push(`gap at ${at}: wider than the longest brick; add a plate lintel by hand`);
  const span = lineBox(ctx, at - 1, L, y, 3);
  const { leftovers, blocked } = clearBox(model, span, res);
  if (blocked.length) return res.notes.push(`gap at ${at}: could not place a lintel`);
  const [x, , z] = span.min;
  placeAll(model, [{ part: parts.get(L)!, x, z, y, rot: ctx.line.axis === "x" ? 0 : 90, color, group: ctx.group }], res);
  refill(model, leftovers, color, ctx.group, res);
}

export interface OpeningAtSpec extends Omit<Opening, "at" | "sill"> {
  /** Min corner of the opening in the wall. */
  x: number;
  y: number;
  z: number;
  /** Direction the wall runs. */
  axis: "x" | "z";
  /** Side the window/door faces (outside). */
  facing?: Facing;
  /** Color for refilled bricks; default: color of the bricks it replaces. */
  wallColor?: string | number;
  group?: string;
}

/** Cut a window, door, gap or arch into an existing wall at an exact position. */
export function addOpeningAt(model: Model, s: OpeningAtSpec): MacroResult {
  const res = emptyResult();
  const line: Line = s.axis === "x" ? { axis: "x", fixed: s.z, start: s.x, end: s.x + 16 } : { axis: "z", fixed: s.x, start: s.z, end: s.z + 16 };
  let wallColor = s.wallColor;
  if (wallColor === undefined) {
    const probe = s.axis === "x" ? model.inBox([s.x, s.y, s.z], [s.x + 4, s.y + 9, s.z + 1]) : model.inBox([s.x, s.y, s.z], [s.x + 1, s.y + 9, s.z + 4]);
    const hit = probe.map((u) => model.placements.get(u)!).find((p) => REMOVABLE.has(getPart(p.part).category));
    wallColor = hit?.color ?? "Light Bluish Gray";
  }
  const facing: Facing = s.facing ?? (s.axis === "x" ? "south" : "east");
  cutOpening(model, { line, y0: s.y, facing, wallColor, group: s.group ?? "opening" }, { ...s, at: 0, sill: 0 }, res);
  return res;
}
