/**
 * Part index and search (the designer's find_parts tool; usable by clients).
 *
 * Each part is indexed by its name, category, tags, note and a synonym table
 * of what parts are used FOR ("engine", "cockpit", "awning"...). A query is
 * scored by keyword relevance (BM25), then blended with:
 *   - theme fit: how typical the part is of the chosen theme's real sets
 *   - popularity: how many official sets use the part
 *   - color: whether the part was ever made in the requested color
 * No external services: the index is built in memory from the library.
 */
import availability from "../data/availability.json" with { type: "json" };
import themesJson from "../data/themes.json" with { type: "json" };
import { RECIPES, type Recipe } from "./recipes.ts";
import type { ColorDef, PartDef } from "./types.ts";

/** Words people use for what a part is FOR, keyed by tag or category. */
const USES: Record<string, string[]> = {
  roof: ["roof", "rooftop", "eaves", "slope", "pitched", "gable"],
  ridge: ["ridge", "peak", "roof top"],
  wall: ["wall", "building", "house"],
  window: ["window", "glass", "pane"],
  glass: ["glass", "transparent", "windscreen", "windshield", "canopy"],
  door: ["door", "entrance", "entry"],
  garage: ["garage", "shutter", "bay"],
  arch: ["arch", "arched", "arched window", "arched door", "gate", "doorway", "bridge", "vault"],
  round: ["round", "cylinder", "column", "pillar", "barrel", "tank", "silo"],
  tower: ["tower", "turret", "silo", "lighthouse"],
  spire: ["spire", "point", "pointed", "steeple", "cone", "top"],
  rocket: ["rocket", "missile", "nose cone", "engine", "thruster", "nozzle"],
  dome: ["dome", "bubble", "observatory", "helmet"],
  dish: ["dish", "radar", "satellite", "antenna", "engine nozzle"],
  antenna: ["antenna", "aerial", "mast", "pole", "flagpole", "lamp post"],
  flagpole: ["flag", "flagpole", "banner"],
  light: ["light", "lamp", "headlight", "lantern", "torch", "bulb"],
  vehicle: ["vehicle", "car", "truck", "van", "bus", "train", "ship", "boat", "plane"],
  cockpit: ["cockpit", "canopy", "cabin", "pilot", "windscreen"],
  space: ["space", "spaceship", "shuttle", "rocket", "satellite", "moon"],
  wing: ["wing", "wings", "fin", "delta", "aircraft", "plane", "dragon"],
  curve: ["curve", "curved", "rounded", "smooth", "streamlined", "fender", "hood", "bonnet", "mudguard"],
  smooth: ["smooth", "flat", "finish", "studless", "sleek", "panel"],
  finish: ["finish", "cover", "top"],
  floor: ["floor", "base", "platform", "deck", "ground"],
  vent: ["vent", "grille", "grill", "radiator", "air intake"],
  fence: ["fence", "railing", "rail", "balcony", "gate"],
  garden: ["garden", "yard", "park", "lawn"],
  plant: ["plant", "greenery", "nature"],
  tree: ["tree", "forest", "woods", "pine"],
  flower: ["flower", "flowers", "blossom"],
  castle: ["castle", "medieval", "knight", "fort", "stone"],
  texture: ["texture", "detail", "pattern"],
  log: ["log", "wood", "wooden", "cabin", "timber", "palisade"],
  overhang: ["overhang", "underside", "hull", "chin", "inverted", "eaves"],
  corner: ["corner", "angle"],
  hip: ["hip", "corner roof"],
  jumper: ["offset", "half stud", "center", "centre"],
  snot: ["sideways", "side stud", "bracket"],
  pillar: ["pillar", "column", "post"],
  detail: ["detail", "decoration", "greeble"],
};

interface Doc {
  id: string;
  terms: Map<string, number>;
  len: number;
  popularity: number; // 0..1
}

const avail = availability as Record<string, { setCounts?: Record<string, number>; colors: number[] }>;
const themeData = (themesJson as unknown as { themes: Record<string, { libraryScores: Array<[string, number]>; colors: Array<{ id: number; name: string; share: number }> }> }).themes;

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/°/g, " deg ")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem);
}
const STOP = new Set(["with", "and", "the", "for", "of", "to", "in", "on", "at", "no", "type", "studs", "stud", "is", "it", "be"]);
function stem(t: string): string {
  return t.length > 4 && t.endsWith("es") ? t.slice(0, -2) : t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t;
}

export interface SearchHit {
  part: PartDef;
  score: number;
  relevance: number;
  themeFit: number;
  popularity: number;
  madeInColor?: boolean;
}

export interface SearchOptions {
  theme?: string;
  color?: ColorDef;
  category?: string;
  limit?: number;
}

export class PartIndex {
  private docs: Doc[] = [];
  private df = new Map<string, number>();
  private avgLen = 1;
  private byId: Map<string, PartDef>;
  private themeNorm = new Map<string, Map<string, number>>();

  constructor(private parts: PartDef[]) {
    this.byId = new Map(parts.map((p) => [p.id, p]));
    const maxSets = Math.max(1, ...parts.map((p) => setTotal(p.id)));
    for (const p of parts) {
      const words = [p.name, p.category.replace("-", " "), ...p.tags, p.note ?? ""];
      for (const t of [...p.tags, p.category, p.category.split("-")[0]]) words.push(...(USES[t] ?? []));
      const terms = new Map<string, number>();
      for (const t of tokens(words.join(" "))) terms.set(t, (terms.get(t) ?? 0) + 1);
      for (const t of terms.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      const len = [...terms.values()].reduce((a, b) => a + b, 0);
      this.docs.push({ id: p.id, terms, len, popularity: Math.log1p(setTotal(p.id)) / Math.log1p(maxSets) });
    }
    this.avgLen = this.docs.reduce((a, d) => a + d.len, 0) / this.docs.length;
    for (const [theme, data] of Object.entries(themeData)) {
      const max = Math.max(1e-6, ...data.libraryScores.map(([, s]) => s));
      this.themeNorm.set(theme, new Map(data.libraryScores.map(([id, s]) => [id, s / max])));
    }
  }

  /** 0..1: how typical a part is of a theme's real sets. */
  themeFit(id: string, theme?: string): number {
    if (!theme) return 0;
    return this.themeNorm.get(theme)?.get(id) ?? 0;
  }

  search(query: string, o: SearchOptions = {}): SearchHit[] {
    const q = tokens(query);
    const N = this.docs.length;
    const k1 = 1.2;
    const b = 0.75;
    const raw = this.docs.map((d) => {
      let rel = 0;
      for (const t of q) {
        const f = d.terms.get(t);
        if (!f) continue;
        const idf = Math.log(1 + (N - (this.df.get(t) ?? 0) + 0.5) / ((this.df.get(t) ?? 0) + 0.5));
        rel += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / this.avgLen));
      }
      return { d, rel };
    });
    const maxRel = Math.max(1e-6, ...raw.map((r) => r.rel));
    const hits: SearchHit[] = [];
    for (const { d, rel } of raw) {
      const part = this.byId.get(d.id)!;
      if (part.category === "baseplate") continue;
      if (o.category && !part.category.startsWith(o.category)) continue;
      if (q.length && rel === 0) continue;
      const relevance = rel / maxRel;
      const themeFit = this.themeFit(d.id, o.theme);
      const madeInColor = o.color ? !part.colorsComplete || part.colors.includes(o.color.id) : undefined;
      const score = (q.length ? 0.6 * relevance : 0) + 0.25 * themeFit + 0.15 * d.popularity - (madeInColor === false ? 0.3 : 0);
      hits.push({ part, score, relevance, themeFit, popularity: d.popularity, madeInColor });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, o.limit ?? 12);
  }

  recipes(query: string, theme?: string, limit = 3): Recipe[] {
    const q = new Set(tokens(query));
    return RECIPES.map((r) => {
      const words = new Set(tokens([r.title, ...r.keywords].join(" ")));
      let s = 0;
      for (const t of q) if (words.has(t)) s++;
      if (theme && r.themes.includes(theme)) s += s > 0 ? 0.5 : 0;
      return { r, s };
    })
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, limit)
      .map((x) => x.r);
  }

  /** Library parts most typical of a theme, best first. */
  themeParts(theme: string, limit = 25): PartDef[] {
    const m = this.themeNorm.get(theme);
    if (!m) return [];
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => this.byId.get(id)!)
      .filter((p) => p && p.category !== "baseplate")
      .slice(0, limit);
  }
}

export function themeColors(theme: string): Array<{ id: number; name: string; share: number }> {
  return themeData[theme]?.colors ?? [];
}

function setTotal(id: string): number {
  const c = avail[id]?.setCounts;
  return c ? Object.values(c).reduce((a, b) => a + b, 0) : 0;
}
