/**
 * LDraw export (.ldr). Coordinates: 1 stud = 20 LDU, 1 plate = 8 LDU,
 * LDraw -y is up. Each part's origin is the centre of its top face, which
 * matches LDraw's convention for standard bricks and plates.
 *
 * LDRAW_ROT_FIX lists parts whose LDraw orientation differs from the
 * ImagiDraft rotation-0 orientation. It is empty until checked against the
 * LDraw library (see docs/ARCHITECTURE.md, open decisions).
 */
import { COLOR_BY_ID, getPart } from "@imagidraft/parts";
import { rotatedSize } from "../geometry.ts";
import type { Model } from "../model.ts";

export const LDRAW_ROT_FIX: Record<string, number> = {};

function mat(rotDeg: number): number[] {
  const r = (rotDeg * Math.PI) / 180;
  const c = Math.round(Math.cos(r));
  const s = Math.round(Math.sin(r));
  return [c, 0, -s, 0, 1, 0, s, 0, c];
}

export function toLDraw(model: Model, steps?: string[][]): string {
  const lines = [`0 ${model.meta.title}`, `0 Name: ${slug(model.meta.title)}.ldr`, "0 Author: ImagiDraft", "0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt", ""];
  const emit = (uid: string) => {
    const p = model.placements.get(uid)!;
    const def = getPart(p.part);
    const s = rotatedSize(def, p.rot);
    const x = (p.x + s.w / 2) * 20;
    const z = (p.z + s.d / 2) * 20;
    const y = -(p.y + def.size.h) * 8;
    const color = COLOR_BY_ID.get(p.color)?.ldraw ?? 16;
    lines.push(`1 ${color} ${x} ${y} ${z} ${mat(p.rot + (LDRAW_ROT_FIX[p.part] ?? 0)).join(" ")} ${def.ldraw}`);
  };
  if (steps) {
    for (const st of steps) {
      st.forEach(emit);
      lines.push("0 STEP");
    }
  } else for (const uid of model.placements.keys()) emit(uid);
  return lines.join("\n") + "\n";
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "model";
}
