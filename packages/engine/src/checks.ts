/**
 * Validation: collisions, connectivity, stability, colors and price.
 * Every check returns plain Issue objects so the same results can go to the
 * designer AI, the eval scorer and client apps.
 */
import { COLOR_BY_ID, getPart } from "@imagidraft/parts";
import { canShare, type Model } from "./model.ts";
import { rotatedSize } from "./geometry.ts";
import type { Issue } from "./types.ts";

// ---------------------------------------------------------------- collisions

export function checkCollisions(model: Model): Issue[] {
  const seen = new Set<string>();
  const issues: Issue[] = [];
  for (const [key, uids] of model.occupancy()) {
    if (uids.size < 2) continue;
    const list = [...uids];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seen.has(pair)) continue;
        seen.add(pair);
        if (canShare(model.def(a), model.def(b))) continue;
        const [hx, y, hz] = key.split(",").map(Number);
        issues.push({
          severity: "error",
          code: "collision",
          message: `${model.describe(a)} overlaps ${model.describe(b)}`,
          parts: [a, b],
          at: [hx / 2, y, hz / 2],
        });
      }
  }
  return issues;
}

// ---------------------------------------------------------------- connection graph

export interface Graph {
  adj: Map<string, Map<string, number>>;
  roots: Set<string>;
}

export function buildGraph(model: Model): Graph {
  const adj = new Map<string, Map<string, number>>();
  for (const uid of model.placements.keys()) adj.set(uid, model.links(uid));
  // Roots: baseplates; with no baseplate, anything standing on the ground.
  const roots = new Set<string>();
  const parts = model.list();
  const hasBase = parts.some((p) => getPart(p.part).category === "baseplate");
  for (const p of parts) {
    const def = getPart(p.part);
    if (def.category === "baseplate") roots.add(p.uid);
    else if (!hasBase && p.y === 0 && def.sockets.length > 0) roots.add(p.uid);
  }
  return { adj, roots };
}

function reach(g: Graph, from: Iterable<string>, skipEdge?: [string, string]): Set<string> {
  const seen = new Set<string>(from);
  const stack = [...seen];
  while (stack.length) {
    const u = stack.pop()!;
    for (const v of g.adj.get(u)?.keys() ?? []) {
      if (skipEdge && ((u === skipEdge[0] && v === skipEdge[1]) || (u === skipEdge[1] && v === skipEdge[0]))) continue;
      if (!seen.has(v)) {
        seen.add(v);
        stack.push(v);
      }
    }
  }
  return seen;
}

/** Connected groups of parts (ignoring ground). */
export function components(g: Graph): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const u of g.adj.keys()) {
    if (seen.has(u)) continue;
    const comp = [...reach(g, [u])];
    comp.forEach((c) => seen.add(c));
    out.push(comp);
  }
  return out;
}

export function checkConnections(model: Model, g = buildGraph(model)): Issue[] {
  const issues: Issue[] = [];
  if (!model.size) return issues;
  const grounded = reach(g, g.roots);
  for (const [uid, links] of g.adj) {
    const def = model.def(uid);
    if (def.category === "baseplate") continue;
    if (def.insert && links.size === 0) {
      issues.push({ severity: "error", code: "insert-without-frame", message: `${model.describe(uid)} is not inside a matching frame (${def.insert}).`, parts: [uid] });
    } else if (links.size === 0 && !g.roots.has(uid)) {
      const p = model.placements.get(uid)!;
      issues.push({ severity: "error", code: "loose", message: `${model.describe(uid)} touches no studs: it is not attached to anything.`, parts: [uid], at: [p.x, p.y, p.z] });
    }
  }
  const loose = new Set(issues.map((i) => i.parts![0]));
  for (const comp of components(g)) {
    if (comp.some((u) => grounded.has(u))) continue;
    if (comp.length === 1 && loose.has(comp[0])) continue;
    const ys = comp.map((u) => model.placements.get(u)!.y);
    const p = model.placements.get(comp[0])!;
    issues.push({
      severity: "error",
      code: "floating",
      message: `${comp.length} part(s) are attached to each other but not to the base (lowest y = ${Math.min(...ys)}), e.g. ${model.describe(comp[0])}.`,
      parts: comp,
      at: [p.x, p.y, p.z],
    });
  }
  return issues;
}

// ---------------------------------------------------------------- stability

/**
 * Structural warnings:
 *  - weak joint: a part held by a single stud (excluding 1x1 parts and details)
 *  - single-stud hinge: a bridge edge of weight 1 that carries 3+ parts
 *  - tipping: with no baseplate, centre of mass outside the ground footprint
 */
export function checkStability(model: Model, g = buildGraph(model)): Issue[] {
  const issues: Issue[] = [];
  if (!model.size) return issues;
  const grounded = reach(g, g.roots);

  for (const [uid, links] of g.adj) {
    const def = model.def(uid);
    if (def.category === "baseplate" || def.insert || g.roots.has(uid)) continue;
    let total = 0;
    for (const n of links.values()) total += n;
    if (total === 1 && def.sockets.length >= 2 && grounded.has(uid)) {
      const p = model.placements.get(uid)!;
      issues.push({ severity: "warning", code: "weak-joint", message: `${model.describe(uid)} is held by a single stud.`, parts: [uid], at: [p.x, p.y, p.z] });
    }
  }

  // Bridges of weight 1 whose far side carries several parts.
  for (const [u, links] of g.adj) {
    for (const [v, w] of links) {
      if (w !== 1 || u > v) continue;
      if (!grounded.has(u) || !grounded.has(v)) continue;
      const side = reach(g, g.roots, [u, v]);
      if (side.has(u) && side.has(v)) continue; // not a bridge
      const hanging = [...grounded].filter((x) => !side.has(x));
      if (hanging.length >= 3) {
        const pv = model.placements.get(v)!;
        issues.push({
          severity: "warning",
          code: "single-stud-hinge",
          message: `${hanging.length} parts hang off one stud between ${u} and ${v}. Add more overlap there.`,
          parts: hanging.slice(0, 20),
          at: [pv.x, pv.y, pv.z],
        });
      }
    }
  }

  // Tipping check for free-standing models.
  if (![...model.placements.values()].some((p) => getPart(p.part).category === "baseplate")) {
    let mx = 0,
      mz = 0,
      m = 0;
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const p of model.placements.values()) {
      const def = getPart(p.part);
      const n = def.cells.length;
      const b = { x: p.x, z: p.z };
      const w = p.rot % 180 ? def.size.d : def.size.w;
      const d = p.rot % 180 ? def.size.w : def.size.d;
      mx += (b.x + w / 2) * n;
      mz += (b.z + d / 2) * n;
      m += n;
      if (p.y === 0) {
        minX = Math.min(minX, b.x);
        maxX = Math.max(maxX, b.x + w);
        minZ = Math.min(minZ, b.z);
        maxZ = Math.max(maxZ, b.z + d);
      }
    }
    if (m > 0 && Number.isFinite(minX)) {
      const cx = mx / m;
      const cz = mz / m;
      if (cx < minX || cx > maxX || cz < minZ || cz > maxZ) {
        issues.push({
          severity: "warning",
          code: "tipping",
          message: `Centre of mass (${cx.toFixed(1)}, ${cz.toFixed(1)}) is outside the ground footprint x ${minX}..${maxX}, z ${minZ}..${maxZ}: the model may tip over.`,
        });
      }
    }
  }
  return issues;
}

// ---------------------------------------------------------------- seams (wall quality)

/**
 * Vertical seams that line up for 3+ courses in a 1-wide wall make the wall
 * weak. Looks at 1-stud-deep bricks only.
 */
export function checkSeams(model: Model): Issue[] {
  const edges = new Map<string, number[]>(); // "axis,line,pos" -> course y list
  const ends = new Map<string, number[]>(); // "axis,line,pos,y" -> bricks ending/starting there
  for (const p of model.placements.values()) {
    const def = getPart(p.part);
    if (def.category !== "brick" || def.size.h !== 3 || Math.min(def.size.w, def.size.d) !== 1) continue;
    const { w, d } = rotatedSize(def, p.rot);
    if (d === 1) for (const e of [p.x, p.x + w]) push(ends, `x,${p.z},${e},${p.y}`, 1);
    if (w === 1) for (const e of [p.z, p.z + d]) push(ends, `z,${p.x},${e},${p.y}`, 1);
  }
  // A seam is where one brick ends and the next begins in the same course.
  for (const [k, n] of ends) {
    if (n.length < 2) continue;
    const [axis, line, pos, y] = k.split(",");
    push(edges, `${axis},${line},${pos}`, Number(y));
  }
  const issues: Issue[] = [];
  for (const [k, ys] of edges) {
    const set = new Set(ys);
    const sorted = [...set].sort((a, b) => a - b);
    let run = 1;
    for (let i = 1; i < sorted.length; i++) {
      run = sorted[i] - sorted[i - 1] === 3 ? run + 1 : 1;
      if (run === 3) {
        const [axis, line, pos] = k.split(",");
        issues.push({
          severity: "warning",
          code: "aligned-seams",
          message: `Seams line up for 3+ courses at ${axis === "x" ? `x=${pos}, z=${line}` : `x=${line}, z=${pos}`} up to y=${sorted[i]}. Stagger the bricks.`,
          at: axis === "x" ? [Number(pos), sorted[i], Number(line)] : [Number(line), sorted[i], Number(pos)],
        });
        break;
      }
    }
  }
  return issues;
}

function push(m: Map<string, number[]>, k: string, v: number) {
  const a = m.get(k);
  if (a) a.push(v);
  else m.set(k, [v]);
}

// ---------------------------------------------------------------- colors

export function checkColors(model: Model): Issue[] {
  const issues: Issue[] = [];
  const reported = new Set<string>();
  for (const p of model.placements.values()) {
    const def = getPart(p.part);
    const col = COLOR_BY_ID.get(p.color);
    if (!col) {
      issues.push({ severity: "error", code: "unknown-color", message: `${p.uid}: color id ${p.color} is not in the palette.`, parts: [p.uid] });
      continue;
    }
    const key = `${def.id}|${p.color}`;
    if (reported.has(key)) continue;
    if (def.colorsComplete && def.colors.length && !def.colors.includes(p.color)) {
      reported.add(key);
      issues.push({
        severity: "warning",
        code: "color-not-made",
        message: `${def.id} "${def.name}" has not appeared in ${col.name} in any official set (Rebrickable inventories). Colors it was made in: ${def.colors.map((c) => COLOR_BY_ID.get(c)?.name ?? c).join(", ")}.`,
        parts: [p.uid],
      });
    }
    if ((def.category === "glass") !== !!col.transparent && def.category === "glass") {
      reported.add(key);
      issues.push({ severity: "warning", code: "opaque-glass", message: `${p.uid}: glass ${def.id} in opaque ${col.name}.`, parts: [p.uid] });
    }
  }
  return issues;
}

// ---------------------------------------------------------------- run everything

export interface CheckReport {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
  stats: { parts: number; grounded: number; groups: number };
}

export function runChecks(model: Model): CheckReport {
  const g = buildGraph(model);
  const all = [...checkCollisions(model), ...checkConnections(model, g), ...checkStability(model, g), ...checkSeams(model), ...checkColors(model)];
  const grounded = reach(g, g.roots);
  return {
    ok: !all.some((i) => i.severity === "error"),
    errors: all.filter((i) => i.severity === "error"),
    warnings: all.filter((i) => i.severity === "warning"),
    stats: { parts: model.size, grounded: grounded.size, groups: components(g).length },
  };
}

export { reach };
