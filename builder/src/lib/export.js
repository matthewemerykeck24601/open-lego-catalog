/** LDraw, parts CSV, and BrickLink wanted-list XML. */

const LDU_STUD = 20;
const LDU_PLATE = 8;

function rotMatrix(rot) {
  return rot === 0 ? "1 0 0 0 1 0 0 0 1" : "0 0 1 0 1 0 -1 0 0";
}

function xmlEscape(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function csvCell(value) {
  const text = value === undefined || value === null ? "" : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function writeLdraw(parts, catalog, meta) {
  const lines = [
    `0 FILE ${meta.filename}`,
    `0 ${meta.title}`,
    `0 Name: ${meta.filename}`,
    "0 Author: ImagiDraft",
    "0 !LDRAW_ORG Unofficial_Model",
    "0 !LICENSE Redistributable",
    "0 BFC CERTIFY CCW",
    "0 COMMENT LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize, or endorse this file. ImagiDraft is an independent, unofficial project.",
    "0 COMMENT Colors and part numbers checked against a Rebrickable subset.",
  ];
  if (meta.referenceSet) lines.push(`0 COMMENT Recreation reference: set ${meta.referenceSet}`);
  if (meta.source) lines.push(`0 COMMENT Source: ${meta.source}`);
  lines.push("");
  const ordered = [...parts].sort((a, b) => a.y0 - b.y0 || a.z0 - b.z0 || a.x0 - b.x0);
  let lastY = null;
  for (const p of ordered) {
    if (lastY !== null && p.y0 !== lastY) lines.push("0 STEP");
    lastY = p.y0;
    const color = catalog.byId.get(p.colorId);
    const code = color ? color.ldraw : 0;
    const cx = (p.x0 + p.w / 2) * LDU_STUD;
    const cz = (p.z0 + p.d / 2) * LDU_STUD;
    const y = -((p.y0 + p.h) * LDU_PLATE);
    lines.push(`1 ${code} ${cx} ${y} ${cz} ${rotMatrix(p.rot)} ${p.part_num}.dat`);
  }
  lines.push("0 STEP");
  lines.push("");
  return lines.join("\n");
}

export function groupParts(parts, catalog) {
  const groups = new Map();
  for (const p of parts) {
    const key = `${p.part_num}|${p.colorId}`;
    if (!groups.has(key)) groups.set(key, { part: p, qty: 0 });
    groups.get(key).qty++;
  }
  return [...groups.values()]
    .map(({ part, qty }) => {
      const color = catalog.byId.get(part.colorId);
      const element = catalog.elements[`${part.part_num}|${part.colorId}`] || "";
      return {
        part_num: part.part_num,
        name: part.name,
        colorId: part.colorId,
        color: color ? color.name : String(part.colorId),
        ldraw: color ? color.ldraw : part.colorId,
        bricklink: color ? color.bricklink : "",
        rgb: color ? color.rgb : "888888",
        qty,
        element_id: element,
      };
    })
    .sort((a, b) => a.color.localeCompare(b.color) || a.name.localeCompare(b.name));
}

export function writeCsv(groups) {
  const header = ["part_number", "name", "color", "quantity", "element_id", "color_id", "bricklink_color_id"];
  const lines = [header.join(",")];
  for (const g of groups) {
    lines.push(
      [
        csvCell(g.part_num),
        csvCell(g.name),
        csvCell(g.color),
        g.qty,
        csvCell(g.element_id),
        g.colorId,
        g.bricklink,
      ].join(",")
    );
  }
  return lines.join("\n") + "\n";
}

export function writeBricklinkXml(groups) {
  const lines = ["<INVENTORY>"];
  for (const g of groups) {
    lines.push(
      `  <ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>${xmlEscape(g.part_num)}</ITEMID><COLOR>${g.bricklink}</COLOR><MINQTY>${g.qty}</MINQTY></ITEM>`
    );
  }
  lines.push("</INVENTORY>");
  lines.push("");
  return lines.join("\n");
}

export function parseLdraw(text) {
  const parts = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("1 ")) continue;
    const tok = line.trim().split(/\s+/);
    if (tok.length < 15) throw new Error(`Short LDraw line: ${line}`);
    const color = Number(tok[1]);
    const nums = tok.slice(2, 14).map(Number);
    if (nums.some((n) => !Number.isFinite(n))) throw new Error(`Bad number: ${line}`);
    const file = tok[14];
    if (!/^[A-Za-z0-9]+\.dat$/.test(file)) throw new Error(`Bad part file: ${file}`);
    parts.push({ color, file, pos: nums.slice(0, 3), matrix: nums.slice(3) });
  }
  if (!parts.length) throw new Error("LDraw file has no parts");
  return parts;
}

export function exportModel(parts, catalog, meta) {
  const groups = groupParts(parts, catalog);
  return {
    groups,
    ldr: writeLdraw(parts, catalog, meta),
    csv: writeCsv(groups),
    xml: writeBricklinkXml(groups),
  };
}
