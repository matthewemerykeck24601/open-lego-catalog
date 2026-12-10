/**
 * Check the hand-entered library against the LDraw library.
 *
 *   npx tsx packages/parts/scripts/import-ldraw.ts --cache /path/to/ldraw-cache
 *
 * For each library part it downloads the official .dat file and everything it
 * references (cached on disk), then:
 *  - finds top studs (stud primitives whose axis points up) and side studs,
 *  - measures the bounding box of the part body (studs excluded),
 *  - records where the LDraw origin sits relative to the body (offsets),
 *  - finds the rotation that maps the LDraw part onto ImagiDraft's rotation-0
 *    frame (same footprint and same top studs).
 * Node's fetch needs NODE_USE_ENV_PROXY=1 behind an HTTPS proxy.
 * Writes packages/parts/data/ldraw-check.json with the rotation offset used by
 * the LDraw exporter and every mismatch, for a person to review.
 *
 * LDraw parts are CC BY 4.0 (https://www.ldraw.org). Only derived numbers are
 * committed, not the part files.
 */
import fs from "node:fs";
import path from "node:path";
import { partDrafts } from "../src/library.ts";

const BASE = "https://library.ldraw.org/library/official";
const args = process.argv.slice(2);
const cacheDir = path.resolve(args[args.indexOf("--cache") + 1] ?? ".ldraw-cache");
fs.mkdirSync(cacheDir, { recursive: true });

type M = number[]; // 12 numbers: x y z a b c d e f g h i
const ID: M = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];

function mul(p: M, c: M): M {
  // world = P * (C * v + tc) + tp
  const [px, py, pz, a, b, cc, d, e, f, g, h, i] = p;
  const [cx, cy, cz, A, B, C, D, E, F, G, H, I] = c;
  return [
    a * cx + b * cy + cc * cz + px,
    d * cx + e * cy + f * cz + py,
    g * cx + h * cy + i * cz + pz,
    a * A + b * D + cc * G, a * B + b * E + cc * H, a * C + b * F + cc * I,
    d * A + e * D + f * G, d * B + e * E + f * H, d * C + e * F + f * I,
    g * A + h * D + i * G, g * B + h * E + i * H, g * C + h * F + i * I,
  ];
}

function apply(m: M, v: number[]): number[] {
  const [x, y, z, a, b, c, d, e, f, g, h, i] = m;
  return [a * v[0] + b * v[1] + c * v[2] + x, d * v[0] + e * v[1] + f * v[2] + y, g * v[0] + h * v[1] + i * v[2] + z];
}

const memo = new Map<string, string | null>();
async function load(name: string, top: boolean): Promise<string | null> {
  const n = name.toLowerCase().replace(/\\/g, "/");
  const key = `${top ? "T" : ""}${n}`;
  if (memo.has(key)) return memo.get(key)!;
  const dirs = top ? ["parts"] : n.startsWith("s/") ? ["parts"] : ["parts", "p", "parts/s"];
  for (const dir of dirs) {
    const file = path.join(cacheDir, dir, n);
    if (fs.existsSync(file)) {
      const t = fs.readFileSync(file, "utf8");
      memo.set(key, t);
      return t;
    }
    if (fs.existsSync(file + ".missing")) continue;
    let res: Response | null = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      await new Promise((r) => setTimeout(r, 400)); // be polite to library.ldraw.org
      let wait = 1000 * 2 ** attempt;
      try {
        res = await fetch(`${BASE}/${dir}/${n}`);
        if (res.ok || res.status === 404) break;
        const ra = Number(res.headers.get("retry-after"));
        if (ra > 0) wait = ra * 1000;
      } catch {
        res = null;
      }
      await new Promise((r) => setTimeout(r, Math.min(wait, 120000)));
    }
    if (!res || (!res.ok && res.status !== 404)) throw new Error(`could not fetch ${dir}/${n} (${res?.status ?? "network error"})`);
    if (res.ok) {
      const t = await res.text();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, t);
      memo.set(key, t);
      return t;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + ".missing", "");
  }
  memo.set(key, null);
  return null;
}

const STUD_RE = /^(stud|stud2|stud2a|stud6|stud6a|stud10|stud15|stud17a|studp01|studel)\.dat$/;

interface Scan {
  verts: number[][];
  studs: number[][]; // [x, y, z, upness]
  min: number[];
  max: number[];
  missing: Set<string>;
}

async function scan(text: string, m: M, out: Scan, depth = 0) {
  if (depth > 12) return;
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim().split(/\s+/);
    if (t[0] === "1" && t.length >= 15) {
      const child = t.slice(14).join(" ").toLowerCase().replace(/\\/g, "/");
      const cm = mul(m, t.slice(2, 14).map(Number));
      if (STUD_RE.test(child)) {
        const up = apply([0, 0, 0, ...cm.slice(3)] as M, [0, -1, 0]);
        out.studs.push([cm[0], cm[1], cm[2], up[1] < -0.9 ? 1 : 0]);
        continue;
      }
      const sub = await load(child, false);
      if (sub === null) out.missing.add(child);
      else await scan(sub, cm, out, depth + 1);
    } else if (t[0] === "3" || t[0] === "4") {
      const nums = t.slice(2).map(Number);
      for (let k = 0; k + 2 < nums.length; k += 3) {
        const v = apply(m, nums.slice(k, k + 3));
        out.verts.push(v);
        for (let j = 0; j < 3; j++) {
          out.min[j] = Math.min(out.min[j], v[j]);
          out.max[j] = Math.max(out.max[j], v[j]);
        }
      }
    }
  }
}

function rotLocal(x: number, z: number, rot: number): [number, number] {
  // rotate about y by rot degrees using the same matrix as the LDraw exporter
  const r = (rot * Math.PI) / 180;
  const c = Math.round(Math.cos(r));
  const s = Math.round(Math.sin(r));
  return [c * x - s * z, s * x + c * z];
}

export { load, scan, ID, mul, apply, STUD_RE };
if (process.argv[1]?.endsWith("import-ldraw.ts")) await main();

async function main() {
const results: Record<string, unknown> = {};
const rotFix: Record<string, number> = {};
const offsets: Record<string, number[]> = {};
const files: Record<string, string> = {};
let ok = 0;
for (const d of partDrafts()) {
  const ldrawName = d.ldraw ?? `${d.id}.dat`;
  let text = await load(ldrawName, true);
  if (!text && /[a-z]$/.test(d.id)) {
    const alt = `${d.id.replace(/[a-z]$/, "")}.dat`;
    text = await load(alt, true);
    if (text) files[d.id] = alt;
  }
  if (!text) {
    results[d.id] = { status: "not-in-ldraw" };
    continue;
  }
  const s: Scan = { verts: [], studs: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], missing: new Set() };
  await scan(text, ID, s);
  const top = s.studs.filter((v) => v[3] === 1);
  const side = s.studs.filter((v) => v[3] === 0).length;
  const sizeLDU = [s.max[0] - s.min[0], s.max[1] - s.min[1], s.max[2] - s.min[2]];
  // Our top studs relative to the footprint centre, in LDU, with height from the part top.
  // Compare stud positions in x/z: some studs sit a little below the top
  // surface (groove bricks, inverted slopes, curved tops).
  const ours = d.studs.map(([x, , z]) => [Math.round((x - d.size.w / 2) * 20), 0, Math.round((z - d.size.d / 2) * 20)]);
  const key = (v: number[]) => v.map((n) => Math.round(n)).join(",");
  const oursSet = new Set(ours.map(key));
  const topY = s.min[1];
  // LDraw origins sit at a stud or edge for many parts: compare against the body centre.
  const cx = (s.min[0] + s.max[0]) / 2;
  const cz = (s.min[2] + s.max[2]) / 2;
  let match: number | null = null;
  const matches: number[] = [];
  for (const rot of [0, 90, 180, 270]) {
    const theirs = top.map((v) => {
      const [x, z] = rotLocal(v[0] - cx, v[2] - cz, rot);
      return [x, 0, z];
    });
    const [w, dd] = rot % 180 ? [sizeLDU[2], sizeLDU[0]] : [sizeLDU[0], sizeLDU[2]];
    const footprint = Math.abs(w - d.size.w * 20) <= 4 && Math.abs(dd - d.size.d * 20) <= 4;
    const same = theirs.length === ours.length && theirs.every((v) => oursSet.has(key(v)));
    if (footprint && same) matches.push(rot);
  }
  if (process.env.LDRAW_DETAIL?.split(",").includes(d.id)) {
    console.log(d.id, "ldraw top studs (x, depth below top, z):", top.map((v) => [v[0], v[1] - topY, v[2]]), "bbox", s.min, s.max);
    console.log(d.id, "ours:", ours);
  }
  // Studs alone cannot tell which way a stud-less or symmetric slope faces.
  // Tiebreak: the body's high side (vertices near the top) must be at -z
  // (the back) in ImagiDraft's rotation-0 frame; for inverted slopes, the
  // low side (vertices near the bottom).
  let tiebroken = false;
  if (matches.length > 1 && ["slope", "curved", "slope-inverted"].includes(d.category)) {
    const H = s.max[1] - s.min[1];
    const inv = d.category === "slope-inverted";
    const band = s.verts.filter((v) => (inv ? v[1] > s.max[1] - H * 0.15 : v[1] < s.min[1] + H * 0.15));
    if (band.length) {
      const mx = band.reduce((a, v) => a + v[0], 0) / band.length - cx;
      const mz = band.reduce((a, v) => a + v[2], 0) / band.length - cz;
      const best = matches
        .map((rot) => ({ rot, z: rotLocal(mx, mz, rot)[1] }))
        .sort((a, b) => a.z - b.z)[0];
      if (best && best.z < -1) {
        matches.splice(0, matches.length, best.rot);
        tiebroken = true;
      }
    }
  }
  match = matches.includes(0) ? 0 : (matches[0] ?? null);
  if (match !== null) {
    ok++;
    if (match !== 0) rotFix[d.id] = match;
  }
  // Where the LDraw origin sits relative to the body: centre in x/z, top in y (LDraw units, LDraw axes).
  const offset = [-cx, -topY, -cz].map((n) => Math.round(n * 100) / 100 || 0);
  if (offset.some((n) => n !== 0)) offsets[d.id] = offset;
  results[d.id] = {
    status:
      match === null
        ? d.insert
          ? "insert-shape-differs"
          : "mismatch"
        : matches.length > 1 && d.directional
          ? "ambiguous-orientation"
          : "ok",
    ...(tiebroken ? { orientationFrom: "geometry" } : {}),
    rotations: matches,
    ldrawSize: { w: +(sizeLDU[0] / 20).toFixed(2), d: +(sizeLDU[2] / 20).toFixed(2), h: +(sizeLDU[1] / 8).toFixed(2) },
    ours: d.size,
    ldrawTopStuds: top.length,
    ourStuds: d.studs.length,
    sideStuds: side,
    ...(s.missing.size ? { unresolved: [...s.missing].slice(0, 5) } : {}),
  };
}

const outFile = path.resolve(import.meta.dirname, "../data/ldraw-check.json");
fs.writeFileSync(outFile, JSON.stringify({ source: "LDraw official library (CC BY 4.0), library.ldraw.org", checkedAt: new Date().toISOString().slice(0, 10), rotFix, offsets, files, parts: results }, null, 1) + "\n");
const counts: Record<string, number> = {};
for (const r of Object.values(results) as Array<{ status: string }>) counts[r.status] = (counts[r.status] ?? 0) + 1;
console.log(counts, "rotation fixes:", rotFix);
}
