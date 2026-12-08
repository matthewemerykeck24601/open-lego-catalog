/** Catalog color helpers. Nearest match is CIE76 in Lab. */

export function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function lin(c) {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

export function rgbToLab(r, g, b) {
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  let x = R * 0.4124 + G * 0.3576 + B * 0.1805;
  let y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  let z = R * 0.0193 + G * 0.1192 + B * 0.9505;
  x /= 0.95047;
  y /= 1;
  z /= 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function indexCatalog(raw) {
  const colors = raw.colors.map((c) => {
    const [r, g, b] = hexToRgb(c.rgb);
    return { ...c, r, g, b, lab: rgbToLab(r, g, b) };
  });
  const byId = new Map(colors.map((c) => [c.id, c]));
  const byPart = new Map(raw.parts.map((p) => [p.part_num, p]));
  return { ...raw, colors, byId, byPart };
}

export function colorsForPalette(catalog, palette) {
  if (!palette || palette === "all") return catalog.colors;
  const list = catalog.colors.filter((c) => c.groups.includes(palette));
  return list.length ? list : catalog.colors;
}

export function nearestColor(rgb, colors) {
  const lab = rgbToLab(rgb[0], rgb[1], rgb[2]);
  let best = colors[0];
  let bestD = Infinity;
  for (const c of colors) {
    const dL = lab[0] - c.lab[0];
    const dA = lab[1] - c.lab[1];
    const dB = lab[2] - c.lab[2];
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

export function quantizeGrid(occ, rgb, colors) {
  const n = occ.length;
  const color = new Int16Array(n);
  color.fill(-1);
  const cache = new Map();
  for (let i = 0; i < n; i++) {
    if (!occ[i]) continue;
    const r = rgb[i * 3];
    const g = rgb[i * 3 + 1];
    const b = rgb[i * 3 + 2];
    const key = (r << 16) | (g << 8) | b;
    let id = cache.get(key);
    if (id === undefined) {
      id = nearestColor([r, g, b], colors).id;
      cache.set(key, id);
    }
    color[i] = id;
  }
  return color;
}
