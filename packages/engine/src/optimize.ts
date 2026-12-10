/**
 * Optimizer passes. Each pass works on a clone and is only kept when it
 * does not add check errors.
 */
import { getPart } from "@imagidraft/parts";
import { runChecks } from "./checks.ts";
import { Model } from "./model.ts";
import { packArea, type FillKind } from "./pack.ts";
import { rotatedSize } from "./geometry.ts";
import { checkPrice } from "./price.ts";

export interface OptimizeReport {
  before: { pieces: number; totalUsd: number };
  after: { pieces: number; totalUsd: number };
  passes: string[];
}

/**
 * Merge plates and tiles: per layer and color, repack the cells of plain
 * rectangular plates/tiles into the fewest large pieces. Walls (bricks) are
 * left alone because their seams are deliberately staggered.
 */
export function mergeFlatParts(model: Model): Model {
  const m = model.clone();
  const groups = new Map<string, string[]>();
  for (const p of m.list()) {
    const def = getPart(p.part);
    if (!(def.category === "plate" || (def.category === "tile" && def.tags.includes("finish")))) continue;
    if (def.cells.length !== def.size.w * def.size.d) continue; // corners etc.
    const k = `${p.y}|${p.color}|${def.category}|${p.group ?? ""}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(p.uid);
  }
  for (const [k, uids] of groups) {
    if (uids.length < 2) continue;
    const [y, color, cat, group] = k.split("|");
    const cells: Array<[number, number]> = [];
    for (const u of uids) {
      const p = m.placements.get(u)!;
      const s = rotatedSize(getPart(p.part), p.rot);
      for (let x = p.x; x < p.x + s.w; x++) for (let z = p.z; z < p.z + s.d; z++) cells.push([x, z]);
    }
    if (cells.some(([x, z]) => !Number.isInteger(x) || !Number.isInteger(z))) continue;
    const pieces = packArea(cells, cat as FillKind, Number(y));
    if (pieces.length >= uids.length) continue;
    for (const u of uids) m.remove(u);
    for (const pc of pieces) m.add({ part: pc.part, color: Number(color), x: pc.x, y: Number(y), z: pc.z, rot: pc.rot, group: group || undefined });
  }
  return m;
}

export function optimize(model: Model): { model: Model; report: OptimizeReport } {
  const p0 = checkPrice(model);
  const e0 = runChecks(model).errors.length;
  const passes: string[] = [];
  let cur = model;
  const merged = mergeFlatParts(cur);
  if (runChecks(merged).errors.length <= e0 && merged.size < cur.size) {
    passes.push(`merged plates/tiles: ${cur.size - merged.size} fewer pieces`);
    cur = merged;
  }
  const p1 = checkPrice(cur);
  return { model: cur, report: { before: { pieces: p0.pieces, totalUsd: p0.totalUsd }, after: { pieces: p1.pieces, totalUsd: p1.totalUsd }, passes } };
}
