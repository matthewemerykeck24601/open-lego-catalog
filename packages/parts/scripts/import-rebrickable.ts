/**
 * Import color availability for library parts from the Rebrickable export
 * that already ships with the GitHub Pages catalog (docs/parts.json), and the
 * color table (with LDraw and BrickLink ids) from builder/data/catalog.json.
 *
 *   npx tsx packages/parts/scripts/import-rebrickable.ts [--inventory inventory_parts.csv.gz]
 *
 * With --inventory (Rebrickable's inventory_parts.csv.gz download), color
 * availability is complete: every palette color the part appeared in, in any
 * official set, plus how many set inventories used each color (a rough
 * "how easy to buy" signal). Without it, the capped export is used.
 *
 * Writes packages/parts/data/availability.json and colors.json.
 * docs/parts.json lists at most 8 colors per part (colors_per_part_cap), so
 * parts made in more colors are marked colorsComplete = false.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { partDrafts } from "../src/library.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const out = path.resolve(import.meta.dirname, "../data");

const catalog = JSON.parse(fs.readFileSync(path.join(root, "builder/data/catalog.json"), "utf8"));
const rb = JSON.parse(fs.readFileSync(path.join(root, "docs/parts.json"), "utf8"));

// Opaque palette from the builder catalog plus the transparent colors windows need.
const colors = [
  ...catalog.colors.map((c: any) => ({ id: c.id, name: c.name, rgb: c.rgb, ldraw: c.ldraw, bricklink: c.bricklink })),
  { id: 47, name: "Trans-Clear", rgb: "FCFCFC", ldraw: 47, bricklink: 12, transparent: true },
  { id: 43, name: "Trans-Light Blue", rgb: "AEEFEC", ldraw: 43, bricklink: 15, transparent: true },
  { id: 36, name: "Trans-Red", rgb: "C91A09", ldraw: 36, bricklink: 17, transparent: true },
  { id: 46, name: "Trans-Yellow", rgb: "F5CD2F", ldraw: 46, bricklink: 19, transparent: true },
  { id: 40, name: "Trans-Black", rgb: "635F52", ldraw: 40, bricklink: 13, transparent: true },
];
const byName = new Map(colors.map((c: any) => [c.name.toLowerCase(), c.id]));

const parts = new Map<string, any[]>(rb.parts.map((p: any[]) => [p[0], p]));
const cap = rb.meta.colors_per_part_cap ?? 8;
const availability: Record<string, { colors: number[]; colorCount: number; colorsComplete: boolean; name: string }> = {};
const missing: string[] = [];
for (const d of partDrafts()) {
  const p = parts.get(d.id);
  if (!p) {
    missing.push(d.id);
    continue;
  }
  const [, name, , , colorIdx, colorCount] = p;
  const ids = (colorIdx as number[])
    .map((i) => byName.get(String(rb.colors[i][0]).toLowerCase()))
    .filter((x): x is number => x !== undefined);
  availability[d.id] = { name, colors: [...new Set(ids)].sort((a, b) => a - b), colorCount, colorsComplete: colorCount <= cap };
}

// Full availability from set inventories, when given.
const invIdx = process.argv.indexOf("--inventory");
if (invIdx > 0) {
  const want = new Set(partDrafts().map((d) => d.id));
  const palette = new Set(colors.map((c: any) => c.id as number));
  const seen = new Map<string, Map<number, number>>();
  const text = zlib.gunzipSync(fs.readFileSync(process.argv[invIdx + 1])).toString("utf8");
  for (const line of text.split("\n").slice(1)) {
    const [, part, color, , spare] = line.split(",");
    if (!want.has(part) || spare === "True") continue;
    const c = Number(color);
    if (!palette.has(c)) continue;
    const m = seen.get(part) ?? new Map<number, number>();
    m.set(c, (m.get(c) ?? 0) + 1);
    seen.set(part, m);
  }
  for (const d of partDrafts()) {
    const m = seen.get(d.id);
    const a = availability[d.id];
    if (!m || !a) continue;
    a.colors = [...m.keys()].sort((x, y) => x - y);
    (a as any).setCounts = Object.fromEntries([...m].sort((x, y) => y[1] - x[1]));
    a.colorsComplete = true;
  }
  console.log(`inventory: full color lists for ${seen.size} parts`);
}

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "colors.json"), JSON.stringify(colors, null, 1) + "\n");
fs.writeFileSync(path.join(out, "availability.json"), JSON.stringify(availability, null, 1) + "\n");
console.log(`colors: ${colors.length}, parts with availability: ${Object.keys(availability).length}/${partDrafts().length}`);
if (missing.length) console.log("not in Rebrickable export:", missing.join(", "));
