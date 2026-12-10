/**
 * The model: placed parts plus spatial indexes for collisions and
 * stud/socket connections. All mutation goes through add()/remove() so the
 * indexes stay consistent.
 */
import { getPart, resolveColor, type PartDef, type Vec3 } from "@imagidraft/parts";
import { halfCellKeys, normRot, placementBox, pointKey, unionBox, worldSockets, worldStuds, type Box } from "./geometry.ts";
import type { Placement, Rotation } from "./types.ts";

export interface ModelMeta {
  title: string;
  description: string;
  brief?: string;
  budgetUsd?: number;
  /** Design theme id (city, knights, space...). */
  theme?: string;
}

export type AddResult = { ok: true; uid: string } | { ok: false; reason: string; conflicts: string[] };

export interface NewPlacement {
  part: string;
  color: number | string;
  x: number;
  y: number;
  z: number;
  rot?: number;
  group?: string;
}

function canShare(a: PartDef, b: PartDef): boolean {
  return (!!a.insert && a.insert === b.slot) || (!!b.insert && b.insert === a.slot);
}

export class Model {
  meta: ModelMeta = { title: "Untitled", description: "" };
  readonly placements = new Map<string, Placement>();
  private occ = new Map<string, Set<string>>();
  private studIdx = new Map<string, Set<string>>();
  private socketIdx = new Map<string, Set<string>>();
  private seq = 0;

  get size(): number {
    return this.placements.size;
  }

  def(uid: string): PartDef {
    const p = this.placements.get(uid);
    if (!p) throw new Error(`No part with uid ${uid}`);
    return getPart(p.part);
  }

  /** Parts that would collide with a placement (ignoring glass/door inserts in their frames). */
  conflictsFor(p: Omit<Placement, "uid"> & { uid?: string }, def = getPart(p.part)): string[] {
    const hits = new Set<string>();
    for (const k of halfCellKeys(p as Placement, def)) {
      const s = this.occ.get(k);
      if (!s) continue;
      for (const other of s) {
        if (other === p.uid || hits.has(other)) continue;
        if (canShare(def, this.def(other))) continue;
        hits.add(other);
      }
    }
    return [...hits];
  }

  add(np: NewPlacement, opts: { allowCollision?: boolean; uid?: string } = {}): AddResult {
    let def: PartDef;
    let color: number;
    try {
      def = getPart(np.part);
      color = resolveColor(np.color).id;
    } catch (e) {
      return { ok: false, reason: (e as Error).message, conflicts: [] };
    }
    if (![np.x, np.y, np.z].every(Number.isFinite)) return { ok: false, reason: "Position must be numbers.", conflicts: [] };
    if (Math.round(np.x * 2) !== np.x * 2 || Math.round(np.z * 2) !== np.z * 2 || Math.round(np.y) !== np.y) {
      return { ok: false, reason: "x and z must be whole or half studs; y must be whole plates.", conflicts: [] };
    }
    const p: Placement = {
      uid: opts.uid ?? `p${++this.seq}`,
      part: def.id,
      color,
      x: np.x,
      y: np.y,
      z: np.z,
      rot: normRot(np.rot ?? 0) as Rotation,
      ...(np.group ? { group: np.group } : {}),
    };
    if (def.category !== "baseplate" && p.y < 0) return { ok: false, reason: "Parts cannot go below ground (y < 0).", conflicts: [] };
    if (!opts.allowCollision) {
      const conflicts = this.conflictsFor(p, def);
      if (conflicts.length) {
        const desc = conflicts
          .slice(0, 4)
          .map((u) => this.describe(u))
          .join("; ");
        return { ok: false, reason: `Collides with ${conflicts.length} part(s): ${desc}`, conflicts };
      }
    }
    if (opts.uid) {
      const n = Number(opts.uid.replace(/^p/, ""));
      if (Number.isFinite(n)) this.seq = Math.max(this.seq, n);
    }
    this.placements.set(p.uid, p);
    for (const k of halfCellKeys(p, def)) getSet(this.occ, k).add(p.uid);
    for (const s of worldStuds(p, def)) getSet(this.studIdx, pointKey(s)).add(p.uid);
    for (const s of worldSockets(p, def)) getSet(this.socketIdx, pointKey(s)).add(p.uid);
    return { ok: true, uid: p.uid };
  }

  remove(uid: string): Placement | undefined {
    const p = this.placements.get(uid);
    if (!p) return undefined;
    const def = getPart(p.part);
    for (const k of halfCellKeys(p, def)) delSet(this.occ, k, uid);
    for (const s of worldStuds(p, def)) delSet(this.studIdx, pointKey(s), uid);
    for (const s of worldSockets(p, def)) delSet(this.socketIdx, pointKey(s), uid);
    this.placements.delete(uid);
    return p;
  }

  /** Which parts occupy a given unit cell (min corner x, y, z). */
  at(x: number, y: number, z: number): string[] {
    const s = this.occ.get(`${Math.round(x * 2)},${y},${Math.round(z * 2)}`);
    return s ? [...s] : [];
  }

  isFree(x: number, y: number, z: number): boolean {
    return this.at(x, y, z).length === 0;
  }

  /**
   * Stud-to-socket links of one part: other uid -> number of studs joined.
   * Glass and doors count as joined to their frame.
   */
  links(uid: string): Map<string, number> {
    const p = this.placements.get(uid)!;
    const def = getPart(p.part);
    const out = new Map<string, number>();
    const bump = (o: string, n = 1) => o !== uid && out.set(o, (out.get(o) ?? 0) + n);
    for (const s of worldStuds(p, def)) for (const o of this.socketIdx.get(pointKey(s)) ?? []) bump(o);
    for (const s of worldSockets(p, def)) for (const o of this.studIdx.get(pointKey(s)) ?? []) bump(o);
    if (def.insert || def.slot) {
      for (const k of halfCellKeys(p, def)) {
        for (const o of this.occ.get(k) ?? []) {
          if (o === uid || out.has(o)) continue;
          if (canShare(def, this.def(o))) {
            const q = this.placements.get(o)!;
            if (q.x === p.x && q.y === p.y && q.z === p.z && q.rot === p.rot) bump(o, 2);
          }
        }
      }
    }
    return out;
  }

  /** Parts whose occupied cells overlap the box [min, max). */
  inBox(min: Vec3, max: Vec3): string[] {
    const out: string[] = [];
    const box: Box = { min, max };
    for (const p of this.placements.values()) {
      const b = placementBox(p, getPart(p.part));
      if (b.min[0] < box.max[0] && box.min[0] < b.max[0] && b.min[1] < box.max[1] && box.min[1] < b.max[1] && b.min[2] < box.max[2] && box.min[2] < b.max[2]) {
        // confirm with cells (arches and slopes have holes)
        const def = getPart(p.part);
        const hit = halfCellKeys(p, def).some((k) => {
          const [hx, y, hz] = k.split(",").map(Number);
          return hx / 2 >= min[0] && hx / 2 < max[0] && y >= min[1] && y < max[1] && hz / 2 >= min[2] && hz / 2 < max[2];
        });
        if (hit) out.push(p.uid);
      }
    }
    return out;
  }

  bounds(): Box | null {
    let b: Box | null = null;
    for (const p of this.placements.values()) b = unionBox(b, placementBox(p, getPart(p.part)));
    return b;
  }

  describe(uid: string): string {
    const p = this.placements.get(uid);
    if (!p) return uid;
    const def = getPart(p.part);
    let color = String(p.color);
    try {
      color = resolveColor(p.color).name;
    } catch {
      /* keep id */
    }
    return `${uid} ${def.id} "${def.name}" ${color} at (${p.x},${p.y},${p.z}) rot ${p.rot}`;
  }

  clone(): Model {
    const m = new Model();
    m.meta = { ...this.meta };
    for (const p of this.placements.values()) m.add(p, { allowCollision: true, uid: p.uid });
    m.seq = this.seq;
    return m;
  }

  list(): Placement[] {
    return [...this.placements.values()];
  }

  static fromPlacements(list: Placement[], meta?: Partial<ModelMeta>): Model {
    const m = new Model();
    if (meta) m.meta = { ...m.meta, ...meta };
    for (const p of list) {
      const r = m.add(p, { allowCollision: true, uid: p.uid });
      if (!r.ok) throw new Error(r.reason);
    }
    return m;
  }

  /** Raw half-cell occupancy (for the collision check). */
  occupancy(): Map<string, Set<string>> {
    return this.occ;
  }
}

function getSet<K, V>(m: Map<K, Set<V>>, k: K): Set<V> {
  let s = m.get(k);
  if (!s) m.set(k, (s = new Set()));
  return s;
}

function delSet<K, V>(m: Map<K, Set<V>>, k: K, v: V) {
  const s = m.get(k);
  if (!s) return;
  s.delete(v);
  if (!s.size) m.delete(k);
}

export { canShare };
