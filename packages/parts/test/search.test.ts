import { describe, expect, it } from "vitest";
import { PART_BY_ID, RECIPES, THEMES, partIndex, resolveColor, themesForClients } from "@imagidraft/parts";

const top = (q: string, o: Parameters<ReturnType<typeof partIndex>["search"]>[1] = {}, n = 5) => partIndex().search(q, { limit: n, ...o }).map((h) => h.part.id);

describe("part search", () => {
  it("finds parts by what they are for", () => {
    expect(top("cockpit windscreen")).toContain("2437");
    expect(top("engine nozzle", { theme: "space" })).toEqual(expect.arrayContaining(["4740"]));
    expect(top("wing", { theme: "space" }).some((id) => PART_BY_ID.get(id)!.category === "wedge")).toBe(true);
    expect(top("arched window", {}, 3).some((id) => PART_BY_ID.get(id)!.category === "arch")).toBe(true);
    expect(top("flower garden")).toContain("33291");
  });
  it("ranks theme-typical parts higher", () => {
    const fit = partIndex().themeFit("3957a", "knights");
    expect(fit).toBeGreaterThan(0.3);
    expect(partIndex().themeParts("space", 10).map((p) => p.id)).toContain("4589");
  });
  it("demotes parts never made in the requested color", () => {
    const hits = partIndex().search("roof ridge", { color: resolveColor("Dark Red"), limit: 20 });
    const ridge = hits.find((h) => h.part.id === "3043")!;
    expect(ridge.madeInColor).toBe(false);
  });
  it("returns recipes for techniques", () => {
    expect(partIndex().recipes("garage door", "city")[0].id).toBe("garage");
    expect(partIndex().recipes("rocket engine")[0].id).toBe("jet-engine");
  });
  it("only references library parts in recipes, and every theme has data", () => {
    for (const r of RECIPES) for (const id of r.parts) expect(PART_BY_ID.has(id), `${r.id}: ${id}`).toBe(true);
    const list = themesForClients();
    expect(list.length).toBe(THEMES.length);
    for (const t of list) expect(t.colors.length).toBeGreaterThan(2);
  });
});
