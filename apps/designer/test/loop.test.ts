import { describe, expect, it } from "vitest";
import { runDesign, costUsd } from "../src/loop.ts";
import { ScriptedCaller } from "../src/scripted.ts";
import { DesignSession, toolDefinitions } from "../src/tools.ts";
import { systemPrompt } from "../src/prompt.ts";

describe("design tools", () => {
  it("exposes JSON schemas for every tool", () => {
    const defs = toolDefinitions();
    expect(defs.length).toBe(19);
    for (const d of defs) expect(d.input_schema.type).toBe("object");
  });
  it("rejects invalid input instead of running it", async () => {
    const s = new DesignSession(null);
    const r = await s.call("build_room", { x0: 0, courses: "tall" });
    expect(r.isError).toBe(true);
  });
  it("describes a layer as text", async () => {
    const s = new DesignSession(null);
    await s.call("set_base", { size: 16 });
    await s.call("build_room", { x0: 1, z0: 1, x1: 6, z1: 5, courses: 2, color: "Red" });
    const r = await s.call("describe_layer", { y: 0 });
    expect(r.content[0].text).toContain("x 1..6");
    expect(r.content[0].text).toMatch(/z= {2}1 [A-Z]{6}/);
  });
});

describe("design loop with a scripted model", () => {
  it("runs tools, refuses to finish with errors, then finishes", async () => {
    const caller = new ScriptedCaller([
      { text: "Brief: tiny hut.", calls: [{ name: "set_base", input: { size: 16 } }] },
      { calls: [{ name: "build_room", input: { x0: 2, z0: 2, x1: 7, z1: 7, courses: 3, color: "Tan", openings: { south: [{ kind: "window", at: 2 }] } } }] },
      { calls: [{ name: "place_parts", input: { parts: [{ part: "3001", color: "Red", x: 10, y: 6, z: 10 }] } }] },
      { calls: [{ name: "finish_design", input: { title: "Hut", summary: "A hut." } }] },
      { calls: [{ name: "remove_parts", input: { box: { min: [10, 6, 10], max: [14, 9, 12] } } }] },
      { calls: [{ name: "add_roof", input: { type: "gable", x0: 2, z0: 2, x1: 7, z1: 7, y: 9, color: "Dark Red" } }, { name: "finish_design", input: { title: "Hut", summary: "A hut." } }] },
    ]);
    const r = await runDesign({ description: "tiny hut", mode: "full", renderer: null, caller });
    expect(r.finished).toBe(true);
    expect(r.brief).toBe("Brief: tiny hut.");
    expect(r.turns[3].tools[0].ok).toBe(false); // first finish refused: floating brick
    expect(r.session.model.meta.title).toBe("Hut");
    expect(costUsd(r.usage)).toBe(0);
  });
  it("keeps the system prompt stable for caching", () => {
    expect(systemPrompt()).toBe(systemPrompt());
  });
});
