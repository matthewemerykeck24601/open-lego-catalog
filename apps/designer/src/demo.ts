/**
 * Offline demo: hand-written tool-call scripts replayed through the real
 * design loop and tools (no API key, no cost). Shows what the engine and
 * macros produce; it is NOT model output.
 *
 *   npx tsx apps/designer/src/demo.ts
 */
import path from "node:path";
import { HeadlessRenderer } from "@imagidraft/render";
import { runDesign } from "./loop.ts";
import { writeRun } from "./outputs.ts";
import { ScriptedCaller, type ScriptStep } from "./scripted.ts";

export const SCRIPTS: Record<string, { description: string; steps: ScriptStep[] }> = {
  cottage: {
    description: "cottage with a garden",
    steps: [
      { text: "Brief: white cottage 12x10 on a 32 baseplate, red gable roof, door and windows, fenced garden with flowers and a tree.", calls: [{ name: "set_base", input: { size: 32 } }] },
      {
        calls: [
          {
            name: "build_room",
            input: { x0: 4, z0: 4, x1: 15, z1: 13, courses: 7, color: "White", openings: { south: [{ kind: "door", at: 5 }, { kind: "window", at: 2 }, { kind: "window", at: 9 }], east: [{ kind: "tall-window", at: 4 }], west: [{ kind: "tall-window", at: 4 }], north: [{ kind: "wide-window", at: 4 }] } },
          },
        ],
      },
      { calls: [{ name: "add_roof", input: { type: "gable", x0: 3, z0: 3, x1: 16, z1: 14, y: 21, color: "Dark Red", ridge: "x", gable_color: "White" } }] },
      {
        calls: [
          { name: "fill_box", input: { x0: 8, z0: 14, x1: 11, z1: 25, y: 0, height: 1, color: "Tan", kind: "tile" } },
          { name: "build_wall", input: { from: [2, 27], to: [29, 27], courses: 1, color: "White" } },
        ],
      },
      {
        calls: [
          {
            name: "place_parts",
            input: {
              parts: [
                { part: "3471", color: "Green", x: 22, y: 0, z: 6 },
                { part: "6064", color: "Green", x: 4, y: 0, z: 18 },
                { part: "6064", color: "Green", x: 17, y: 0, z: 18 },
                ...[3, 5, 7, 13, 15, 17, 20, 23, 26].map((x, i) => ({ part: "33291", color: i % 2 ? "Yellow" : "Bright Pink", x, y: 0, z: 22 })),
                { part: "3003", color: "Dark Bluish Gray", x: 12, y: 27, z: 6 },
                { part: "3003", color: "Dark Bluish Gray", x: 12, y: 30, z: 6 },
              ],
            },
          },
        ],
      },
      { calls: [{ name: "check_connections", input: {} }, { name: "render_views", input: {} }] },
      { calls: [{ name: "finish_design", input: { title: "Garden Cottage", summary: "A white cottage with a red roof, a front path and a fenced garden full of flowers." } }] },
    ],
  },
  "fire-station": {
    description: "red fire station with two garage doors",
    steps: [
      { calls: [{ name: "set_base", input: { size: 32 } }] },
      {
        calls: [
          {
            name: "build_room",
            input: { x0: 3, z0: 6, x1: 24, z1: 19, courses: 8, color: "Red", openings: { south: [{ kind: "gap", at: 2, width: 7, height: 5 }, { kind: "gap", at: 12, width: 7, height: 5 }], east: [{ kind: "door", at: 6 }], north: [{ kind: "window", at: 4, sill: 3 }, { kind: "window", at: 15, sill: 3 }] } },
          },
        ],
      },
      { calls: [{ name: "add_roof", input: { type: "flat", x0: 2, z0: 5, x1: 25, z1: 20, y: 24, color: "Dark Bluish Gray" } }] },
      {
        calls: [
          { name: "build_tower", input: { x: 20, z: 8, y: 25, radius: 2, courses: 4, color: "Red", cap: "cone", cap_color: "Dark Bluish Gray" } },
          { name: "fill_box", input: { x0: 4, z0: 20, x1: 23, z1: 28, y: 0, height: 1, color: "Dark Bluish Gray", kind: "tile" } },
          {
            name: "place_parts",
            input: {
              parts: [
                { part: "6636", color: "White", x: 10, y: 25, z: 20 },
                { part: "6636", color: "White", x: 4, y: 25, z: 20 },
                { part: "4589", color: "Orange", x: 26, y: 0, z: 22 },
                { part: "4589", color: "Orange", x: 27, y: 0, z: 25 },
              ],
            },
          },
        ],
      },
      { calls: [{ name: "check_stability", input: {} }, { name: "finish_design", input: { title: "Fire Station 1", summary: "A red fire station with two big garage bays, a lookout tower and an apron for the trucks." } }] },
    ],
  },
  "medieval-tower": {
    description: "medieval tower with arched windows",
    steps: [
      { calls: [{ name: "set_base", input: { size: 16, color: "Dark Bluish Gray" } }] },
      {
        calls: [
          {
            name: "build_room",
            input: {
              x0: 3,
              z0: 3,
              x1: 12,
              z1: 12,
              courses: 14,
              color: "Light Bluish Gray",
              style: "masonry",
              openings: { south: [{ kind: "arch", at: 2, part: "3307", height: 2 }, { kind: "arch", at: 1, part: "6182", sill: 8, height: 1 }], east: [{ kind: "arch", at: 3, part: "6182", sill: 6, height: 1 }], west: [{ kind: "arch", at: 3, part: "6182", sill: 9, height: 1 }] },
            },
          },
        ],
      },
      { calls: [{ name: "fill_box", input: { x0: 2, z0: 2, x1: 13, z1: 13, y: 42, height: 1, color: "Dark Bluish Gray", kind: "plate" } }] },
      { calls: [{ name: "build_wall", input: { from: [2, 2], to: [13, 2], y: 43, courses: 1, color: "Light Bluish Gray", style: "masonry" } }, { name: "build_wall", input: { from: [2, 13], to: [13, 13], y: 43, courses: 1, color: "Light Bluish Gray", style: "masonry" } }] },
      {
        calls: [
          { name: "place_parts", input: { parts: [2, 4, 6, 8, 10, 12].flatMap((x) => [{ part: "3005", color: "Light Bluish Gray", x, y: 46, z: 2 }, { part: "3005", color: "Light Bluish Gray", x, y: 46, z: 13 }]) } },
          { name: "build_tower", input: { x: 6, z: 6, y: 43, radius: 2, courses: 3, color: "Light Bluish Gray", cap: "cone", cap_color: "Dark Blue" } },
        ],
      },
      { calls: [{ name: "finish_design", input: { title: "Stone Watchtower", summary: "A tall stone tower with arched windows, battlements and a blue spire." } }] },
    ],
  },
  "space-shuttle": {
    description: "small space shuttle",
    steps: [
      { calls: [{ name: "set_base", input: { size: 0 } }] },
      {
        calls: [
          {
            name: "paint_layers",
            input: {
              x: 0,
              z: 0,
              y: 0,
              palette: { w: "White", k: "Black", g: "Light Bluish Gray" },
              layers: [
                { kind: "plate", rows: ["...kkkk...", "...kkkk...", "..kkkkkk..", "..kkkkkk..", ".kkkkkkkk.", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "...kkkk..."] },
                { rows: ["...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...gggg..."] },
                { rows: ["...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...wwww...", "...gggg..."] },
              ],
            },
          },
        ],
      },
      {
        calls: [
          {
            name: "place_parts",
            input: {
              parts: [
                { part: "3039", color: "White", x: 3, y: 7, z: 0, facing: "north" },
                { part: "3039", color: "White", x: 5, y: 7, z: 0, facing: "north" },
                { part: "2437", color: "Trans-Light Blue", x: 3, y: 7, z: 2, facing: "north" },
                { part: "3020", color: "White", x: 3, y: 7, z: 5, rotation: 90 },
                { part: "3020", color: "White", x: 5, y: 7, z: 5, rotation: 90 },
                { part: "3069b", color: "White", x: 3, y: 8, z: 7, rotation: 90 },
                { part: "3069b", color: "White", x: 4, y: 8, z: 7, rotation: 90 },
                { part: "3069b", color: "White", x: 5, y: 8, z: 7, rotation: 90 },
                { part: "3069b", color: "White", x: 6, y: 8, z: 7, rotation: 90 },
                { part: "3003", color: "White", x: 4, y: 7, z: 9 },
                { part: "4460b", color: "White", x: 4, y: 10, z: 9, facing: "north" },
                { part: "4589", color: "Dark Bluish Gray", x: 3, y: 7, z: 11 },
                { part: "4589", color: "Dark Bluish Gray", x: 6, y: 7, z: 11 },
              ],
            },
          },
        ],
      },
      { calls: [{ name: "check_connections", input: {} }, { name: "finish_design", input: { title: "Star Hopper Shuttle", summary: "A small white shuttle with a black heat-shield belly, a blue cockpit and two engines." } }] },
    ],
  },
};

const renderer = new HeadlessRenderer();
try {
  for (const [id, s] of Object.entries(SCRIPTS)) {
    const r = await runDesign({ description: s.description, mode: "full", renderer, caller: new ScriptedCaller(s.steps), log: (l) => console.log(`[${id}] ${l}`) });
    const sum = await writeRun(path.join("runs", "demo", id), r, { description: s.description, mode: "scripted" }, renderer);
    console.log(`[${id}] finished=${sum.finished} pieces=${sum.pieces} ~$${sum.totalUsd} errors=${sum.errors} warnings=${sum.warnings}`);
  }
} finally {
  await renderer.close();
}
