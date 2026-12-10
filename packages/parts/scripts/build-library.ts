/**
 * Write the full parts library as one JSON file for clients (web, iOS):
 *   npx tsx packages/parts/scripts/build-library.ts
 */
import fs from "node:fs";
import path from "node:path";
import { library } from "../src/index.ts";

const out = path.resolve(import.meta.dirname, "../data/parts-v1.json");
const lib = library();
fs.writeFileSync(out, JSON.stringify(lib) + "\n");
const byCat: Record<string, number> = {};
for (const p of lib.parts) byCat[p.category] = (byCat[p.category] ?? 0) + 1;
console.log(`wrote ${out}: ${lib.parts.length} parts, ${lib.colors.length} colors`);
console.log(byCat);
