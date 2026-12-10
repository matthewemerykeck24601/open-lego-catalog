/** Parts lists for sellers: BrickLink wanted-list XML and CSV. */
import { COLOR_BY_ID, getPart } from "@imagidraft/parts";
import type { Model } from "../model.ts";
import { billOfMaterials } from "../price.ts";

export function toBrickLinkXml(model: Model, opts: { includeBaseplate?: boolean } = {}): string {
  const items = billOfMaterials(model, opts).map((l) => {
    const bl = COLOR_BY_ID.get(l.color)?.bricklink ?? 0;
    return `  <ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>${getPart(l.part).bricklinkId}</ITEMID><COLOR>${bl}</COLOR><MINQTY>${l.qty}</MINQTY></ITEM>`;
  });
  return `<INVENTORY>\n${items.join("\n")}\n</INVENTORY>\n`;
}

export function toCsv(model: Model): string {
  const rows = [["part", "name", "color", "color_id", "bricklink_color", "qty", "unit_price_usd", "price_source"]];
  for (const l of billOfMaterials(model)) {
    rows.push([l.part, l.name, l.colorName, String(l.color), String(COLOR_BY_ID.get(l.color)?.bricklink ?? ""), String(l.qty), l.unitPriceUsd.toFixed(2), l.priceSource]);
  }
  return rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n") + "\n";
}
