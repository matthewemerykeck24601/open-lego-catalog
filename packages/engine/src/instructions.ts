/**
 * Build-order generator: every new part must attach to something already
 * built (or the base). Parts are taken bottom-up; within a layer, groups
 * (walls, roof) stay together; glass and doors go right after their frame.
 * Steps hold a handful of parts and carry a suggested camera angle.
 */
import { getPart } from "@imagidraft/parts";
import { buildGraph } from "./checks.ts";
import type { Model } from "./model.ts";
import type { Placement } from "./types.ts";

export interface Camera {
  /** Degrees around +y; 0 looks at the model's front (from +z), 90 from +x. */
  azimuth: number;
  /** Degrees above the horizon. */
  elevation: number;
}

export interface BuildStep {
  n: number;
  parts: string[];
  /** Layer (y) the step mostly works on. */
  y: number;
  camera: Camera;
  label?: string;
}

export interface Instructions {
  steps: BuildStep[];
  /** Parts that could not be ordered because they attach to nothing. */
  unplaced: string[];
}

export function generateInstructions(model: Model, opts: { maxPerStep?: number } = {}): Instructions {
  const maxPer = opts.maxPerStep ?? 8;
  const g = buildGraph(model);
  const parts = model.list();
  const bounds = model.bounds();
  const cx = bounds ? (bounds.min[0] + bounds.max[0]) / 2 : 0;
  const cz = bounds ? (bounds.min[2] + bounds.max[2]) / 2 : 0;

  const built = new Set<string>();
  const order: Placement[] = [];
  // Baseplates first: they are "step 0".
  for (const p of parts) if (getPart(p.part).category === "baseplate") built.add(p.uid);

  const pending = parts.filter((p) => !built.has(p.uid));
  const key = (p: Placement) => [p.y, p.group ?? "", p.z, p.x] as const;
  pending.sort((a, b) => {
    const ka = key(a),
      kb = key(b);
    return ka[0] - kb[0] || ka[1].localeCompare(kb[1]) || ka[2] - kb[2] || ka[3] - kb[3];
  });

  const attachable = (p: Placement) => {
    if (g.roots.has(p.uid)) return true;
    for (const o of g.adj.get(p.uid)?.keys() ?? []) if (built.has(o)) return true;
    return false;
  };

  let progress = true;
  const left = [...pending];
  while (left.length && progress) {
    progress = false;
    for (let i = 0; i < left.length; i++) {
      const p = left[i];
      if (!attachable(p)) continue;
      built.add(p.uid);
      order.push(p);
      left.splice(i, 1);
      progress = true;
      // inserts right after their frame
      const def = getPart(p.part);
      if (def.slot) {
        for (let j = 0; j < left.length; j++) {
          const q = left[j];
          if (getPart(q.part).insert === def.slot && g.adj.get(q.uid)?.has(p.uid)) {
            built.add(q.uid);
            order.push(q);
            left.splice(j, 1);
            j--;
          }
        }
      }
      i = -1; // restart from the lowest remaining part
    }
  }

  const steps: BuildStep[] = [];
  let cur: Placement[] = [];
  const flush = () => {
    if (!cur.length) return;
    const ys = cur.map((p) => p.y);
    const mx = cur.reduce((s, p) => s + p.x, 0) / cur.length;
    const mz = cur.reduce((s, p) => s + p.z, 0) / cur.length;
    // Look from the side the new parts are on; default front-right.
    let az = 35;
    if (mz < cz - 1) az = mx < cx ? 215 : 145;
    else if (mx < cx - 1) az = -35;
    steps.push({ n: steps.length + 1, parts: cur.map((p) => p.uid), y: Math.min(...ys), camera: { azimuth: az, elevation: 30 }, label: cur[0].group });
    cur = [];
  };
  for (const p of order) {
    const last = cur[cur.length - 1];
    const newLayer = last && (p.y !== last.y || (p.group ?? "") !== (last.group ?? ""));
    if (cur.length >= maxPer || newLayer) flush();
    cur.push(p);
  }
  flush();
  return { steps, unplaced: left.map((p) => p.uid) };
}
