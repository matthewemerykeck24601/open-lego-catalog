import { COLOR_BY_ID, getPart } from "@imagidraft/parts";
import type { Model } from "./model.ts";

export interface BomLine {
  part: string;
  name: string;
  color: number;
  colorName: string;
  qty: number;
  unitPriceUsd: number;
  priceSource: string;
}

/** Bill of materials grouped by part + color, most expensive lines first. */
export function billOfMaterials(model: Model, opts: { includeBaseplate?: boolean } = {}): BomLine[] {
  const lines = new Map<string, BomLine>();
  for (const p of model.placements.values()) {
    const def = getPart(p.part);
    if (def.category === "baseplate" && opts.includeBaseplate === false) continue;
    const k = `${p.part}|${p.color}`;
    const l = lines.get(k);
    if (l) l.qty++;
    else
      lines.set(k, {
        part: p.part,
        name: def.name,
        color: p.color,
        colorName: COLOR_BY_ID.get(p.color)?.name ?? String(p.color),
        qty: 1,
        unitPriceUsd: def.priceUsd,
        priceSource: def.priceSource,
      });
  }
  return [...lines.values()].sort((a, b) => b.qty * b.unitPriceUsd - a.qty * a.unitPriceUsd);
}

export interface PriceReport {
  totalUsd: number;
  pieces: number;
  lots: number;
  budgetUsd?: number;
  overBudgetUsd?: number;
  withinBudget?: boolean;
  topCosts: Array<{ part: string; name: string; color: string; qty: number; subtotalUsd: number }>;
  priceSource: string;
}

export function checkPrice(model: Model, budgetUsd?: number): PriceReport {
  const bom = billOfMaterials(model);
  const total = round2(bom.reduce((s, l) => s + l.qty * l.unitPriceUsd, 0));
  const pieces = bom.reduce((s, l) => s + l.qty, 0);
  const r: PriceReport = {
    totalUsd: total,
    pieces,
    lots: bom.length,
    topCosts: bom.slice(0, 6).map((l) => ({ part: l.part, name: l.name, color: l.colorName, qty: l.qty, subtotalUsd: round2(l.qty * l.unitPriceUsd) })),
    priceSource: bom.every((l) => l.priceSource === "estimate") ? "estimate (size-based; BrickLink price guide not yet connected)" : "mixed",
  };
  if (budgetUsd !== undefined) {
    r.budgetUsd = budgetUsd;
    r.withinBudget = total <= budgetUsd;
    r.overBudgetUsd = round2(Math.max(0, total - budgetUsd));
  }
  return r;
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}
