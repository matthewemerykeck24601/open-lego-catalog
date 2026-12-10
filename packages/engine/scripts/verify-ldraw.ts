/**
 * Round-trip check of the LDraw exporter: export designs to .ldr, read the
 * result back with the real LDraw part files, and compare every part's top
 * studs with the engine's stud positions.
 *
 *   NODE_USE_ENV_PROXY=1 npx tsx packages/engine/scripts/verify-ldraw.ts --cache <ldraw-cache> runs/demo/<name>/design.json ...
 */
import fs from "node:fs";
import { getPart } from "@imagidraft/parts";
import { fromDesignFile, toLDraw, worldStuds } from "@imagidraft/engine";
import { ID, load, scan } from "../../parts/scripts/import-ldraw.ts";

const files = process.argv.slice(2).filter((a, i, all) => a.endsWith(".json") && all[i - 1] !== "--cache");
let parts = 0;
let good = 0;
const bad = new Map<string, number>();
for (const f of files) {
  const model = fromDesignFile(JSON.parse(fs.readFileSync(f, "utf8")));
  const lines = toLDraw(model).split("\n").filter((l) => l.startsWith("1 "));
  const list = model.list();
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim().split(/\s+/);
    const m = [...t.slice(2, 5), ...t.slice(5, 14)].map(Number);
    const text = await load(t.slice(14).join(" "), true);
    if (!text) continue;
    const s = { verts: [], studs: [] as number[][], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], missing: new Set<string>() };
    await scan(text, m.length === 12 ? m : ID, s as any);
    const theirs = s.studs.filter((v) => v[3] === 1).map((v) => `${Math.round(v[0])},${Math.round(v[2])}`);
    const p = list[i];
    const def = getPart(p.part);
    const ours = worldStuds(p, def).map((v) => `${Math.round(v[0] * 20)},${Math.round(v[2] * 20)}`);
    parts++;
    const set = new Set(theirs);
    if (ours.length === theirs.length && ours.every((k) => set.has(k))) good++;
    else bad.set(p.part, (bad.get(p.part) ?? 0) + 1);
  }
}
console.log(`${good}/${parts} exported parts have their studs where the engine expects them`);
if (bad.size) console.log("differs:", Object.fromEntries(bad));
