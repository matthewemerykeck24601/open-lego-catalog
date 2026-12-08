import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { indexCatalog } from "../src/lib/color.js";
import { createMesh, meshToObj, parseObj } from "../src/lib/mesh.js";
import { voxelizeMesh, countOcc } from "../src/lib/voxelize.js";
import { buildModel, findFloating, hasOverlap, coverCount } from "../src/lib/brickify.js";
import { parseLdraw, exportModel } from "../src/lib/export.js";
import { buildSet } from "../src/lib/pipeline.js";
import { houseMesh, IDEAS } from "../src/lib/shapes.js";
import { parseGlb } from "../src/lib/glb.js";
import {
  __setStoreForTests,
  AFFILIATE,
  FLAGS,
  canSeeElementIds,
  canStartKeyedGeneration,
  clampBuildOptions,
  getQuota,
  isPro,
  recordKeyedGeneration,
  setPro,
  shopLinks,
  withAffiliate,
} from "../src/config/plans.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let failed = 0;

function check(name, cond, extra) {
  if (!cond) {
    failed++;
    console.error(`FAIL ${name}${extra ? `: ${extra}` : ""}`);
  }
}

const catalog = indexCatalog(JSON.parse(fs.readFileSync(path.join(root, "data/catalog.json"), "utf8")));

function solidBox(nx, ny, nz, colorId) {
  const color = new Int16Array(nx * ny * nz);
  color.fill(colorId);
  return color;
}

const brick = buildModel(solidBox(4, 3, 2, 4), 4, 3, 2, catalog, "any");
check("4x2x3 is one brick", brick.parts.length === 1 && brick.parts[0].part_num === "3001", JSON.stringify(brick.parts));
check("no overlap on brick", !hasOverlap(brick.parts));
check("brick grounded", findFloating(brick.parts, 4, 3, 2).length === 0);

const plate = buildModel(solidBox(1, 1, 1, 14), 1, 1, 1, catalog, "any");
check("1x1 plate", plate.parts.length === 1 && plate.parts[0].part_num === "3024");

const slab = buildModel(solidBox(10, 2, 6, 1), 10, 2, 6, catalog, "plates");
const layer0 = slab.parts.filter((p) => p.y0 === 0).map((p) => `${p.w}x${p.d}`).sort();
const layer1 = slab.parts.filter((p) => p.y0 === 1).map((p) => `${p.w}x${p.d}`).sort();
check("alternating seams change the layout", layer0.join(",") !== layer1.join(","), `${layer0} vs ${layer1}`);
check("slab has no overlap", !hasOverlap(slab.parts));
check("slab fully covered", coverCount(slab.parts) === 10 * 2 * 6);

const gap = new Int16Array(1 * 4 * 1);
gap.fill(-1);
gap[0] = 4;
gap[3] = 4;
const repaired = buildModel(gap, 1, 4, 1, catalog, "any");
check("floating stud gets a support", repaired.supports > 0 && repaired.floatingAfter.length === 0, `supports=${repaired.supports} float=${repaired.floatingAfter.length}`);

const box = createMesh("studs");
box.addBox([0, 0, 0], [4, 3, 2], [201, 26, 9]);
const vox = voxelizeMesh(box.finish(), { studs: 16, maxPlates: 30 });
check("box voxel count", countOcc(vox) === 24, String(countOcc(vox)));

const opts = { studs: 16, maxPlates: 30, palette: "bright", partsMode: "any", detail: "simple", referenceSet: "", meshModel: "standard" };
const built = buildSet({
  mesh: houseMesh(),
  catalog,
  options: opts,
  meta: { filename: "sample-house.ldr", title: "Sample house", source: "sample" },
});
check("house has pieces", built.parts.length > 5, String(built.parts.length));
check("house has no overlap", !hasOverlap(built.parts));
check(
  "house fully covered",
  coverCount(built.parts) === countOcc(voxelizeMesh(houseMesh(), opts)) + built.report.supports
);
check("house needs no props", built.report.floating === 0 && built.report.supports === 0, `float=${built.report.floating} supports=${built.report.supports}`);
const colorsUsed = new Set(built.groups.map((g) => g.color));
for (const name of ["Red", "White", "Green", "Yellow"]) {
  check(`house uses ${name}`, colorsUsed.has(name), [...colorsUsed].join(", "));
}

const parsed = parseLdraw(built.files.ldr);
check("ldr part count matches", parsed.length === built.parts.length);
for (const line of parsed) {
  const num = line.file.replace(/\.dat$/, "");
  check(`catalog has ${num}`, catalog.byPart.has(num));
  check(`ldr color ${line.color} is catalog`, catalog.byId.has(line.color));
  const det =
    line.matrix[0] * (line.matrix[4] * line.matrix[8] - line.matrix[5] * line.matrix[7]) -
    line.matrix[1] * (line.matrix[3] * line.matrix[8] - line.matrix[5] * line.matrix[6]) +
    line.matrix[2] * (line.matrix[3] * line.matrix[7] - line.matrix[4] * line.matrix[6]);
  check("rotation det is 1", Math.abs(det - 1) < 1e-6, String(det));
}
for (const g of built.groups) {
  check(`part ${g.part_num} known`, catalog.byPart.has(g.part_num));
  if (g.element_id) {
    check(
      `element ${g.element_id} matches catalog`,
      catalog.elements[`${g.part_num}|${g.colorId}`] === g.element_id
    );
  } else {
    check(`missing element is really missing for ${g.part_num}|${g.colorId}`, !catalog.elements[`${g.part_num}|${g.colorId}`]);
  }
  check("csv row has element column", built.files.csv.includes(g.element_id || ",,") || built.files.csv.includes(g.element_id));
}
check("csv header", built.files.csv.startsWith("part_number,name,color,quantity,element_id"));
check("xml inventory", built.files.xml.includes("<INVENTORY>") && built.files.xml.includes("<ITEMTYPE>P</ITEMTYPE>"));
check("xml uses bricklink color", built.files.xml.includes(`<COLOR>${built.groups[0].bricklink}</COLOR>`));

const round = meshToObj(houseMesh());
const reparsed = parseObj(round.obj, round.mtl);
const again = buildSet({
  mesh: reparsed,
  catalog,
  options: opts,
  meta: { filename: "sample-house.ldr", title: "Sample house", source: "sample" },
});
check("obj round-trip piece count", again.parts.length === built.parts.length, `${again.parts.length} vs ${built.parts.length}`);
fs.mkdirSync(path.join(root, "assets"), { recursive: true });
fs.writeFileSync(path.join(root, "assets/sample-house.obj"), round.obj);
fs.writeFileSync(path.join(root, "assets/sample-house.mtl"), round.mtl);

for (const idea of IDEAS) {
  const result = buildSet({
    mesh: idea.mesh(),
    catalog,
    options: opts,
    meta: { filename: `${idea.id}.ldr`, title: idea.label, source: "idea" },
  });
  const known = result.parts.every((p) => catalog.byPart.has(p.part_num));
  check(
    `${idea.id} valid and grounded`,
    known && result.report.floating === 0 && result.report.supports === 0 && !hasOverlap(result.parts),
    `pieces=${result.report.pieces} float=${result.report.floating} supports=${result.report.supports}`
  );
}

function makeGlb() {
  const jsonObj = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  let json = JSON.stringify(jsonObj);
  while (json.length % 4) json += " ";
  const bin = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const jsonBytes = new TextEncoder().encode(json);
  const total = 12 + 8 + jsonBytes.length + 8 + bin.byteLength;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, jsonBytes.length).set(jsonBytes);
  const binAt = 20 + jsonBytes.length;
  dv.setUint32(binAt, bin.byteLength, true);
  dv.setUint32(binAt + 4, 0x004e4942, true);
  new Uint8Array(out, binAt + 8, bin.byteLength).set(new Uint8Array(bin.buffer));
  return out;
}
const glbMesh = parseGlb(makeGlb());
check("glb triangle", glbMesh.count === 1);

__setStoreForTests(new Map());
setPro(false);
check("default is not pro", isPro() === false);
const clamped = clampBuildOptions({ studs: 40, maxPlates: 80, detail: "solid", palette: "all", partsMode: "bricks", meshModel: "better", referenceSet: "60252-1" });
check("free clamps studs", clamped.studs === FLAGS.freeMaxStuds);
check("free clamps detail", clamped.detail === "simple" && clamped.partsMode === "any" && clamped.meshModel === "standard");
check("free clears set number", clamped.referenceSet === "");
check("quota starts full", getQuota().remaining === FLAGS.freeDailyKeyedGenerations && canStartKeyedGeneration());
recordKeyedGeneration();
recordKeyedGeneration();
recordKeyedGeneration();
check("quota blocks the fourth", getQuota().remaining === 0 && canStartKeyedGeneration() === false);
setPro(true);
check("pro unlocks large builds", clampBuildOptions({ studs: 40, maxPlates: 80, detail: "solid", palette: "classic", partsMode: "bricks", meshModel: "better", referenceSet: "60252-1" }).studs === FLAGS.proMaxStuds);
check("pro keeps set number", clampBuildOptions({ referenceSet: "60252-1", studs: 16, maxPlates: 30 }).referenceSet === "60252-1");
check("pro ignores quota", canStartKeyedGeneration());
setPro(false);
check("sample shows element ids", canSeeElementIds("sample") === true);
check("idea hides element ids until pro", canSeeElementIds("idea") === false);
setPro(true);
check("pro shows element ids", canSeeElementIds("idea") === true);
const link = withAffiliate("https://www.bricklink.com/v2/wanted/upload.page", "bricklink");
check("affiliate param", link.includes(`${"aff"}=${AFFILIATE.BRICKLINK_ID}`));
const shops = shopLinks();
check("pab affiliate", shops.legoPickABrick.includes(AFFILIATE.LEGO_ID));
check("part affiliate", shops.part("3001").includes("P=3001") && shops.part("3001").includes(AFFILIATE.BRICKLINK_ID));
check("wanted affiliate", shops.bricklinkWanted.includes("wanted/upload.page"));

const exported = exportModel(built.parts, catalog, { filename: "x.ldr", title: "t", source: "sample" });
check("element ids mostly present", built.groups.filter((g) => g.element_id).length > built.groups.length / 2);

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall checks passed");
