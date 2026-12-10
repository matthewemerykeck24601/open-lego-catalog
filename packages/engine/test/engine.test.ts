import { describe, expect, it } from "vitest";
import { PARTS, getPart } from "@imagidraft/parts";
import {
  Model,
  buildRoof,
  buildRoom,
  buildTower,
  buildWall,
  checkCollisions,
  checkConnections,
  checkSeams,
  checkStability,
  fillBox,
  generateInstructions,
  mergeFlatParts,
  packLine,
  lineParts,
  paintLayers,
  rotateXZ,
  unrotateXZ,
  runChecks,
  toDesignFile,
  fromDesignFile,
  toLDraw,
  toBrickLinkXml,
  worldCells,
  worldStuds,
} from "@imagidraft/engine";

function base(m: Model, n: 16 | 32 = 16) {
  const r = m.add({ part: n === 16 ? "3867" : "3811", color: "Green", x: 0, y: -1, z: 0 });
  expect(r.ok).toBe(true);
}

describe("parts library", () => {
  it("has ~150 parts with unique ids and sane geometry", () => {
    expect(PARTS.length).toBeGreaterThanOrEqual(150);
    expect(new Set(PARTS.map((p) => p.id)).size).toBe(PARTS.length);
    for (const p of PARTS) {
      for (const [x, y, z] of p.cells) {
        expect(x >= 0 && x < p.size.w && z >= 0 && z < p.size.d && y >= 0 && y < p.size.h, `${p.id} cell ${x},${y},${z}`).toBe(true);
      }
      for (const [x, , z] of [...p.studs, ...p.sockets]) expect(x >= 0 && x <= p.size.w && z >= 0 && z <= p.size.d, `${p.id} connector`).toBe(true);
      expect(p.priceUsd).toBeGreaterThan(0);
    }
  });
  it("pairs every frame with an insert", () => {
    for (const f of PARTS.filter((p) => p.slot)) expect(PARTS.some((p) => p.insert === f.slot), f.id).toBe(true);
  });
});

describe("rotation", () => {
  it("rotate/unrotate round-trips", () => {
    for (const rot of [0, 90, 180, 270] as const) {
      const [qx, qz] = rotateXZ(0.5, 1.5, 4, 2, rot);
      expect(unrotateXZ(qx, qz, 4, 2, rot)).toEqual([0.5, 1.5]);
    }
  });
  it("keeps a rotated 2x4 inside its swapped footprint", () => {
    const def = getPart("3001");
    const cells = worldCells({ uid: "a", part: "3001", color: 4, x: 10, y: 0, z: 10, rot: 90 }, def);
    const xs = cells.map((c) => c[0]);
    const zs = cells.map((c) => c[2]);
    expect(Math.min(...xs)).toBe(10);
    expect(Math.max(...xs)).toBe(11);
    expect(Math.min(...zs)).toBe(10);
    expect(Math.max(...zs)).toBe(13);
  });
  it("slope studs face away from the low side", () => {
    const def = getPart("3039");
    // rot 0: low side south (+z), studs on the north row
    const s0 = worldStuds({ uid: "a", part: "3039", color: 4, x: 0, y: 0, z: 0, rot: 0 }, def);
    expect(s0.every((s) => s[2] === 0.5)).toBe(true);
    // rot 180: low side north, studs on the south row
    const s180 = worldStuds({ uid: "a", part: "3039", color: 4, x: 0, y: 0, z: 0, rot: 180 }, def);
    expect(s180.every((s) => s[2] === 1.5)).toBe(true);
  });
});

describe("collisions", () => {
  it("rejects overlapping parts and allows stacking", () => {
    const m = new Model();
    expect(m.add({ part: "3001", color: "Red", x: 0, y: 0, z: 0 }).ok).toBe(true);
    const clash = m.add({ part: "3003", color: "Red", x: 2, y: 1, z: 0 });
    expect(clash.ok).toBe(false);
    expect(m.add({ part: "3003", color: "Red", x: 2, y: 3, z: 0 }).ok).toBe(true);
    expect(checkCollisions(m)).toHaveLength(0);
  });
  it("finds collisions in forced placements", () => {
    const m = new Model();
    m.add({ part: "3001", color: "Red", x: 0, y: 0, z: 0 });
    m.add({ part: "3001", color: "Blue", x: 1, y: 2, z: 1, rot: 90 }, { allowCollision: true });
    expect(checkCollisions(m)).toHaveLength(1);
  });
  it("lets glass share its frame's cells but not a brick's", () => {
    const m = new Model();
    expect(m.add({ part: "60592", color: "White", x: 0, y: 0, z: 0 }).ok).toBe(true);
    expect(m.add({ part: "60601", color: "Trans-Clear", x: 0, y: 0, z: 0 }).ok).toBe(true);
    expect(m.add({ part: "60601", color: "Trans-Clear", x: 0, y: 0, z: 0 }).ok).toBe(false);
    expect(m.add({ part: "3004", color: "Red", x: 0, y: 2, z: 0 }).ok).toBe(false);
  });
  it("lets an arch span over a brick under its opening only below the opening height", () => {
    const m = new Model();
    expect(m.add({ part: "3659", color: "Red", x: 0, y: 0, z: 0 }).ok).toBe(true);
    // a 1x2 plate fits under the 1x4 arch's 2-plate opening
    expect(m.add({ part: "3023", color: "Red", x: 1, y: 0, z: 0 }).ok).toBe(true);
    expect(m.add({ part: "3023", color: "Red", x: 1, y: 1, z: 0 }).ok).toBe(true);
    expect(m.add({ part: "3023", color: "Red", x: 1, y: 2, z: 0 }).ok).toBe(false);
  });
  it("handles half-stud offsets from a jumper", () => {
    const m = new Model();
    m.add({ part: "3794b", color: "Red", x: 0, y: 0, z: 0 });
    const r = m.add({ part: "3005", color: "Red", x: 0.5, y: 1, z: 0 });
    expect(r.ok).toBe(true);
    expect(m.links(r.ok ? r.uid : "").size).toBe(1);
  });
});

describe("connectivity", () => {
  it("joins stacked bricks by their studs", () => {
    const m = new Model();
    const a = m.add({ part: "3001", color: "Red", x: 0, y: 0, z: 0 });
    const b = m.add({ part: "3001", color: "Red", x: 2, y: 3, z: 0 });
    if (!a.ok || !b.ok) throw new Error();
    expect(m.links(b.uid).get(a.uid)).toBe(4);
  });
  it("reports floating and loose parts", () => {
    const m = new Model();
    base(m);
    m.add({ part: "3001", color: "Red", x: 0, y: 0, z: 0 });
    m.add({ part: "3001", color: "Red", x: 5, y: 6, z: 5 }); // in the air
    const issues = checkConnections(m);
    expect(issues.some((i) => i.code === "loose")).toBe(true);
    m.add({ part: "3001", color: "Red", x: 5, y: 9, z: 5 }); // stacked on the floating one
    const issues2 = checkConnections(m);
    expect(issues2.some((i) => i.code === "floating" && i.parts!.length === 2)).toBe(true);
  });
  it("does not connect a tile's top", () => {
    const m = new Model();
    base(m);
    m.add({ part: "3069b", color: "Red", x: 0, y: 0, z: 0 });
    m.add({ part: "3004", color: "Red", x: 0, y: 1, z: 0 });
    expect(checkConnections(m).some((i) => i.code === "loose")).toBe(true);
  });
  it("needs glass to sit in a frame", () => {
    const m = new Model();
    base(m);
    m.add({ part: "60601", color: "Trans-Clear", x: 0, y: 0, z: 0 });
    expect(checkConnections(m).some((i) => i.code === "insert-without-frame")).toBe(true);
  });
});

describe("stability", () => {
  it("warns about a single-stud joint and a hinge carrying parts", () => {
    const m = new Model();
    base(m);
    m.add({ part: "3005", color: "Red", x: 0, y: 0, z: 0 });
    m.add({ part: "3001", color: "Red", x: 0, y: 3, z: 0 }); // 2x4 held by one 1x1
    m.add({ part: "3001", color: "Red", x: 0, y: 6, z: 0 });
    m.add({ part: "3001", color: "Red", x: 0, y: 9, z: 0 });
    m.add({ part: "3005", color: "Red", x: 8, y: 0, z: 8 });
    m.add({ part: "3010", color: "Red", x: 8, y: 3, z: 8 }); // lone 1x4 on one stud
    const w = checkStability(m);
    expect(w.some((i) => i.code === "weak-joint")).toBe(true);
    expect(w.some((i) => i.code === "single-stud-hinge")).toBe(true);
  });
  it("warns when a free-standing model would tip", () => {
    const m = new Model();
    m.add({ part: "3005", color: "Red", x: 0, y: 0, z: 0 });
    m.add({ part: "3460", color: "Red", x: 0, y: 3, z: 0 }); // 1x8 plate cantilevered
    m.add({ part: "3007", color: "Red", x: 2, y: 4, z: 0 });
    expect(checkStability(m).some((i) => i.code === "tipping")).toBe(true);
  });
  it("flags seams that line up across courses", () => {
    const m = new Model();
    for (let c = 0; c < 3; c++) {
      m.add({ part: "3010", color: "Red", x: 0, y: 3 * c, z: 0 });
      m.add({ part: "3010", color: "Red", x: 4, y: 3 * c, z: 0 });
    }
    expect(checkSeams(m).length).toBeGreaterThan(0);
  });
});

describe("macros", () => {
  it("packs a running bond with offset seams", () => {
    const L = lineParts("brick");
    expect(packLine(10, 0, L)).toEqual([4, 4, 2]);
    expect(packLine(10, 1, L)).toEqual([2, 4, 4]);
  });
  it("builds a room with interlocked corners, a door and windows, then a gable roof", () => {
    const m = new Model();
    base(m);
    const r = buildRoom(m, {
      x0: 2,
      z0: 2,
      x1: 13,
      z1: 11,
      courses: 6,
      color: "White",
      openings: { south: [{ kind: "door", at: 4 }], east: [{ kind: "window", at: 3 }], north: [{ kind: "wide-window", at: 4 }] },
    });
    expect(r.skipped).toEqual([]);
    const roof = buildRoof(m, { type: "gable", x0: 1, z0: 1, x1: 14, z1: 12, y: 18, color: "Red", gableColor: "White" });
    expect(roof.skipped).toEqual([]);
    const rep = runChecks(m);
    expect(rep.errors).toEqual([]);
    expect(rep.warnings.filter((w) => w.code === "aligned-seams")).toEqual([]);
    const ids = new Set(m.list().map((p) => p.part));
    for (const id of ["60596", "60623", "60592", "60601", "60594", "60603", "3037", "3043"]) expect(ids.has(id), id).toBe(true);
  });
  it("caps the ridge with plates and tiles when no ridge piece exists in the color", () => {
    const m = new Model();
    base(m);
    buildRoom(m, { x0: 2, z0: 2, x1: 9, z1: 7, courses: 3, color: "White" });
    const r = buildRoof(m, { type: "gable", x0: 2, z0: 2, x1: 9, z1: 7, y: 9, color: "Dark Red" });
    expect(r.notes.join(" ")).toContain("capped the ridge");
    const rep = runChecks(m);
    expect(rep.errors).toEqual([]);
    expect(rep.warnings.filter((w) => w.code === "color-not-made")).toEqual([]);
  });
  it("builds a straight wall with a gap and a lintel", () => {
    const m = new Model();
    base(m, 32);
    const r = buildWall(m, { from: [2, 5], to: [17, 5], courses: 5, color: "Red", openings: [{ kind: "gap", at: 4, width: 6, height: 3 }] });
    expect(r.skipped).toEqual([]);
    expect(m.inBox([6, 0, 5], [12, 9, 6])).toEqual([]);
    expect(runChecks(m).errors).toEqual([]);
  });
  it("builds an arch opening", () => {
    const m = new Model();
    base(m, 32);
    const r = buildWall(m, { from: [0, 3], to: [11, 3], courses: 5, color: "Light Bluish Gray", openings: [{ kind: "arch", at: 3, part: "3307", height: 1 }] });
    expect(r.skipped).toEqual([]);
    expect(m.list().some((p) => p.part === "3307")).toBe(true);
    expect(runChecks(m).errors).toEqual([]);
  });
  it("builds a hip roof on a room", () => {
    const m = new Model();
    base(m);
    buildRoom(m, { x0: 2, z0: 2, x1: 11, z1: 9, courses: 3, color: "Tan" });
    const r = buildRoof(m, { type: "hip", x0: 2, z0: 2, x1: 11, z1: 9, y: 9, color: "Dark Bluish Gray" });
    expect(r.skipped).toEqual([]);
    expect(runChecks(m).errors).toEqual([]);
  });
  it("builds round towers", () => {
    for (const radius of [1, 2, 4]) {
      const m = new Model();
      base(m, 32);
      const r = buildTower(m, { x: 4, z: 4, radius, courses: 5, color: "Light Bluish Gray", cap: "cone", capColor: "Dark Blue" });
      expect(r.skipped, `radius ${radius}`).toEqual([]);
      expect(runChecks(m).errors, `radius ${radius}`).toEqual([]);
    }
  });
  it("paints layers into bricks and plates", () => {
    const m = new Model();
    const r = paintLayers(m, {
      x: 0,
      z: 0,
      y: 0,
      palette: { w: "White", b: "Black" },
      layers: [
        { kind: "plate", rows: ["wwwwww", "wwwwww"] },
        { rows: ["wwbbww", "wwbbww"] },
        { kind: "plate", rows: [".wwww.", ".wwww."] },
      ],
    });
    expect(r.skipped).toEqual([]);
    expect(runChecks(m).errors).toEqual([]);
  });
});

describe("outputs", () => {
  it("orders steps so each part attaches to something built", () => {
    const m = new Model();
    base(m);
    buildRoom(m, { x0: 0, z0: 0, x1: 7, z1: 7, courses: 3, color: "Yellow" });
    fillBox(m, { x0: 0, z0: 0, x1: 7, z1: 7, y: 9, height: 1, color: "Red", kind: "plate" });
    const ins = generateInstructions(m);
    expect(ins.unplaced).toEqual([]);
    const seen = new Set(m.list().filter((p) => p.part === "3867").map((p) => p.uid));
    for (const st of ins.steps)
      for (const uid of st.parts) {
        const links = m.links(uid);
        expect([...links.keys()].some((o) => seen.has(o)), uid).toBe(true);
        seen.add(uid);
      }
  });
  it("merges plates without breaking anything", () => {
    const m = new Model();
    base(m);
    for (let x = 0; x < 8; x++) m.add({ part: "3024", color: "Red", x, y: 0, z: 0 });
    const merged = mergeFlatParts(m);
    expect(merged.size).toBeLessThan(m.size);
    expect(runChecks(merged).errors).toEqual([]);
  });
  it("applies the measured LDraw frame (slopes face -z in LDraw)", () => {
    const m = new Model();
    m.add({ part: "3039", color: "Red", x: 0, y: 0, z: 0 });
    const line = toLDraw(m).split("\n").find((l) => l.startsWith("1 "))!;
    // rotation 0 in ImagiDraft is 180 degrees in LDraw, and the origin is on the stud row
    expect(line).toContain("-1 0 0 0 1 0 0 0 -1 3039.dat");
    const [, , x, y, z] = line.split(" ").map(Number);
    expect([x, y, z]).toEqual([20, -24, 10]);
  });
  it("round-trips the design file and writes LDraw and BrickLink lists", () => {
    const m = new Model();
    m.meta.title = "Test hut";
    base(m);
    buildRoom(m, { x0: 0, z0: 0, x1: 5, z1: 5, courses: 2, color: "Tan" });
    const f = toDesignFile(m, { id: "t", createdAt: "2026-01-01T00:00:00Z" });
    expect(f.parts.length).toBe(m.size);
    expect(f.steps.flatMap((s) => s.parts).length).toBe(m.size - 1);
    const back = fromDesignFile(JSON.parse(JSON.stringify(f)));
    expect(back.size).toBe(m.size);
    expect(toLDraw(m)).toContain("3867.dat");
    expect(toBrickLinkXml(m)).toContain("<ITEMID>");
  });
});
