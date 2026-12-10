/**
 * Score parts and colors per design theme from Rebrickable set inventories.
 *
 *   npx tsx packages/parts/scripts/import-themes.ts --rb <dir with sets, themes, inventories, inventory_parts .csv.gz>
 *
 * For each ImagiDraft theme (src/themes.ts) and each part:
 *   share  = share of the theme's sets (50+ parts) that use the part
 *   lift   = share / share across all sets
 *   score  = share * log2(1 + lift)     (common in the theme AND typical of it)
 * Writes data/themes.json: per theme, the scores of every library part, the
 * top characteristic parts overall (including ones not yet in the library:
 * the shopping list for growing it) and the theme's main colors.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { partDrafts } from "../src/library.ts";
import { THEMES } from "../src/themes.ts";

const dir = path.resolve(process.argv[process.argv.indexOf("--rb") + 1]);
const root = path.resolve(import.meta.dirname, "../../..");
const out = path.resolve(import.meta.dirname, "../data/themes.json");

function rows(file: string): string[][] {
  const text = zlib.gunzipSync(fs.readFileSync(path.join(dir, file))).toString("utf8");
  return text
    .split(/\r?\n/)
    .slice(1)
    .filter(Boolean)
    .map((l) => l.split(","));
}

// theme tree -> top-level root
const parent = new Map<string, string>();
for (const [id, , p] of rows("themes.csv.gz")) parent.set(id, p ?? "");
const rootOf = (id: string): number => {
  let cur = id;
  while (parent.get(cur)) cur = parent.get(cur)!;
  return Number(cur);
};

// sets with 50+ parts -> root theme
const setRoot = new Map<string, number>();
for (const r of rows("sets.csv.gz")) {
  const numParts = Number(r[r.length - 2]);
  const themeId = r[r.length - 3];
  if (numParts >= 50) setRoot.set(r[0], rootOf(themeId));
}

// inventory id -> set (latest version only)
const latest = new Map<string, { id: string; version: number }>();
for (const [id, version, setNum] of rows("inventories.csv.gz")) {
  if (!setRoot.has(setNum)) continue;
  const cur = latest.get(setNum);
  if (!cur || cur.version < Number(version)) latest.set(setNum, { id, version: Number(version) });
}
const invSet = new Map<string, string>([...latest].map(([setNum, v]) => [v.id, setNum]));

// part -> sets using it; color counts per root theme
const partSets = new Map<string, Set<string>>();
const colorQty = new Map<number, Map<number, number>>();
for (const [inv, part, color, qty, spare] of rows("inventory_parts.csv.gz")) {
  const s = invSet.get(inv);
  if (!s || spare === "True") continue;
  let set = partSets.get(part);
  if (!set) partSets.set(part, (set = new Set()));
  set.add(s);
  const rt = setRoot.get(s)!;
  const m = colorQty.get(rt) ?? new Map<number, number>();
  m.set(Number(color), (m.get(Number(color)) ?? 0) + Number(qty));
  colorQty.set(rt, m);
}

const allSets = new Set(invSet.values());
const rbExport = JSON.parse(fs.readFileSync(path.join(root, "docs/parts.json"), "utf8"));
const names = new Map<string, string>(rbExport.parts.map((p: any[]) => [p[0], p[1]]));
const category = new Map<string, string>(rbExport.parts.map((p: any[]) => [p[0], rbExport.categories[p[2]] as string]));
// Building parts only: drop minifig accessories, technic connectors, stickers, electronics...
const SKIP_CAT = /minifig|sticker|technic (pins|axles|bushes|connectors|gears)|electronics|power functions|non-lego|duplo|string|tubes|magnets|mechanical/i;
const SKIP_NAME = /^(weapon|equipment|tool|magnet|minifig|animal|food)/i;
const colorNames = new Map<number, string>(rows("colors.csv.gz").map((r) => [Number(r[0]), r[1]]));
const library = new Set(partDrafts().map((d) => d.id));

const result: Record<string, unknown> = {};
for (const t of THEMES) {
  const roots = new Set(t.rebrickableThemes);
  const themeSets = new Set([...allSets].filter((s) => roots.has(setRoot.get(s)!)));
  const scored: Array<{ id: string; score: number; share: number; lift: number }> = [];
  for (const [part, sets] of partSets) {
    let n = 0;
    for (const s of sets) if (themeSets.has(s)) n++;
    if (!n) continue;
    const share = n / themeSets.size;
    const lift = share / (sets.size / allSets.size);
    scored.push({ id: part, share, lift, score: share * Math.log2(1 + lift) });
  }
  scored.sort((a, b) => b.score - a.score);
  // Ordered list (an object would re-sort numeric-looking ids).
  const libScores: Array<[string, number]> = scored.filter((s) => library.has(s.id)).map((s) => [s.id, Math.round(s.score * 1000) / 1000]);
  const colors = new Map<number, number>();
  for (const r of t.rebrickableThemes) for (const [c, q] of colorQty.get(r) ?? []) colors.set(c, (colors.get(c) ?? 0) + q);
  const totalQ = [...colors.values()].reduce((a, b) => a + b, 0);
  result[t.id] = {
    sets: themeSets.size,
    libraryScores: libScores,
    topParts: scored
      .filter((s) => !/pr\d|pat\d|c\d\d$/.test(s.id) && !SKIP_CAT.test(category.get(s.id) ?? "") && !SKIP_NAME.test(names.get(s.id) ?? ""))
      .slice(0, 80)
      .map((s) => ({ id: s.id, name: names.get(s.id) ?? s.id, inLibrary: library.has(s.id), share: Math.round(s.share * 1000) / 1000, lift: Math.round(s.lift * 10) / 10 })),
    colors: [...colors]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([id, q]) => ({ id, name: colorNames.get(id) ?? String(id), share: Math.round((q / totalQ) * 1000) / 1000 })),
  };
}

fs.writeFileSync(out, JSON.stringify({ source: "Rebrickable set inventories (sets with 50+ parts)", generatedAt: new Date().toISOString().slice(0, 10), themes: result }, null, 1) + "\n");
for (const t of THEMES) {
  const r = result[t.id] as any;
  console.log(`${t.id}: ${r.sets} sets; colors ${r.colors.slice(0, 5).map((c: any) => c.name).join(", ")}; top library parts ${r.libraryScores.slice(0, 6).map(([k]: [string]) => k).join(", ")}; top missing ${r.topParts.filter((p: any) => !p.inLibrary).slice(0, 5).map((p: any) => `${p.id} ${p.name}`).join(" | ")}`);
}
