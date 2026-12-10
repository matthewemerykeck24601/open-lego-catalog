/**
 * Design tools exposed to Claude. Each tool has a zod schema (validated on
 * every call, since inputs stream eagerly) and a handler that runs engine
 * code against the session's model.
 */
import { z } from "zod";
import { COLORS, getPart, partIndex, resolveColor, type ColorDef } from "@imagidraft/parts";
import {
  FACING_TO_ROT,
  Model,
  addOpeningAt,
  buildRoof,
  buildRoom,
  buildTower,
  buildWall,
  checkCollisions,
  checkColors,
  checkConnections,
  checkPrice,
  checkSeams,
  checkStability,
  buildGraph,
  fillBox,
  paintLayers,
  type Facing,
  type Issue,
  type MacroResult,
} from "@imagidraft/engine";
import type { HeadlessRenderer, ViewSpec } from "@imagidraft/render";

// ---------------------------------------------------------------- schemas

const Color = z.string().describe('Color name from the palette, e.g. "Red", "Light Bluish Gray", "Trans-Clear".');
const FacingZ = z.enum(["north", "south", "east", "west"]);
const Style = z.enum(["brick", "masonry", "log"]).describe("brick = plain bricks; masonry = stone-texture bricks; log = log-cabin bricks.");
const OpeningZ = z.object({
  kind: z.enum(["window", "tall-window", "wide-window", "door", "gap", "arch"]).describe("window 1x2x2, tall-window 1x2x3, wide-window 1x4x3, door 1x4x6 frame+door, gap = empty opening with lintel (garages, gates), arch = arch part over an opening."),
  at: z.number().int().min(0).describe("Studs from the start of the wall (its lowest x or z coordinate, corners included)."),
  sill: z.number().int().min(0).optional().describe("Courses (bricks) above the wall base where the opening starts. Default: windows 1, others 0."),
  width: z.number().int().min(1).max(14).optional().describe("gap only: width in studs."),
  height: z.number().int().min(1).max(12).optional().describe("gap: height in bricks; arch: bricks of straight opening below the arch."),
  part: z.string().optional().describe("arch: arch part id (4490, 3659, 3455, 6182, 3307, 3308, 2339)."),
  color: Color.optional().describe("Door or arch color."),
});

export const schemas = {
  set_base: z.object({
    size: z.union([z.literal(16), z.literal(32), z.literal(0)]).describe("Baseplate size in studs (16 or 32), or 0 for no baseplate (vehicles, free-standing models)."),
    color: Color.optional().describe('Default "Green".'),
  }),
  build_room: z.object({
    x0: z.number().int(),
    z0: z.number().int(),
    x1: z.number().int(),
    z1: z.number().int().describe("Inclusive outer corners of the 4 walls."),
    y: z.number().int().min(0).optional().describe("Wall base in plates (default 0)."),
    courses: z.number().int().min(1).max(30).describe("Wall height in bricks (1 brick = 3 plates)."),
    color: Color,
    style: Style.optional(),
    openings: z
      .object({ north: z.array(OpeningZ).optional(), south: z.array(OpeningZ).optional(), east: z.array(OpeningZ).optional(), west: z.array(OpeningZ).optional() })
      .optional()
      .describe("Openings per side. north/south walls run along x from x0; east/west walls run along z from z0."),
  }),
  build_wall: z.object({
    from: z.tuple([z.number().int(), z.number().int()]).describe("[x, z] of the first stud (inclusive)."),
    to: z.tuple([z.number().int(), z.number().int()]).describe("[x, z] of the last stud (inclusive). Must share x or z with from."),
    y: z.number().int().min(0).optional(),
    courses: z.number().int().min(1).max(30),
    color: Color,
    style: Style.optional(),
    facing: FacingZ.optional().describe("Outside of the wall, for windows and doors."),
    openings: z.array(OpeningZ).optional(),
  }),
  add_window: z.object({
    x: z.number().int(),
    y: z.number().int().min(0),
    z: z.number().int(),
    axis: z.enum(["x", "z"]).describe("Direction the wall runs."),
    kind: z.enum(["window", "tall-window", "wide-window"]).optional(),
    facing: FacingZ.optional(),
  }),
  add_door: z.object({
    x: z.number().int(),
    y: z.number().int().min(0),
    z: z.number().int(),
    axis: z.enum(["x", "z"]),
    facing: FacingZ.optional(),
    color: Color.optional().describe('Door color (default "Red").'),
  }),
  add_roof: z.object({
    type: z.enum(["gable", "hip", "flat"]),
    x0: z.number().int(),
    z0: z.number().int(),
    x1: z.number().int(),
    z1: z.number().int().describe("Inclusive footprint at the base of the roof (walls plus any overhang)."),
    y: z.number().int().min(0).describe("Base of the roof in plates, usually the top of the walls (courses * 3)."),
    color: Color,
    ridge: z.enum(["x", "z"]).optional().describe("gable: direction of the ridge (default: along the longer side)."),
    gable_color: Color.optional().describe("gable: fill the triangular ends with bricks of this color."),
    tiled: z.boolean().optional().describe("flat: cover with smooth tiles."),
  }),
  build_tower: z.object({
    x: z.number().int(),
    z: z.number().int().describe("Min corner of the tower's footprint (2*radius square)."),
    y: z.number().int().min(0).optional(),
    radius: z.number().int().min(1).max(8).describe("1: 2x2 round bricks; 2: 4x4 round bricks; 3-8: ring of bricks."),
    courses: z.number().int().min(1).max(40),
    color: Color,
    cap: z.enum(["none", "cone", "dome", "flat", "battlements"]).optional(),
    cap_color: Color.optional(),
  }),
  fill_box: z.object({
    x0: z.number().int(),
    z0: z.number().int(),
    x1: z.number().int(),
    z1: z.number().int(),
    y: z.number().int().min(0),
    height: z.number().int().min(1).max(60).describe("Height in plates."),
    color: Color,
    kind: z.enum(["brick", "plate", "tile"]).optional().describe("brick (default; plates for the remainder), plate, or tile (plates with a tiled top layer)."),
    hollow: z.boolean().optional().describe("Only the outline, 1 stud thick."),
  }),
  paint_layers: z.object({
    x: z.number().int(),
    z: z.number().int(),
    y: z.number().int().min(0),
    palette: z.record(z.string().length(1), Color).describe('Map of single characters to colors, e.g. {"w":"White","r":"Red"}. "." is empty.'),
    layers: z
      .array(z.object({ kind: z.enum(["brick", "plate", "tile"]).optional(), rows: z.array(z.string()).describe("Top-down rows; row i is z+i, character j is x+j.") }))
      .min(1)
      .max(40)
      .describe("Bottom layer first. Each brick layer is 3 plates tall, plate/tile layers 1."),
  }),
  place_parts: z.object({
    parts: z
      .array(
        z.object({
          part: z.string(),
          color: Color,
          x: z.number(),
          y: z.number().int(),
          z: z.number(),
          rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
          facing: FacingZ.optional().describe("For slopes, windows, doors: the side the front faces. Overrides rotation."),
        }),
      )
      .min(1)
      .max(80),
  }),
  remove_parts: z.object({
    uids: z.array(z.string()).optional(),
    box: z.object({ min: z.tuple([z.number(), z.number(), z.number()]), max: z.tuple([z.number(), z.number(), z.number()]) }).optional().describe("Remove everything in [min, max) (x, y, z)."),
  }),
  find_parts: z.object({
    query: z.string().describe('What you need, in plain words: "engine nozzle", "cockpit", "wing", "arched window", "garden fence", "roof ridge".'),
    category: z.string().optional().describe("Optional category filter, e.g. slope, wedge, round, tile, window, arch, plant."),
    color: Color.optional().describe("Only rank parts that were made in this color first."),
    limit: z.number().int().min(1).max(20).optional(),
  }),
  describe_layer: z.object({
    y: z.number().int().describe("Plate level to slice."),
    x0: z.number().int().optional(),
    z0: z.number().int().optional(),
    x1: z.number().int().optional(),
    z1: z.number().int().optional(),
  }),
  check_collisions: z.object({}),
  check_connections: z.object({}),
  check_stability: z.object({}),
  check_price: z.object({ budget_usd: z.number().optional() }),
  render_views: z.object({
    views: z.array(z.enum(["front-right", "front-left", "back-left", "back-right", "front", "back", "left", "right", "top"])).max(4).optional().describe("Default: front-right, back-left, front, top."),
  }),
  finish_design: z.object({
    title: z.string().describe("Short, kid-friendly set name."),
    summary: z.string().describe("2-3 sentences for the family: what it is and its best features."),
  }),
};

export type ToolName = keyof typeof schemas;

const DESCRIPTIONS: Record<ToolName, string> = {
  set_base: "Start the model on a baseplate (or none). Ground level y = 0 is the top of the baseplate.",
  build_room: "Four walls around a rectangle with interlocking corners and staggered seams. Cuts windows, doors, gaps and arches into the walls.",
  build_wall: "One straight wall (1 stud thick) along x or z with staggered seams, optional openings.",
  add_window: "Cut a window (frame + glass) into an existing wall at an exact position; bricks around it are re-fitted.",
  add_door: "Cut a door (frame + door) into an existing wall at an exact position.",
  add_roof: "Roof from real parts: stepped 45° gable or hip roof from slopes and ridge pieces, or a flat plate roof.",
  build_tower: "Round tower: stacked round bricks (radius 1-2) or a ring of bricks (radius 3-8) with a cap.",
  fill_box: "Fill a box (or its outline) with bricks, plates or tiles. Good for floors, platforms, bodies and solid blocks.",
  paint_layers: "Sculpt free-form shapes layer by layer from character grids (one character per stud). Each color region becomes bricks/plates with overlapping seams. Best for vehicles, animals, statues and curved outlines.",
  place_parts: "Place individual parts for details (slopes, tiles, round parts, plants, fences, cones, wedges...). Each placement is checked for collisions.",
  remove_parts: "Remove parts by uid or by box.",
  find_parts: "Search the parts palette and building recipes by what you need. Ranks by relevance, fit with the chosen theme, how common the part is in real sets, and (if given) whether it exists in the color. Use it before detailing to find the right special parts.",
  describe_layer: "Text slice of the model at one plate level: a top-down grid showing which cells are filled, to check alignment.",
  check_collisions: "Report overlapping parts.",
  check_connections: "Report parts that are not attached to anything and groups not connected to the base.",
  check_stability: "Report weak joints (single studs), parts hanging off one stud, aligned wall seams, tipping and color availability.",
  check_price: "Total estimated price, piece count and the most expensive lines; compares with the family budget.",
  render_views: "Render the model to images (2x2 grid of views) so you can see it and critique it.",
  finish_design: "Finish. Runs the final checks; if there are errors you will be asked to fix them first.",
};

export function toolDefinitions(): Array<{ name: string; description: string; input_schema: Record<string, unknown> }> {
  return (Object.keys(schemas) as ToolName[]).map((name) => {
    const js = z.toJSONSchema(schemas[name]) as Record<string, unknown>;
    delete js.$schema;
    return { name, description: DESCRIPTIONS[name], input_schema: js };
  });
}

// ---------------------------------------------------------------- session

export interface ToolContent {
  type: "text" | "image";
  text?: string;
  data?: string; // base64 png
}

export interface ToolOutcome {
  content: ToolContent[];
  isError?: boolean;
  finished?: { title: string; summary: string };
}

export class DesignSession {
  model = new Model();
  budgetUsd?: number;
  theme?: string;
  searches = 0;
  renders = 0;
  lastRender?: Buffer;
  finishAttempts = 0;

  constructor(
    private renderer: HeadlessRenderer | null,
    opts: { title?: string; description?: string; budgetUsd?: number; theme?: string } = {},
  ) {
    this.model.meta.title = opts.title ?? "Untitled";
    this.model.meta.description = opts.description ?? "";
    this.budgetUsd = opts.budgetUsd;
    this.theme = opts.theme;
  }

  async call(name: string, raw: unknown): Promise<ToolOutcome> {
    const schema = (schemas as Record<string, z.ZodType>)[name];
    if (!schema) return err(`Unknown tool ${name}.`);
    const parsed = schema.safeParse(raw ?? {});
    if (!parsed.success) return err(`Invalid input for ${name}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    try {
      return await this.dispatch(name as ToolName, parsed.data);
    } catch (e) {
      return err((e as Error).message);
    }
  }

  private async dispatch(name: ToolName, a: any): Promise<ToolOutcome> {
    const m = this.model;
    switch (name) {
      case "set_base": {
        for (const p of m.list()) if (getPart(p.part).category === "baseplate") m.remove(p.uid);
        if (a.size === 0) return ok("No baseplate. Parts at y = 0 stand on the ground.");
        const r = m.add({ part: a.size === 16 ? "3867" : "3811", color: a.color ?? "Green", x: 0, y: -1, z: 0, group: "base" });
        if (!r.ok) return err(r.reason);
        return ok(`Baseplate ${a.size}x${a.size} (${r.uid}) covers x 0..${a.size - 1}, z 0..${a.size - 1}. Ground is y = 0.`);
      }
      case "build_room":
        return this.macro(buildRoom(m, { ...a, color: a.color }), "room");
      case "build_wall":
        return this.macro(buildWall(m, a), "wall");
      case "add_window":
        return this.macro(addOpeningAt(m, { kind: a.kind ?? "window", x: a.x, y: a.y, z: a.z, axis: a.axis, facing: a.facing }), "window");
      case "add_door":
        return this.macro(addOpeningAt(m, { kind: "door", x: a.x, y: a.y, z: a.z, axis: a.axis, facing: a.facing, color: a.color }), "door");
      case "add_roof":
        return this.macro(buildRoof(m, { type: a.type, x0: a.x0, z0: a.z0, x1: a.x1, z1: a.z1, y: a.y, color: a.color, ridge: a.ridge, gableColor: a.gable_color, tiled: a.tiled }), "roof");
      case "build_tower":
        return this.macro(buildTower(m, { ...a, capColor: a.cap_color }), "tower");
      case "fill_box":
        return this.macro(fillBox(m, a), "fill");
      case "paint_layers":
        return this.macro(paintLayers(m, a), "layers");
      case "place_parts": {
        const placed: string[] = [];
        const failed: string[] = [];
        for (const p of a.parts) {
          const rot = p.facing ? FACING_TO_ROT[p.facing as Facing] : (p.rotation ?? 0);
          const r = m.add({ part: p.part, color: p.color, x: p.x, y: p.y, z: p.z, rot, group: "detail" });
          if (r.ok) placed.push(`${r.uid}=${p.part}`);
          else failed.push(`${p.part} at (${p.x},${p.y},${p.z}): ${r.reason}`);
        }
        return {
          content: [{ type: "text", text: [`placed ${placed.length}: ${placed.join(", ")}`, failed.length ? `FAILED ${failed.length}:\n- ${failed.join("\n- ")}` : "", this.status()].filter(Boolean).join("\n") }],
          isError: placed.length === 0,
        };
      }
      case "remove_parts": {
        let n = 0;
        for (const u of a.uids ?? []) if (m.remove(u)) n++;
        if (a.box) for (const u of m.inBox(a.box.min, a.box.max)) if (getPart(m.placements.get(u)!.part).category !== "baseplate" && m.remove(u)) n++;
        return ok(`removed ${n} parts. ${this.status()}`);
      }
      case "find_parts": {
        this.searches++;
        let color: ColorDef | undefined;
        if (a.color) color = resolveColor(a.color);
        const idx = partIndex();
        const hits = idx.search(a.query, { theme: this.theme, color, category: a.category, limit: a.limit ?? 10 });
        const lines = hits.map((h) => {
          const p = h.part;
          const made = h.madeInColor === false ? ` NOT made in ${color!.name}` : "";
          const fit = this.theme && h.themeFit > 0 ? `, ${this.theme} fit ${h.themeFit.toFixed(2)}` : "";
          return `${p.id} | ${p.category} | ${p.size.w}x${p.size.d}x${p.size.h} | ${p.name}${p.note ? ` - ${p.note}` : ""} | ${p.studs.length} studs on top, ~$${p.priceUsd.toFixed(2)}${fit}${made}`;
        });
        const recipes = idx.recipes(a.query, this.theme).map((r) => `* ${r.title}: ${r.how} (parts ${r.parts.join(", ")})`);
        return ok([`Parts for "${a.query}" (id | category | w x d x h | name):`, ...(lines.length ? lines : ["(no matching parts)"]), ...(recipes.length ? ["Recipes:", ...recipes] : [])].join("\n"));
      }
      case "describe_layer":
        return ok(this.layerText(a));
      case "check_collisions":
        return ok(issuesText("Collisions", checkCollisions(m)));
      case "check_connections":
        return ok(issuesText("Connections", checkConnections(m)));
      case "check_stability": {
        const g = buildGraph(m);
        return ok(issuesText("Stability", [...checkStability(m, g), ...checkSeams(m), ...checkColors(m)]));
      }
      case "check_price": {
        const r = checkPrice(m, a.budget_usd ?? this.budgetUsd);
        return ok(JSON.stringify(r, null, 1));
      }
      case "render_views": {
        if (!this.renderer) return ok("Rendering is not available in this run.");
        const views: ViewSpec[] = (a.views ?? ["front-right", "back-left", "front", "top"]).map(viewSpec);
        const png = await this.renderer.render(m.list(), { views, cell: 384, columns: 2 });
        this.renders++;
        this.lastRender = png;
        return { content: [{ type: "image", data: png.toString("base64") }, { type: "text", text: `${views.map((v) => v.label).join(", ")}. ${this.status()}` }] };
      }
      case "finish_design": {
        const errors = [...checkCollisions(m), ...checkConnections(m)];
        this.finishAttempts++;
        if (errors.length && this.finishAttempts < 2) {
          return { content: [{ type: "text", text: `Not finished: fix these first.\n${issuesText("Errors", errors)}` }], isError: true };
        }
        m.meta.title = a.title;
        m.meta.description = a.summary;
        return { content: [{ type: "text", text: "Design saved." }], finished: { title: a.title, summary: a.summary } };
      }
    }
  }

  private macro(r: MacroResult, what: string): ToolOutcome {
    const lines = [`${what}: placed ${r.placed.length} parts${r.placed.length ? ` (${r.placed[0]}..${r.placed[r.placed.length - 1]})` : ""}${r.removed ? `, replaced ${r.removed}` : ""}.`];
    if (r.notes.length) lines.push(`notes: ${r.notes.join("; ")}`);
    if (r.skipped.length) lines.push(`SKIPPED ${r.skipped.length}:\n- ${r.skipped.slice(0, 12).join("\n- ")}${r.skipped.length > 12 ? `\n- ...and ${r.skipped.length - 12} more` : ""}`);
    lines.push(this.status());
    return { content: [{ type: "text", text: lines.join("\n") }], isError: r.placed.length === 0 && r.skipped.length > 0 };
  }

  status(): string {
    const b = this.model.bounds();
    const price = checkPrice(this.model, this.budgetUsd);
    const bounds = b ? `bounds x ${b.min[0]}..${b.max[0]}, y ${b.min[1]}..${b.max[1]}, z ${b.min[2]}..${b.max[2]}` : "empty";
    return `Model: ${price.pieces} pieces, ~$${price.totalUsd.toFixed(2)}${this.budgetUsd ? ` of $${this.budgetUsd} budget` : ""}, ${bounds}.`;
  }

  private layerText(a: { y: number; x0?: number; z0?: number; x1?: number; z1?: number }): string {
    const parts = this.model.list().filter((p) => getPart(p.part).category !== "baseplate");
    if (!parts.length) return "Model is empty.";
    const b = Model.fromPlacements(parts).bounds()!;
    const x0 = a.x0 ?? Math.floor(b.min[0]);
    const x1 = a.x1 ?? Math.ceil(b.max[0]) - 1;
    const z0 = a.z0 ?? Math.floor(b.min[2]);
    const z1 = a.z1 ?? Math.ceil(b.max[2]) - 1;
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 48 * 48) return "Area too large; give x0..x1, z0..z1 (max 48 x 48).";
    const legend = new Map<string, string>();
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const rows: string[] = [];
    for (let z = z0; z <= z1; z++) {
      let row = "";
      for (let x = x0; x <= x1; x++) {
        const hits = this.model.at(x, a.y, z).filter((u) => getPart(this.model.placements.get(u)!.part).category !== "baseplate");
        if (!hits.length) {
          row += ".";
          continue;
        }
        const p = this.model.placements.get(hits[0])!;
        const key = `${p.part} ${resolveColor(p.color).name}`;
        if (!legend.has(key)) legend.set(key, letters[legend.size % letters.length]);
        row += legend.get(key);
      }
      rows.push(`z=${String(z).padStart(3)} ${row}`);
    }
    const header = `Layer y=${a.y}, x ${x0}..${x1} (left to right), z ${z0}..${z1} (top to bottom). "." = empty.`;
    return [header, ...rows, "Legend: " + [...legend].map(([k, v]) => `${v}=${k}`).join(", ")].join("\n");
  }
}

function viewSpec(label: string): ViewSpec {
  const map: Record<string, [number, number]> = {
    "front-right": [35, 30],
    "front-left": [-35, 30],
    "back-left": [215, 30],
    "back-right": [145, 30],
    front: [0, 0],
    back: [180, 0],
    left: [-90, 0],
    right: [90, 0],
    top: [0, 89.9],
  };
  const [azimuth, elevation] = map[label] ?? [35, 30];
  return { label, azimuth, elevation };
}

function ok(text: string): ToolOutcome {
  return { content: [{ type: "text", text }] };
}

function err(text: string): ToolOutcome {
  return { content: [{ type: "text", text }], isError: true };
}

export function issuesText(title: string, issues: Issue[], max = 15): string {
  if (!issues.length) return `${title}: OK, no issues.`;
  const e = issues.filter((i) => i.severity === "error").length;
  const lines = issues.slice(0, max).map((i) => `- [${i.severity}] ${i.code}: ${i.message}`);
  if (issues.length > max) lines.push(`- ...and ${issues.length - max} more`);
  return `${title}: ${e} error(s), ${issues.length - e} warning(s)\n${lines.join("\n")}`;
}

export function colorList(): string {
  return COLORS.map((c) => c.name).join(", ");
}
