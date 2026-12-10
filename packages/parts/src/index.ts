import { estimatePrice, partDrafts } from "./library.ts";
import availability from "../data/availability.json" with { type: "json" };
import colorsJson from "../data/colors.json" with { type: "json" };
import ldrawCheck from "../data/ldraw-check.json" with { type: "json" };
import type { ColorDef, PartDef, PartsLibrary } from "./types.ts";

export * from "./types.ts";

export const LIBRARY_ID = "imagidraft-parts";
export const LIBRARY_VERSION = "1.0.0";

const ldraw = ldrawCheck as { rotFix: Record<string, number>; offsets: Record<string, number[]>; files?: Record<string, string> };
const avail = availability as Record<string, { colors: number[]; colorCount: number; colorsComplete: boolean; name: string }>;

export const COLORS: ColorDef[] = colorsJson as ColorDef[];
export const COLOR_BY_ID = new Map(COLORS.map((c) => [c.id, c]));

export const PARTS: PartDef[] = partDrafts().map((d) => {
  const a = avail[d.id];
  return {
    ...d,
    bricklinkId: d.bricklinkId ?? d.id,
    ldraw: d.ldraw ?? ldraw.files?.[d.id] ?? `${d.id}.dat`,
    ...(ldraw.rotFix[d.id] || ldraw.offsets[d.id]
      ? { ldrawFrame: { rot: ldraw.rotFix[d.id] ?? 0, offset: (ldraw.offsets[d.id] ?? [0, 0, 0]) as [number, number, number] } }
      : {}),
    colors: a?.colors ?? [],
    colorsComplete: a?.colorsComplete ?? false,
    colorCount: a?.colorCount ?? 0,
    priceUsd: d.priceUsd ?? estimatePrice(d),
    priceSource: "estimate",
  };
});

export const PART_BY_ID = new Map(PARTS.map((p) => [p.id, p]));

export function getPart(id: string): PartDef {
  const p = PART_BY_ID.get(id);
  if (!p) throw new Error(`Unknown part "${id}". Use a part id from the palette.`);
  return p;
}

/** Look up a color by Rebrickable id or by (case-insensitive) name. */
export function resolveColor(c: number | string): ColorDef {
  if (typeof c === "number" || /^\d+$/.test(String(c))) {
    const col = COLOR_BY_ID.get(Number(c));
    if (col) return col;
  } else {
    const n = c.trim().toLowerCase();
    const col = COLORS.find((x) => x.name.toLowerCase() === n);
    if (col) return col;
  }
  throw new Error(`Unknown color "${c}". Use a color name from the palette, e.g. "Red", "Light Bluish Gray".`);
}

export function library(): PartsLibrary {
  return {
    id: LIBRARY_ID,
    version: LIBRARY_VERSION,
    attribution:
      "Part numbers, names and colors from Rebrickable (https://rebrickable.com), used with attribution. Geometry hand-entered for ImagiDraft v1; LDraw import planned (CC BY 4.0).",
    parts: PARTS,
    colors: COLORS,
    themes: themesForClients(),
  };
}

export { THEMES, THEME_BY_ID, type ThemeDef } from "./themes.ts";
export { RECIPES, type Recipe } from "./recipes.ts";
export { PartIndex, themeColors, type SearchHit, type SearchOptions } from "./search.ts";
import { PartIndex, themeColors } from "./search.ts";
import { THEMES } from "./themes.ts";

let index: PartIndex | null = null;
/** Shared in-memory part index over the library. */
export function partIndex(): PartIndex {
  return (index ??= new PartIndex(PARTS));
}

/** Theme list for client pickers (the dropdown at the start of a session). */
export function themesForClients() {
  return THEMES.map((t) => ({
    id: t.id,
    label: t.label,
    description: t.description,
    colors: themeColors(t.id)
      .filter((c) => COLOR_BY_ID.has(c.id))
      .slice(0, 6)
      .map((c) => ({ id: c.id, name: COLOR_BY_ID.get(c.id)!.name, rgb: COLOR_BY_ID.get(c.id)!.rgb })),
  }));
}
