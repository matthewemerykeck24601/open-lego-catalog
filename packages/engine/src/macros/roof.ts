/**
 * Roofs from real slope parts: stepped 45° gable and hip roofs, and flat
 * roofs from plates (optionally tiled).
 */
import type { Model } from "../model.ts";
import { emptyResult, packArea, packLine, placeAll, type MacroResult } from "../pack.ts";
import type { Rotation } from "../types.ts";
import { getPart, resolveColor } from "@imagidraft/parts";

/** True unless set inventories show the part was never made in this color. */
export function madeIn(part: string, color: string | number): boolean {
  const def = getPart(part);
  const id = resolveColor(color).id;
  return !def.colorsComplete || def.colors.includes(id);
}

/** Keep the pieces that exist in the color; always keep a 1-wide piece so a row can be finished. */
function tableFor(table: Map<number, string>, color: string | number, res: MacroResult): Map<number, string> | null {
  const out = new Map([...table].filter(([, id]) => madeIn(id, color)));
  const dropped = [...table.values()].filter((id) => !madeIn(id, color));
  if (dropped.length) res.notes.push(`not made in ${resolveColor(color).name}: ${dropped.join(", ")}${out.size ? "; used the other sizes" : ""}`);
  if (!out.has(1)) return out.size ? new Map([...out, [1, table.get(1)!]]) : null;
  return out;
}

export interface RoofSpec {
  type: "gable" | "hip" | "flat";
  /** Inclusive footprint the roof covers at its base. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Bottom of the roof (usually the top of the walls). */
  y: number;
  color: string | number;
  /** Ridge direction for gable roofs; default along the longer side. */
  ridge?: "x" | "z";
  /** Fill the triangular gable ends with bricks of this color. */
  gableColor?: string | number;
  /** Flat roofs: cover with tiles instead of leaving studs. */
  tiled?: boolean;
  group?: string;
}

const SLOPE_BY_WIDTH = new Map<number, string>([[4, "3037"], [3, "3038"], [2, "3039"], [1, "3040b"]]);
const RIDGE_BY_WIDTH = new Map<number, string>([[2, "3043"], [1, "3044c"]]);

/** Place a row of 2-deep pieces along an axis. `facing` is the rotation. */
function row(
  model: Model,
  axis: "x" | "z",
  from: number,
  to: number,
  across: number,
  y: number,
  rot: Rotation,
  parity: number,
  table: Map<number, string>,
  color: string | number,
  group: string,
  res: MacroResult,
) {
  let pos = from;
  for (const L of packLine(to - from + 1, parity, table)) {
    const part = table.get(L)!;
    if (axis === "x") placeAll(model, [{ part, x: pos, z: across, y, rot, color, group }], res);
    else placeAll(model, [{ part, x: across, z: pos, y, rot, color, group }], res);
    pos += L;
  }
}

export function buildRoof(model: Model, spec: RoofSpec): MacroResult {
  const res = emptyResult();
  const group = spec.group ?? `roof:${spec.type}`;
  let { x0, z0, x1, z1 } = spec;
  if (x1 < x0 || z1 < z0) throw new Error("Roof footprint is empty.");
  const SLOPES = tableFor(SLOPE_BY_WIDTH, spec.color, res) ?? SLOPE_BY_WIDTH;
  const RIDGES = tableFor(RIDGE_BY_WIDTH, spec.color, res);
  if (!RIDGES) res.notes.push("no ridge piece in this color: capped the ridge with plates and tiles");
  const ridgeRow = (axis: "x" | "z", from: number, to: number, across: number, y: number, rot: Rotation, parity: number) => {
    if (RIDGES) return row(model, axis, from, to, across, y, rot, parity, RIDGES, spec.color, group, res);
    const cells: Array<[number, number]> = [];
    for (let a = from; a <= to; a++) for (const b of [across, across + 1]) cells.push(axis === "x" ? [a, b] : [b, a]);
    placeAll(model, packArea(cells, "plate", 0).map((p) => ({ ...p, y, color: spec.color, group })), res);
    placeAll(model, packArea(cells, "tile", 1).map((p) => ({ ...p, y: y + 1, color: spec.color, group })), res);
  };

  if (spec.type === "flat") {
    const cells: Array<[number, number]> = [];
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) cells.push([x, z]);
    placeAll(model, packArea(cells, "plate", 0).map((p) => ({ ...p, y: spec.y, color: spec.color, group })), res);
    if (spec.tiled) placeAll(model, packArea(cells, "tile", 1).map((p) => ({ ...p, y: spec.y + 1, color: spec.color, group })), res);
    return res;
  }

  if (spec.type === "gable") {
    const ridge = spec.ridge ?? (x1 - x0 >= z1 - z0 ? "x" : "z");
    // Across-ridge width must be even for a symmetric stepped roof.
    if (ridge === "x" && (z1 - z0 + 1) % 2) {
      z1 += 1;
      res.notes.push("odd roof width: extended 1 stud south so both sides match");
    }
    if (ridge === "z" && (x1 - x0 + 1) % 2) {
      x1 += 1;
      res.notes.push("odd roof width: extended 1 stud east so both sides match");
    }
    const [a0, a1] = ridge === "x" ? [x0, x1] : [z0, z1];
    const [b0, b1] = ridge === "x" ? [z0, z1] : [x0, x1];
    // Rotations: low side facing away from the ridge.
    const rotLow: Rotation = ridge === "x" ? 180 : 90; // north / west side
    const rotHigh: Rotation = ridge === "x" ? 0 : 270; // south / east side
    for (let k = 0; ; k++) {
      const lo = b0 + k;
      const hi = b1 - k;
      const rem = hi - lo + 1;
      const y = spec.y + 3 * k;
      if (rem >= 4) {
        // A 2-deep slope's footprint starts at its min corner across the ridge.
        row(model, ridge, a0, a1, lo, y, rotLow, k, SLOPES, spec.color, group, res);
        row(model, ridge, a0, a1, hi - 1, y, rotHigh, k + 1, SLOPES, spec.color, group, res);
        if (spec.gableColor !== undefined && rem > 4) {
          for (const end of [a0, a1]) {
            const cells: Array<[number, number]> = [];
            for (let b = lo + 2; b <= hi - 2; b++) cells.push(ridge === "x" ? [end, b] : [b, end]);
            placeAll(model, packArea(cells, "brick", k).map((p) => ({ ...p, y, color: spec.gableColor!, group: `${group}:gable` })), res);
          }
        }
      } else if (rem >= 2) {
        ridgeRow(ridge, a0, a1, lo, y, ridge === "x" ? 0 : 90, k);
        break;
      } else break;
    }
    return res;
  }

  // hip roof
  if (!madeIn("3045", spec.color)) res.notes.push(`hip corner 3045 was not made in ${resolveColor(spec.color).name}; pick another roof color or a gable roof`);
  if ((x1 - x0 + 1) % 2) {
    x1 += 1;
    res.notes.push("odd roof width: extended 1 stud east");
  }
  if ((z1 - z0 + 1) % 2) {
    z1 += 1;
    res.notes.push("odd roof depth: extended 1 stud south");
  }
  for (let k = 0; ; k++) {
    const ax0 = x0 + k,
      ax1 = x1 - k,
      az0 = z0 + k,
      az1 = z1 - k;
    const w = ax1 - ax0 + 1;
    const d = az1 - az0 + 1;
    const y = spec.y + 3 * k;
    if (w >= 4 && d >= 4) {
      // corners: convex corner 3045; rot 0 = SE, 90 = SW, 180 = NW, 270 = NE
      placeAll(
        model,
        [
          { part: "3045", x: ax1 - 1, z: az1 - 1, rot: 0 as Rotation, y, color: spec.color, group },
          { part: "3045", x: ax0, z: az1 - 1, rot: 90 as Rotation, y, color: spec.color, group },
          { part: "3045", x: ax0, z: az0, rot: 180 as Rotation, y, color: spec.color, group },
          { part: "3045", x: ax1 - 1, z: az0, rot: 270 as Rotation, y, color: spec.color, group },
        ],
        res,
      );
      if (w > 4) {
        row(model, "x", ax0 + 2, ax1 - 2, az0, y, 180, k, SLOPES, spec.color, group, res);
        row(model, "x", ax0 + 2, ax1 - 2, az1 - 1, y, 0, k + 1, SLOPES, spec.color, group, res);
      }
      if (d > 4) {
        row(model, "z", az0 + 2, az1 - 2, ax0, y, 90, k + 1, SLOPES, spec.color, group, res);
        row(model, "z", az0 + 2, az1 - 2, ax1 - 1, y, 270, k, SLOPES, spec.color, group, res);
      }
      continue;
    }
    // finish with a ridge along the longer remaining side
    if (w >= 2 && d >= 2) {
      // Parity 0 keeps 2-long ridge pieces at the ends, so each end also
      // rests on a studded slope next to the stud-less corner piece.
      if (w >= d) ridgeRow("x", ax0, ax1, az0, y, 0, 0);
      else ridgeRow("z", az0, az1, ax0, y, 90, 0);
    }
    break;
  }
  return res;
}
