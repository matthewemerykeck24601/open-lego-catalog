/**
 * ImagiDraft design file (format "imagidraft.design", version 1).
 * This is what web and native iOS clients load: they render `parts` with the
 * parts library and step through `steps`. Schema: packages/engine/schema/design-v1.schema.json.
 */
import { COLOR_BY_ID, LIBRARY_ID, LIBRARY_VERSION, getPart } from "@imagidraft/parts";
import { runChecks } from "../checks.ts";
import { generateInstructions } from "../instructions.ts";
import { Model } from "../model.ts";
import { billOfMaterials, checkPrice } from "../price.ts";
import type { Placement } from "../types.ts";

export interface DesignFile {
  format: "imagidraft.design";
  version: 1;
  id: string;
  title: string;
  description: string;
  brief?: string;
  theme?: string;
  createdAt: string;
  units: { stud_mm: 8; plate_mm: 3.2; axes: string };
  partsLibrary: { id: string; version: string };
  colors: Array<{ id: number; name: string; rgb: string; ldraw: number; bricklink: number; transparent?: boolean }>;
  parts: Array<{ uid: string; part: string; color: number; pos: [number, number, number]; rot: number; group?: string }>;
  steps: Array<{ n: number; parts: string[]; camera: { azimuth: number; elevation: number }; label?: string }>;
  bom: Array<{ part: string; bricklinkId: string; name: string; color: number; qty: number; unitPriceUsd: number; priceSource: string }>;
  bounds: { min: [number, number, number]; max: [number, number, number] } | null;
  stats: { pieces: number; lots: number; totalUsd: number; priceSource: string };
  checks: { ok: boolean; errors: number; warnings: number };
}

export function toDesignFile(model: Model, opts: { id?: string; createdAt?: string } = {}): DesignFile {
  const ins = generateInstructions(model);
  const price = checkPrice(model);
  const checks = runChecks(model);
  const used = new Set(model.list().map((p) => p.color));
  return {
    format: "imagidraft.design",
    version: 1,
    id: opts.id ?? `d_${Date.now().toString(36)}`,
    title: model.meta.title,
    description: model.meta.description,
    ...(model.meta.brief ? { brief: model.meta.brief } : {}),
    ...(model.meta.theme ? { theme: model.meta.theme } : {}),
    createdAt: opts.createdAt ?? new Date().toISOString(),
    units: { stud_mm: 8, plate_mm: 3.2, axes: "x east and z south in studs, y up in plates; ground (top of baseplate) is y=0; pos is the min corner of the rotated footprint" },
    partsLibrary: { id: LIBRARY_ID, version: LIBRARY_VERSION },
    colors: [...used].sort((a, b) => a - b).map((id) => {
      const c = COLOR_BY_ID.get(id)!;
      return { id: c.id, name: c.name, rgb: c.rgb, ldraw: c.ldraw, bricklink: c.bricklink, ...(c.transparent ? { transparent: true } : {}) };
    }),
    parts: model.list().map((p) => ({ uid: p.uid, part: p.part, color: p.color, pos: [p.x, p.y, p.z], rot: p.rot, ...(p.group ? { group: p.group } : {}) })),
    steps: ins.steps.map((s) => ({ n: s.n, parts: s.parts, camera: s.camera, ...(s.label ? { label: s.label } : {}) })),
    bom: billOfMaterials(model).map((l) => ({ part: l.part, bricklinkId: getPart(l.part).bricklinkId, name: l.name, color: l.color, qty: l.qty, unitPriceUsd: l.unitPriceUsd, priceSource: l.priceSource })),
    bounds: model.bounds(),
    stats: { pieces: price.pieces, lots: price.lots, totalUsd: price.totalUsd, priceSource: price.priceSource },
    checks: { ok: checks.ok, errors: checks.errors.length, warnings: checks.warnings.length },
  };
}

export function fromDesignFile(d: DesignFile): Model {
  if (d.format !== "imagidraft.design") throw new Error("Not an ImagiDraft design file");
  const list: Placement[] = d.parts.map((p) => ({ uid: p.uid, part: p.part, color: p.color, x: p.pos[0], y: p.pos[1], z: p.pos[2], rot: p.rot as Placement["rot"], ...(p.group ? { group: p.group } : {}) }));
  return Model.fromPlacements(list, { title: d.title, description: d.description, brief: d.brief, theme: d.theme });
}
