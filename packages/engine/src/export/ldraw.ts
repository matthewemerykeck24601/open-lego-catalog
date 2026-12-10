/**
 * LDraw export (.ldr). Coordinates: 1 stud = 20 LDU, 1 plate = 8 LDU,
 * LDraw -y is up. Each part's origin is the centre of its top face, which
 * matches LDraw's convention for standard bricks and plates.
 *
 * Parts whose LDraw origin or orientation differs from ImagiDraft's frame
 * carry `ldrawFrame` (measured from the LDraw library by
 * packages/parts/scripts/import-ldraw.ts): e.g. LDraw slopes face -z, and
 * corner parts have their origin on a stud rather than the centre.
 */
import { COLOR_BY_ID, getPart } from "@imagidraft/parts";
import { rotatedSize } from "../geometry.ts";
import type { Model } from "../model.ts";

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
    const fix = def.ldrawFrame?.rot ?? 0;
    const m = mat(p.rot + fix);
    const [ox, oy, oz] = def.ldrawFrame?.offset ?? [0, 0, 0];
    // body centre-top in LDraw world units, then move to where LDraw's origin is
    const x = (p.x + s.w / 2) * 20 + m[0] * ox + m[2] * oz;
    const y = -(p.y + def.size.h) * 8 + oy;
    const z = (p.z + s.d / 2) * 20 + m[6] * ox + m[8] * oz;
    const color = COLOR_BY_ID.get(p.color)?.ldraw ?? 16;
    lines.push(`1 ${color} ${r(x)} ${r(y)} ${r(z)} ${m.join(" ")} ${def.ldraw}`);
  };
  if (steps) {
    for (const st of steps) {
      st.forEach(emit);
      lines.push("0 STEP");
    }
  } else for (const uid of model.placements.keys()) emit(uid);
  return lines.join("\n") + "\n";
}

function r(n: number) {
  return Math.round(n * 100) / 100;
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "model";
}
