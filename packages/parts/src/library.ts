/**
 * Parts library v1: ~150 hand-curated parts.
 *
 * Geometry here is hand-entered from part names and dimensions, at the
 * resolution the engine needs (stud x stud x plate cells, stud and socket
 * centres). It is deliberately an approximation for curved and angled
 * surfaces. `scripts/import-ldraw.ts` is the path to replace it with data
 * read from the LDraw library once that host is reachable.
 *
 * Part numbers and names were checked against the Rebrickable export in
 * docs/parts.json. Prices are size-based estimates until the BrickLink price
 * guide is connected (see docs/ARCHITECTURE.md).
 */
import type { PartCategory, PartDef, RenderShape, Vec3 } from "./types.ts";

type Draft = Omit<PartDef, "colors" | "colorsComplete" | "colorCount" | "priceUsd" | "priceSource" | "bricklinkId" | "ldraw"> & {
  bricklinkId?: string;
  ldraw?: string;
  priceUsd?: number;
};

const drafts: Draft[] = [];

// ---------------------------------------------------------------- helpers

function grid(w: number, d: number, h: number, keep: (x: number, y: number, z: number) => boolean = () => true): Vec3[] {
  const out: Vec3[] = [];
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) if (keep(x, y, z)) out.push([x, y, z]);
  return out;
}

function face(w: number, d: number, y: number, keep: (x: number, z: number) => boolean = () => true): Vec3[] {
  const out: Vec3[] = [];
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) if (keep(x, z)) out.push([x + 0.5, y, z + 0.5]);
  return out;
}

function add(d: Draft) {
  drafts.push(d);
}

interface RectOpts {
  studs?: boolean;
  tags?: string[];
  note?: string;
  render?: RenderShape;
  mask?: (x: number, z: number) => boolean;
  sideStuds?: Vec3[];
}

function rect(id: string, name: string, category: PartCategory, w: number, d: number, h: number, o: RectOpts = {}) {
  const mask = o.mask ?? (() => true);
  add({
    id,
    name,
    category,
    size: { w, d, h },
    cells: grid(w, d, h, (x, _y, z) => mask(x, z)),
    studs: o.studs === false ? [] : face(w, d, h, mask),
    sockets: face(w, d, 0, mask),
    sideStuds: o.sideStuds,
    render: o.render ?? { kind: "cells" },
    tags: o.tags ?? [],
    note: o.note,
  });
}

/**
 * Sloped part. At rotation 0 the low side faces +z (south). `studRows` rows
 * at the back (z = 0..studRows-1) are full height and carry studs.
 */
function slope(
  id: string,
  name: string,
  w: number,
  d: number,
  h: number,
  o: { studRows?: number; studXs?: number[]; tags?: string[]; note?: string; category?: PartCategory; curved?: boolean } = {},
) {
  const rows = o.studRows ?? 1;
  const lip = h >= 3 ? 0.33 : 0.2;
  const surface = (zc: number) => {
    if (zc < rows) return h;
    const t = (zc - rows) / (d - rows);
    return o.curved ? lip + (h - lip) * Math.cos((t * Math.PI) / 2) : h - (h - lip) * t;
  };
  const profile: Array<[number, number]> = [[0, 0], [d, 0], [d, lip]];
  if (o.curved) {
    for (let i = 7; i >= 1; i--) {
      const t = i / 8;
      profile.push([rows + t * (d - rows), lip + (h - lip) * Math.cos((t * Math.PI) / 2)]);
    }
  }
  profile.push([rows, h], [0, h]);
  add({
    id,
    name,
    category: o.category ?? (o.curved ? "curved" : "slope"),
    size: { w, d, h },
    cells: grid(w, d, h, (_x, y, z) => y + 0.5 < surface(z + 0.5) || z < rows),
    studs: face(w, d, h, (x, z) => z < rows && (!o.studXs || o.studXs.includes(x))),
    sockets: face(w, d, 0),
    directional: true,
    render: { kind: "slope", profile },
    tags: o.tags ?? ["roof"],
    note: o.note,
  });
}

/** Curved/sloped part with no studs at all (curved slopes, cheese slopes). */
function smoothSlope(id: string, name: string, w: number, d: number, h: number, curved: boolean, tags: string[], note?: string) {
  const lip = 0.2;
  const surface = (zc: number) => {
    const t = zc / d;
    return curved ? lip + (h - lip) * Math.cos((t * Math.PI) / 2) : h - (h - lip) * t;
  };
  const profile: Array<[number, number]> = [[0, 0], [d, 0], [d, lip]];
  for (let i = 7; i >= 1; i--) {
    const t = i / 8;
    profile.push([t * d, curved ? lip + (h - lip) * Math.cos((t * Math.PI) / 2) : h - (h - lip) * t]);
  }
  profile.push([0, h]);
  add({
    id,
    name,
    category: curved ? "curved" : "slope",
    size: { w, d, h },
    cells: grid(w, d, h, (_x, y, z) => y + 0.5 < surface(z + 0.5) || (z === 0 && y === 0)),
    studs: [],
    sockets: face(w, d, 0),
    directional: true,
    render: { kind: "slope", profile },
    tags,
    note,
  });
}

/** Inverted slope: flat studded top, underside rises toward +z. Socket row at the back only. */
function invSlope(id: string, name: string, w: number, d: number, h: number, note?: string) {
  const lip = 0.33;
  const under = (zc: number) => (zc < 1 ? 0 : ((zc - 1) / (d - 1)) * (h - lip));
  add({
    id,
    name,
    category: "slope-inverted",
    size: { w, d, h },
    cells: grid(w, d, h, (_x, y, z) => z < 1 || y + 0.5 > under(z + 0.5)),
    studs: face(w, d, h),
    sockets: face(w, d, 0, (_x, z) => z < 1),
    directional: true,
    render: { kind: "slope", profile: [[0, 0], [1, 0], [d, h - lip], [d, h], [0, h]] },
    tags: ["roof", "overhang"],
    note,
  });
}

/** Ridge (double) slope: peak along x at the middle of the depth, no studs. */
function ridge(id: string, name: string, w: number, d: number, h: number, note?: string) {
  const lip = 0.33;
  const mid = d / 2;
  add({
    id,
    name,
    category: "slope-ridge",
    size: { w, d, h },
    cells: grid(w, d, h, (_x, y, z) => y < Math.max(1, h - Math.floor((Math.abs(z + 0.5 - mid) / mid) * h))),
    studs: [],
    sockets: face(w, d, 0),
    render: { kind: "slope", profile: [[0, 0], [d, 0], [d, lip], [mid, h], [0, lip]] },
    tags: ["roof", "ridge"],
    note,
  });
}

/** Arch: legs at both ends, opening underneath of `openH` plates. */
function arch(id: string, name: string, len: number, h: number, openH: number, note?: string) {
  add({
    id,
    name,
    category: "arch",
    size: { w: len, d: 1, h },
    cells: grid(len, 1, h, (x, y) => x === 0 || x === len - 1 || y >= openH),
    studs: face(len, 1, h),
    sockets: face(len, 1, 0, (x) => x === 0 || x === len - 1),
    render: { kind: "arch", openH },
    tags: ["arch", "wall", "opening"],
    note: note ?? `Spans an opening ${len - 2} studs wide and ${openH} plates tall. Legs stand on the two end studs.`,
  });
}

function round(id: string, name: string, w: number, h: number, o: { studs?: Vec3[]; sockets?: Vec3[]; render?: RenderShape; category?: PartCategory; tags?: string[]; note?: string; mask?: (x: number, z: number) => boolean } = {}) {
  const mask = o.mask ?? (() => true);
  add({
    id,
    name,
    category: o.category ?? "round",
    size: { w, d: w, h },
    cells: grid(w, w, h, (x, _y, z) => mask(x, z)),
    studs: o.studs ?? face(w, w, h, mask),
    sockets: o.sockets ?? face(w, w, 0, mask),
    render: o.render ?? { kind: "cylinder" },
    tags: o.tags ?? ["round"],
    note: o.note,
  });
}

/** Frame (window/door) providing a slot for a matching insert part. */
function frame(id: string, name: string, category: PartCategory, w: number, h: number, slot: string, tags: string[], note?: string) {
  add({
    id,
    name,
    category,
    size: { w, d: 1, h },
    cells: grid(w, 1, h),
    studs: face(w, 1, h, (x) => w < 4 || x === 1 || x === 2), // 1x4 frames have 2 centre studs
    sockets: face(w, 1, 0),
    slot,
    directional: true,
    render: { kind: "frame", door: category === "door-frame" },
    tags,
    note,
  });
}

function insert(id: string, name: string, category: PartCategory, w: number, h: number, slot: string, render: RenderShape, tags: string[], note?: string) {
  add({
    id,
    name,
    category,
    size: { w, d: 1, h },
    cells: grid(w, 1, h),
    studs: [],
    sockets: [],
    insert: slot,
    directional: true,
    render,
    tags,
    note,
  });
}

// ---------------------------------------------------------------- baseplates
for (const [id, n] of [["3867", 16], ["3811", 32]] as const) {
  add({
    id,
    name: `Baseplate ${n} x ${n}`,
    category: "baseplate",
    size: { w: n, d: n, h: 1 },
    cells: grid(n, n, 1),
    studs: face(n, n, 1),
    sockets: [],
    render: { kind: "cells" },
    tags: ["base"],
    note: "Placed automatically by set_base at y = -1 so its studs are at ground level y = 0.",
  });
}

// ---------------------------------------------------------------- bricks
const bricks: Array<[string, number, number]> = [
  ["3005", 1, 1], ["3004", 1, 2], ["3622", 1, 3], ["3010", 1, 4], ["3009", 1, 6], ["3008", 1, 8], ["6111", 1, 10], ["6112", 1, 12], ["2465", 1, 16],
  ["3003", 2, 2], ["3002", 2, 3], ["3001", 2, 4], ["2456", 2, 6], ["3007", 2, 8], ["3006", 2, 10],
];
for (const [id, a, b] of bricks) rect(id, `Brick ${a} x ${b}`, "brick", b, a, 3, { tags: ["wall", "basic"] });
rect("2357", "Brick 2 x 2 Corner", "brick", 2, 2, 3, { mask: (x, z) => !(x === 1 && z === 1), tags: ["wall", "corner"] });
rect("14716", "Brick 1 x 1 x 3", "brick", 1, 1, 9, { tags: ["wall", "pillar"] });
rect("22886", "Brick 1 x 2 x 3", "brick", 2, 1, 9, { tags: ["wall", "pillar"] });
rect("3245c", "Brick 1 x 2 x 2 with Inside Stud Holder", "brick", 2, 1, 6, { tags: ["wall"] });
rect("2453b", "Brick 1 x 1 x 5", "brick", 1, 1, 15, { tags: ["pillar", "column"] });
rect("2454a", "Brick 1 x 2 x 5", "brick", 2, 1, 15, { tags: ["pillar", "column"] });

// ---------------------------------------------------------------- plates
const plates: Array<[string, number, number]> = [
  ["3024", 1, 1], ["3023", 1, 2], ["3623", 1, 3], ["3710", 1, 4], ["3666", 1, 6], ["3460", 1, 8], ["4477", 1, 10], ["60479", 1, 12],
  ["3022", 2, 2], ["3021", 2, 3], ["3020", 2, 4], ["3795", 2, 6], ["3034", 2, 8], ["3832", 2, 10], ["2445", 2, 12],
  ["3031", 4, 4], ["3032", 4, 6], ["3035", 4, 8], ["3030", 4, 10], ["3029", 4, 12],
  ["3958", 6, 6], ["3036", 6, 8], ["3033", 6, 10], ["3028", 6, 12], ["41539", 8, 8],
];
for (const [id, a, b] of plates) rect(id, `Plate ${a} x ${b}`, "plate", b, a, 1, { tags: ["floor", "basic"] });
rect("2420", "Plate 2 x 2 Corner", "plate", 2, 2, 1, { mask: (x, z) => !(x === 1 && z === 1), tags: ["floor", "corner"] });

// ---------------------------------------------------------------- tiles (smooth tops)
const tiles: Array<[string, string, number, number]> = [
  ["3070b", "Tile 1 x 1 with Groove", 1, 1], ["3069b", "Tile 1 x 2 with Groove", 1, 2], ["63864", "Tile 1 x 3", 1, 3], ["2431", "Tile 1 x 4 with Groove", 1, 4],
  ["6636", "Tile 1 x 6 with Groove", 1, 6], ["4162", "Tile 1 x 8 with Groove", 1, 8], ["3068b", "Tile 2 x 2 with Groove", 2, 2], ["26603", "Tile 2 x 3", 2, 3],
  ["87079", "Tile 2 x 4 with Groove", 2, 4],
];
for (const [id, name, a, b] of tiles) rect(id, name, "tile", b, a, 1, { studs: false, tags: ["floor", "finish", "smooth"] });
rect("2412b", "Tile Special 1 x 2 Grille with Bottom Groove", "tile", 2, 1, 1, { studs: false, tags: ["detail", "vent", "vehicle"] });
rect("2432", "Tile Special 1 x 2 with Handle", "tile", 2, 1, 1, { studs: false, tags: ["detail", "vehicle"] });
round("98138", "Tile Round 1 x 1", 1, 1, { studs: [], category: "tile", tags: ["detail", "light", "smooth"] });
round("4150", "Tile Round 2 x 2 with Bottom Cross", 2, 1, { studs: [], category: "tile", tags: ["detail", "smooth"] });
round("14769", "Tile Round 2 x 2 with Bottom Stud Holder", 2, 1, { studs: [], sockets: [[1, 0, 1]], category: "tile", tags: ["detail", "smooth"], note: "Can sit on a single centred stud." });

// ---------------------------------------------------------------- slopes 45 / 33 / others
slope("3040b", "Brick Sloped 45° 2 x 1 with Bottom Pin", 1, 2, 3, { note: "45° roof slope, 1 wide." });
slope("3039", "Brick Sloped 45° 2 x 2", 2, 2, 3, { note: "45° roof slope, 2 wide." });
slope("3038", "Brick Sloped 45° 2 x 3", 3, 2, 3, { note: "45° roof slope, 3 wide." });
slope("3037", "Brick Sloped 45° 2 x 4", 4, 2, 3, { note: "45° roof slope, 4 wide." });
slope("4286", "Brick Sloped 33° 3 x 1", 1, 3, 3, { note: "33° roof slope, 3 deep." });
slope("3298", "Brick Sloped 33° 3 x 2", 2, 3, 3, { note: "33° roof slope, 3 deep." });
slope("4161", "Brick Sloped 33° 3 x 3", 3, 3, 3, { note: "33° roof slope, 3 deep." });
slope("3297", "Brick Sloped 33° 3 x 4", 4, 3, 3, { note: "33° roof slope, 3 deep." });
slope("3939", "Brick Sloped 33° 3 x 6", 6, 3, 3, { studXs: [0, 5], note: "33° roof slope, 3 deep, 6 wide; studs only at the two ends." });
slope("30363", "Brick Sloped 18° 4 x 2", 2, 4, 3, { note: "Shallow 18° slope, 4 deep.", tags: ["roof", "vehicle", "wing"] });
slope("4460b", "Brick Sloped 75° 2 x 1 x 3 with Hollow Stud", 1, 2, 9, { note: "Steep 75° slope, 3 bricks tall (spires, steep roofs).", tags: ["roof", "spire", "tower"] });
smoothSlope("54200", "Brick Sloped 30° 1 x 1 x 2/3 (Cheese Slope)", 1, 1, 2, false, ["detail", "roof", "vehicle"], "Small 1x1 cheese slope, no studs.");
smoothSlope("85984", "Brick Sloped 30° 1 x 2 x 2/3", 2, 1, 2, false, ["detail", "roof", "vehicle"], "1x2 cheese slope, no studs.");
add({
  id: "2437",
  name: "Windscreen 3 x 4 x 1 1/3 with 2 Studs on Top",
  category: "slope",
  size: { w: 4, d: 3, h: 4 },
  cells: grid(4, 3, 4, (_x, y, z) => z === 0 || y < 4 - z * 1.4),
  studs: [[0.5, 4, 1.5], [3.5, 4, 1.5]],
  sockets: face(4, 3, 0, (x, z) => z === 0 || x === 0 || x === 3),
  directional: true,
  render: { kind: "slope", profile: [[0, 0], [3, 0], [3, 0.3], [1, 4], [0, 4]] },
  tags: ["vehicle", "cockpit", "glass", "space"],
  note: "Cockpit windscreen; use a transparent color.",
});

// ridge (double) slopes, corners and inverted slopes
ridge("3043", "Brick Sloped 45° 2 x 2 Double", 2, 2, 3, "Roof ridge piece for a 45° roof, 2 long.");
ridge("3044c", "Brick Sloped 45° 2 x 1 Double with Inside Stud Holder", 1, 2, 3, "Roof ridge piece for a 45° roof, 1 long.");
ridge("3300", "Brick Sloped 33° 2 x 2 Double", 2, 2, 3, "Ridge piece, 2 long.");
ridge("3299", "Brick Sloped 33° 2 x 4 Double", 4, 2, 3, "Ridge piece, 4 long.");
ridge("3048c", "Brick Sloped 45° 2 x 1 Triple with Ovoid Bottom Pin", 1, 2, 3, "Ridge end cap for hip roofs.");
add({
  id: "22388",
  name: "Brick Sloped 45° 1 x 1 x 2/3 Quadruple Convex [Pyramid]",
  category: "slope-ridge",
  size: { w: 1, d: 1, h: 2 },
  cells: [[0, 0, 0]],
  studs: [],
  sockets: [[0.5, 0, 0.5]],
  render: { kind: "cone", topRadius: 0 },
  tags: ["detail", "roof", "spire"],
  note: "Tiny pyramid cap.",
});
add({
  id: "3045",
  name: "Brick Sloped 45° 2 x 2 Double Convex",
  category: "slope-corner",
  size: { w: 2, d: 2, h: 3 },
  cells: grid(2, 2, 3, (x, y, z) => (x === 0 && z === 0) || y === 0),
  studs: [[0.5, 3, 0.5]],
  sockets: face(2, 2, 0),
  directional: true,
  render: { kind: "cells" },
  tags: ["roof", "hip", "corner"],
  note: "Outside corner of a hip roof. At rotation 0 the low sides face south (+z) and east (+x).",
});
add({
  id: "3046a",
  name: "Brick Sloped 45° 2 x 2 Double Concave",
  category: "slope-corner",
  size: { w: 2, d: 2, h: 3 },
  cells: grid(2, 2, 3, (x, y, z) => !(x === 1 && z === 1) || y === 0),
  studs: face(2, 2, 3, (x, z) => !(x === 1 && z === 1)),
  sockets: face(2, 2, 0),
  directional: true,
  render: { kind: "cells" },
  tags: ["roof", "valley", "corner"],
  note: "Inside corner of a roof. At rotation 0 the low corner is south-east.",
});
invSlope("3665", "Brick Sloped Inverted 45° 2 x 1", 1, 2, 3, "Inverted slope: overhangs, eaves, hull undersides.");
invSlope("3660", "Brick Sloped Inverted 45° 2 x 2 [Ovoid Bottom Pin, Bar-sized Stud Holes]", 2, 2, 3);
invSlope("3747b", "Brick Sloped Inverted 33° 3 x 2, Connections between Studs, Ovoid Bottom Pin", 2, 3, 3);

// curved slopes (no studs on the curve)
smoothSlope("11477", "Brick Curved 2 x 1 No Studs [1/2 Bow]", 1, 2, 2, true, ["vehicle", "curve", "smooth"]);
smoothSlope("15068", "Brick Curved 2 x 2 x 2/3", 2, 2, 2, true, ["vehicle", "curve", "smooth"]);
smoothSlope("50950", "Brick Curved 3 x 1 No Studs", 1, 3, 3, true, ["vehicle", "curve", "smooth"]);
smoothSlope("61678", "Brick Curved 4 x 1 No Studs [Stud Holder with Asymmetric Ridges]", 1, 4, 3, true, ["vehicle", "curve", "smooth"]);
smoothSlope("6091", "Brick Curved 1 x 2 x 1 1/3 with Curved Top", 1, 2, 4, true, ["vehicle", "curve", "detail"], "One stud on the low end.");
drafts[drafts.length - 1].studs = [[0.5, 2, 1.5]];
smoothSlope("6191", "Brick Curved 1 x 4 x 1 1/3 No Studs, Lowered Inside Support", 1, 4, 4, true, ["vehicle", "curve", "arch-top"]);
slope("30165", "Brick Curved 2 x 2, Two Top Studs", 2, 2, 3, { curved: true, tags: ["vehicle", "curve", "roof"] });
add({
  id: "93273",
  name: "Brick Curved 4 x 1 Double, No Studs",
  category: "curved",
  size: { w: 1, d: 4, h: 2 },
  cells: grid(1, 4, 2, (_x, y, z) => y === 0 || z === 1 || z === 2),
  studs: [],
  sockets: face(1, 4, 0),
  render: { kind: "slope", profile: [[0, 0], [4, 0], [4, 0.2], [3.4, 1.4], [2.6, 2], [1.4, 2], [0.6, 1.4], [0, 0.2]] },
  tags: ["vehicle", "curve", "smooth", "roof"],
});

// ---------------------------------------------------------------- arches
arch("4490", "Brick Arch 1 x 3", 3, 3, 2);
arch("3659", "Brick Arch 1 x 4", 4, 3, 2);
arch("3455", "Brick Arch 1 x 6", 6, 3, 2);
arch("6182", "Brick Arch 1 x 4 x 2", 4, 6, 4);
arch("3307", "Brick Arch 1 x 6 x 2 - Thick Top with Reinforced Underside", 6, 6, 4);
arch("3308", "Brick Arch 1 x 8 x 2", 8, 6, 4);
arch("2339", "Brick Arch 1 x 5 x 4 [Continuous Bow]", 5, 12, 9);

// ---------------------------------------------------------------- round bricks, plates, cones, domes
round("3062b", "Brick Round 1 x 1 Open Stud", 1, 3, { tags: ["round", "column", "detail"] });
round("6141", "Plate Round 1 x 1 with Solid Stud", 1, 1, { tags: ["round", "detail", "light"] });
round("4589", "Cone 1 x 1 [No Top Groove]", 1, 3, { category: "cone", render: { kind: "cone", topRadius: 0.4 }, tags: ["detail", "spire", "light"] });
round("3941", "Brick Round 2 x 2 with Axle Hole", 2, 3, { tags: ["round", "column", "tower"] });
round("4032a", "Plate Round 2 x 2 with Axle Hole Type 1 (+ Opening)", 2, 1, { tags: ["round", "detail"] });
round("87081", "Brick Round 4 x 4 Centre Hole", 4, 3, { mask: (x, z) => !((x === 0 || x === 3) && (z === 0 || z === 3)), tags: ["round", "tower"] });
round("3942c", "Cone 2 x 2 x 2, Open Stud", 2, 6, { category: "cone", studs: [[1, 6, 1]], render: { kind: "cone", topRadius: 0.25 }, tags: ["roof", "tower", "spire", "rocket"] });
round("3943b", "Cone 4 x 4 x 2, Axle Hole [Plain]", 4, 6, {
  category: "cone",
  mask: (x, z) => !((x === 0 || x === 3) && (z === 0 || z === 3)),
  studs: [[1.5, 6, 1.5], [2.5, 6, 1.5], [1.5, 6, 2.5], [2.5, 6, 2.5]],
  render: { kind: "cone", topRadius: 0.5 },
  tags: ["roof", "tower", "rocket"],
});
round("30367c", "Brick Round 2 x 2 Dome Top, Hollow Stud", 2, 3, { studs: [[1, 3, 1]], render: { kind: "dome" }, tags: ["round", "dome", "tower", "space"] });
round("4740", "Dish 2 x 2 Inverted [Radar]", 2, 1, { studs: [[1, 1, 1]], sockets: [[1, 0, 1]], render: { kind: "dome" }, tags: ["detail", "space", "dish"] });
add({
  id: "85080",
  name: "Brick Round Corner 2 x 2 Macaroni with Stud Notch and Reinforced Underside [New Style]",
  category: "round",
  size: { w: 2, d: 2, h: 3 },
  cells: grid(2, 2, 3, (x, _y, z) => !(x === 0 && z === 1)),
  studs: [[0.5, 3, 0.5], [1.5, 3, 1.5]],
  sockets: [[0.5, 0, 0.5], [1.5, 0, 1.5]],
  render: { kind: "cells" },
  note: "Quarter-circle corner; studs at the two ends of the curve.",
  tags: ["round", "wall", "corner", "tower"],
});

// ---------------------------------------------------------------- windows and doors
frame("60592", "Window 1 x 2 x 2 Flat Front", "window", 2, 6, "win-1x2x2", ["window", "wall"], "Small window, 2 bricks tall. Add glass 60601.");
insert("60601", "Glass for Window 1 x 2 x 2 Flat", "glass", 2, 6, "win-1x2x2", { kind: "glass" }, ["window", "glass"]);
frame("60593", "Window 1 x 2 x 3 Flat Front", "window", 2, 9, "win-1x2x3", ["window", "wall"], "Tall window, 3 bricks tall. Add glass 60602.");
insert("60602", "Glass for Window 1 x 2 x 3 Flat Front", "glass", 2, 9, "win-1x2x3", { kind: "glass" }, ["window", "glass"]);
frame("60594", "Window 1 x 4 x 3 without Shutter Tabs", "window", 4, 9, "win-1x4x3", ["window", "wall"], "Wide window, 3 bricks tall. Add glass 60603.");
insert("60603", "Glass for Window 1 x 4 x 3 [Opening]", "glass", 4, 9, "win-1x4x3", { kind: "glass" }, ["window", "glass"]);
frame("60596", "Door Frame 1 x 4 x 6 Type 2", "door-frame", 4, 18, "door-1x4x6", ["door", "wall"], "Door frame, 6 bricks tall. Add door 60623.");
insert("60623", "Door 1 x 4 x 6 with 4 Panes and Stud Handle", "door", 4, 18, "door-1x4x6", { kind: "door" }, ["door"]);

// panels (thin walls with a floor lip)
rect("4865b", "Panel 1 x 2 x 1 [Rounded Corners]", "panel", 2, 1, 3, { studs: false, tags: ["wall", "panel", "vehicle"], note: "No studs on top." });
rect("4864b", "Panel 1 x 2 x 2 [Hollow Studs]", "panel", 2, 1, 6, { tags: ["wall", "panel"] });
rect("4215b", "Panel 1 x 4 x 3 [Hollow Studs]", "panel", 4, 1, 9, { tags: ["wall", "panel", "garage"] });

// fences
rect("3633", "Fence Lattice 1 x 4 x 1", "fence", 4, 1, 3, { studs: false, tags: ["fence", "garden", "railing"] });
rect("3185", "Fence Lattice 1 x 4 x 2", "fence", 4, 1, 6, { studs: false, tags: ["fence", "garden", "railing"] });
add({
  id: "30055",
  name: "Fence Spindled 1 x 4 x 2 [2 Top Studs]",
  category: "fence",
  size: { w: 4, d: 1, h: 6 },
  cells: grid(4, 1, 6),
  studs: [[0.5, 6, 0.5], [3.5, 6, 0.5]],
  sockets: face(4, 1, 0),
  render: { kind: "cells" },
  tags: ["fence", "garden", "railing", "balcony"],
});

// ---------------------------------------------------------------- wedge plates
/** Wing-shaped wedge plate: one full row of studs along z, the other column tapers. */
function wedge(id: string, name: string, len: number, studCol: 0 | 1, note: string) {
  const other = 1 - studCol;
  add({
    id,
    name,
    category: "wedge",
    size: { w: 2, d: len, h: 1 },
    cells: grid(2, len, 1, (x, _y, z) => x === studCol || z < len - 1),
    studs: face(2, len, 1, (x) => x === studCol),
    sockets: face(2, len, 0, (x, z) => x === studCol || (x === other && z < len - 1)),
    render: { kind: "cells" },
    tags: ["wing", "vehicle", "space"],
    note,
  });
}
wedge("41769", "Wedge Plate 4 x 2 Right", 4, 1, "Wing plate; studs along the east column, tapers on the west side.");
wedge("41770", "Wedge Plate 4 x 2 Left", 4, 0, "Wing plate; studs along the west column, tapers on the east side.");
wedge("43722", "Wedge Plate 3 x 2 Right", 3, 1, "Wing plate; studs along the east column.");
wedge("43723", "Wedge Plate 3 x 2 Left", 3, 0, "Wing plate; studs along the west column.");
rect("2450", "Wedge Plate 3 x 3 Cut Corner", "wedge", 3, 3, 1, { mask: (x, z) => x + z < 3, tags: ["wing", "corner", "vehicle"] });
rect("26601", "Wedge Plate 2 x 2 Cut Corner", "wedge", 2, 2, 1, { mask: (x, z) => !(x === 1 && z === 1), tags: ["corner", "vehicle"] });

// ---------------------------------------------------------------- brackets (side studs stored, not yet connected)
rect("99781", "Bracket 1 x 2 - 1 x 2", "bracket", 2, 1, 1, { sideStuds: [[0.5, 3, 1], [1.5, 3, 1]], tags: ["bracket", "snot"], note: "Side studs are not connected yet: only use it on top-stud connections." });
rect("99780", "Bracket 1 x 2 - 1 x 2 Inverted", "bracket", 2, 1, 1, { sideStuds: [[0.5, -2, 1], [1.5, -2, 1]], tags: ["bracket", "snot"], note: "Side studs are not connected yet: only use it on top-stud connections." });
rect("44728", "Bracket 1 x 2 - 2 x 2", "bracket", 2, 1, 1, { sideStuds: [[0.5, 3, 1], [1.5, 3, 1], [0.5, 8, 1], [1.5, 8, 1]], tags: ["bracket", "snot"], note: "Side studs are not connected yet: only use it on top-stud connections." });

// ---------------------------------------------------------------- special bricks and plates
rect("4070", "Brick Special 1 x 1 with Headlight", "special", 1, 1, 3, { sideStuds: [[0.5, 1.5, 1]], tags: ["detail", "light", "vehicle"] });
rect("87087", "Brick Special 1 x 1 with Stud on 1 Side", "special", 1, 1, 3, { sideStuds: [[0.5, 1.5, 1]], tags: ["detail", "snot"] });
rect("98283", "Brick Special 1 x 2 with Masonry Brick Profile", "special", 2, 1, 3, { tags: ["wall", "texture", "castle"] });
rect("15533", "Brick Special 1 x 4 with Masonry Brick Profile", "special", 4, 1, 3, { tags: ["wall", "texture", "castle"] });
rect("30136", "Brick Special 1 x 2 Palisade [aka Log]", "special", 2, 1, 3, { tags: ["wall", "texture", "cabin", "log"] });
rect("2877", "Brick Special 1 x 2 with Grille", "special", 2, 1, 3, { tags: ["wall", "texture", "vent"] });
rect("4216", "Brick Special 1 x 2 with Groove", "special", 2, 1, 3, { tags: ["wall", "texture"] });
rect("2653", "Brick Special 1 x 4 with Groove", "special", 4, 1, 3, { tags: ["wall", "texture"] });
add({
  id: "3794b",
  name: "Plate Special 1 x 2 with 1 Stud with Groove (Jumper)",
  category: "special",
  size: { w: 2, d: 1, h: 1 },
  cells: grid(2, 1, 1),
  studs: [[1, 1, 0.5]],
  sockets: face(2, 1, 0),
  render: { kind: "cells" },
  tags: ["detail", "offset", "jumper"],
  note: "Centred single stud: lets the next part sit half a stud over.",
});
add({
  id: "15573",
  name: "Plate Special 1 x 2 with 1 Stud with Groove and Inside Stud Holder (Jumper)",
  category: "special",
  size: { w: 2, d: 1, h: 1 },
  cells: grid(2, 1, 1),
  studs: [[1, 1, 0.5]],
  sockets: [...face(2, 1, 0), [1, 0, 0.5]],
  render: { kind: "cells" },
  tags: ["detail", "offset", "jumper"],
  note: "Centred single stud; can also be placed on a centred stud.",
});
add({
  id: "3957a",
  name: "Antenna 1 x 4 with Rounded Top",
  category: "special",
  size: { w: 1, d: 1, h: 12 },
  cells: grid(1, 1, 12),
  studs: [],
  sockets: [[0.5, 0, 0.5]],
  render: { kind: "bar" },
  tags: ["detail", "antenna", "flagpole", "space"],
});

// ---------------------------------------------------------------- plants
round("6064", "Plant, Bush 2 x 2 x 4", 2, 12, { studs: [], render: { kind: "plant", style: "bush" }, category: "plant", tags: ["garden", "plant", "landscape"] });
add({
  id: "3471",
  name: "Plant, Pine Tree, Large, 4 x 4 x 6 2/3",
  category: "plant",
  size: { w: 4, d: 4, h: 20 },
  cells: grid(4, 4, 20, (x, y, z) => y >= 2 || ((x === 1 || x === 2) && (z === 1 || z === 2))),
  studs: [],
  sockets: face(4, 4, 0, (x, z) => (x === 1 || x === 2) && (z === 1 || z === 2)),
  render: { kind: "plant", style: "pine" },
  tags: ["garden", "plant", "tree", "landscape"],
  note: "Large pine tree; needs a 4x4 clear area.",
});
round("33291", "Plant, Flower, Plate Round 1 x 1 with 4 Petals", 1, 1, { render: { kind: "plant", style: "flower" }, category: "plant", tags: ["garden", "plant", "flower", "detail"] });

// ---------------------------------------------------------------- pricing (estimates)

/**
 * Rough per-piece USD estimates by category and size. They stand in for the
 * BrickLink price guide until that integration exists, and are labelled
 * "estimate" everywhere they are shown.
 */
export function estimatePrice(d: Draft): number {
  const studs = Math.max(1, d.size.w * d.size.d);
  const bricksTall = d.size.h / 3;
  switch (d.category) {
    case "baseplate":
      return d.size.w >= 32 ? 9.5 : 4.0;
    case "brick":
    case "special":
      return round2(0.04 + 0.012 * studs * Math.max(1, bricksTall));
    case "plate":
    case "wedge":
    case "bracket":
      return round2(0.02 + 0.007 * studs);
    case "tile":
      return round2(0.03 + 0.012 * studs);
    case "slope":
    case "slope-inverted":
    case "slope-ridge":
    case "slope-corner":
    case "curved":
      return round2(0.06 + 0.02 * studs);
    case "arch":
      return round2(0.1 + 0.02 * studs * Math.max(1, bricksTall));
    case "round":
    case "cone":
      return round2(0.05 + 0.02 * studs);
    case "window":
      return round2(0.2 + 0.03 * studs * bricksTall);
    case "glass":
      return round2(0.1 + 0.02 * studs * bricksTall);
    case "door-frame":
      return 0.6;
    case "door":
      return 0.5;
    case "panel":
      return round2(0.08 + 0.02 * studs * bricksTall);
    case "fence":
      return round2(0.1 + 0.02 * studs);
    case "plant":
      return d.size.h > 12 ? 0.8 : 0.15;
    default:
      return 0.1;
  }
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function partDrafts(): Draft[] {
  return drafts;
}

export type { Draft };
