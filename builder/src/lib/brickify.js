/**
 * Pack a color grid into real bricks and plates.
 *
 * Independent of hamnaanaa/brickify (MIT). The approach follows that
 * project's published pattern: largest piece first on each layer,
 * seam direction flipped every layer so courses interlock, then a
 * stud-contact check. Anything not connected down to the ground gets
 * a 1x1 support column and the grid is packed again.
 */

function idx(nx, nz, x, y, z) {
  return (y * nz + z) * nx + x;
}

function orientations(part) {
  const out = [{ w: part.long, d: part.short, rot: 0, part }];
  if (part.long !== part.short) out.push({ w: part.short, d: part.long, rot: 1, part });
  return out;
}

function seamAlign(x, z, w, d, y0, pid, nx, nz) {
  if (y0 <= 0) return 0;
  let aligned = 0;
  const yb = y0 - 1;
  const below = (xx, zz) => pid[idx(nx, nz, xx, yb, zz)];
  if (x > 0) {
    for (let zz = z; zz < z + d; zz++) {
      if (below(x, zz) !== below(x - 1, zz)) aligned++;
    }
  }
  if (x + w < nx) {
    for (let zz = z; zz < z + d; zz++) {
      if (below(x + w - 1, zz) !== below(x + w, zz)) aligned++;
    }
  }
  if (z > 0) {
    for (let xx = x; xx < x + w; xx++) {
      if (below(xx, z) !== below(xx, z - 1)) aligned++;
    }
  }
  if (z + d < nz) {
    for (let xx = x; xx < x + w; xx++) {
      if (below(xx, z + d - 1) !== below(xx, z + d)) aligned++;
    }
  }
  return aligned;
}

function packSheet(mask, color, y0, h, pid, parts, nx, nz, catalog, parity) {
  const placed = new Int32Array(nx * nz);
  placed.fill(-1);
  const at2 = (x, z) => z * nx + x;
  const cands = [];
  for (const part of catalog.parts) {
    if (part.h !== h) continue;
    cands.push(...orientations(part));
  }
  const xs = [];
  const zs = [];
  for (let x = 0; x < nx; x++) xs.push(x);
  for (let z = 0; z < nz; z++) zs.push(z);
  const outer = parity === 0 ? zs : xs;
  const inner = parity === 0 ? xs : zs;
  for (const a of outer) {
    for (const b of inner) {
      const x = parity === 0 ? b : a;
      const z = parity === 0 ? a : b;
      if (!mask[at2(x, z)] || placed[at2(x, z)] >= 0) continue;
      const col = color[idx(nx, nz, x, y0, z)];
      let best = null;
      let bestScore = -Infinity;
      for (const c of cands) {
        if (x + c.w > nx || z + c.d > nz) continue;
        let ok = true;
        for (let zz = z; zz < z + c.d && ok; zz++) {
          for (let xx = x; xx < x + c.w; xx++) {
            if (!mask[at2(xx, zz)] || placed[at2(xx, zz)] >= 0) {
              ok = false;
              break;
            }
            if (color[idx(nx, nz, xx, y0, zz)] !== col) {
              ok = false;
              break;
            }
          }
        }
        if (!ok) continue;
        const area = c.w * c.d;
        const preferred = parity === 0 ? c.w >= c.d : c.d >= c.w;
        let score = preferred ? area * 2 : area;
        score -= seamAlign(x, z, c.w, c.d, y0, pid, nx, nz) * 0.5;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (!best) continue;
      const part = {
        id: parts.length,
        part_num: best.part.part_num,
        name: best.part.name,
        x0: x,
        z0: z,
        w: best.w,
        d: best.d,
        y0,
        h,
        colorId: col,
        rot: best.rot,
        support: false,
      };
      parts.push(part);
      for (let yy = y0; yy < y0 + h; yy++) {
        for (let zz = z; zz < z + best.d; zz++) {
          for (let xx = x; xx < x + best.w; xx++) {
            pid[idx(nx, nz, xx, yy, zz)] = part.id;
            if (yy === y0) placed[at2(xx, zz)] = part.id;
          }
        }
      }
    }
  }
}

function prepareGrid(color, nx, ny, nz, partsMode) {
  if (partsMode !== "bricks") return { color: new Int16Array(color), ny };
  let extraRows = 0;
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      let top = -1;
      for (let y = 0; y < ny; y++) {
        if (color[idx(nx, nz, x, y, z)] >= 0) top = y;
      }
      if (top < 0) continue;
      extraRows = Math.max(extraRows, (3 - ((top + 1) % 3)) % 3);
    }
  }
  const ny2 = ny + extraRows;
  const out = new Int16Array(nx * ny2 * nz);
  out.fill(-1);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      let top = -1;
      let topColor = -1;
      for (let y = 0; y < ny; y++) {
        const c = color[idx(nx, nz, x, y, z)];
        out[idx(nx, nz, x, y, z)] = c;
        if (c >= 0) {
          top = y;
          topColor = c;
        }
      }
      if (top < 0) continue;
      const need = (3 - ((top + 1) % 3)) % 3;
      for (let k = 1; k <= need; k++) out[idx(nx, nz, x, top + k, z)] = topColor;
    }
  }
  return { color: out, ny: ny2 };
}

export function packGrid(color, nx, ny, nz, catalog, partsMode) {
  const prepared = prepareGrid(color, nx, ny, nz, partsMode);
  const grid = prepared.color;
  ny = prepared.ny;
  const pid = new Int32Array(grid.length);
  pid.fill(-1);
  const parts = [];
  let bestPhase = 0;
  let bestCount = -1;
  if (partsMode !== "plates") {
    for (let phase = 0; phase < 3; phase++) {
      let count = 0;
      for (let y = phase; y + 2 < ny; y += 3) {
        for (let i = 0; i < nx * nz; i++) {
          const x = i % nx;
          const z = (i - x) / nx;
          const c = grid[idx(nx, nz, x, y, z)];
          if (c < 0) continue;
          if (grid[idx(nx, nz, x, y + 1, z)] === c && grid[idx(nx, nz, x, y + 2, z)] === c) count++;
        }
      }
      if (count > bestCount) {
        bestCount = count;
        bestPhase = phase;
      }
    }
  }
  const covered = new Uint8Array(grid.length);
  if (partsMode !== "plates") {
    for (let y0 = bestPhase; y0 + 2 < ny; y0 += 3) {
      const mask = new Uint8Array(nx * nz);
      let any = false;
      for (let z = 0; z < nz; z++) {
        for (let x = 0; x < nx; x++) {
          const c = grid[idx(nx, nz, x, y0, z)];
          if (c < 0) continue;
          if (covered[idx(nx, nz, x, y0, z)]) continue;
          if (grid[idx(nx, nz, x, y0 + 1, z)] !== c || grid[idx(nx, nz, x, y0 + 2, z)] !== c) continue;
          mask[z * nx + x] = 1;
          any = true;
        }
      }
      if (!any) continue;
      packSheet(mask, grid, y0, 3, pid, parts, nx, nz, catalog, y0 % 2);
      for (const p of parts) {
        if (p.y0 !== y0 || p.h !== 3) continue;
        for (let y = y0; y < y0 + 3; y++) {
          for (let z = p.z0; z < p.z0 + p.d; z++) {
            for (let x = p.x0; x < p.x0 + p.w; x++) covered[idx(nx, nz, x, y, z)] = 1;
          }
        }
      }
    }
  }
  if (partsMode !== "bricks") {
    for (let y0 = 0; y0 < ny; y0++) {
      const mask = new Uint8Array(nx * nz);
      let any = false;
      for (let z = 0; z < nz; z++) {
        for (let x = 0; x < nx; x++) {
          const i = idx(nx, nz, x, y0, z);
          if (grid[i] < 0 || covered[i]) continue;
          mask[z * nx + x] = 1;
          any = true;
        }
      }
      if (!any) continue;
      packSheet(mask, grid, y0, 1, pid, parts, nx, nz, catalog, y0 % 2);
    }
  }
  return { parts, pid, grid, nx, ny, nz };
}

export function findFloating(parts, nx, ny, nz) {
  const at = new Map();
  for (const p of parts) {
    for (let y = p.y0; y < p.y0 + p.h; y++) {
      for (let z = p.z0; z < p.z0 + p.d; z++) {
        for (let x = p.x0; x < p.x0 + p.w; x++) at.set(`${x},${y},${z}`, p.id);
      }
    }
  }
  const adj = new Map();
  const link = (a, b) => {
    if (a === b) return;
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
  };
  for (const p of parts) {
    if (p.y0 === 0) continue;
    for (let z = p.z0; z < p.z0 + p.d; z++) {
      for (let x = p.x0; x < p.x0 + p.w; x++) {
        const below = at.get(`${x},${p.y0 - 1},${z}`);
        if (below !== undefined) link(below, p.id);
      }
    }
  }
  const seen = new Set(parts.filter((p) => p.y0 === 0).map((p) => p.id));
  const q = [...seen];
  for (let head = 0; head < q.length; head++) {
    const next = adj.get(q[head]);
    if (!next) continue;
    for (const id of next) {
      if (seen.has(id)) continue;
      seen.add(id);
      q.push(id);
    }
  }
  return parts.filter((p) => !seen.has(p.id));
}

function dropSupports(color, nx, ny, nz, floating) {
  const added = [];
  const sorted = [...floating].sort((a, b) => a.y0 - b.y0);
  for (const p of sorted) {
    const x = p.x0 + Math.floor((p.w - 1) / 2);
    const z = p.z0 + Math.floor((p.d - 1) / 2);
    for (let y = p.y0 - 1; y >= 0; y--) {
      const i = idx(nx, nz, x, y, z);
      if (color[i] >= 0) break;
      color[i] = p.colorId;
      added.push([x, y, z]);
    }
  }
  return added;
}

export function buildModel(colorIn, nx, ny, nz, catalog, partsMode) {
  let packed = packGrid(colorIn, nx, ny, nz, catalog, partsMode);
  let color = packed.grid;
  ny = packed.ny;
  let supports = 0;
  const supportCells = [];
  for (let pass = 0; pass < 4; pass++) {
    const floating = findFloating(packed.parts, nx, ny, nz);
    if (!floating.length) break;
    const added = dropSupports(color, nx, ny, nz, floating);
    if (!added.length) break;
    supports += added.length;
    supportCells.push(...added);
    packed = packGrid(color, nx, ny, nz, catalog, partsMode);
    color = packed.grid;
    ny = packed.ny;
  }
  const cellKey = new Set(supportCells.map(([x, y, z]) => `${x},${y},${z}`));
  for (const p of packed.parts) {
    for (let y = p.y0; y < p.y0 + p.h && !p.support; y++) {
      for (let z = p.z0; z < p.z0 + p.d && !p.support; z++) {
        for (let x = p.x0; x < p.x0 + p.w; x++) {
          if (cellKey.has(`${x},${y},${z}`)) p.support = true;
        }
      }
    }
  }
  const floatingAfter = findFloating(packed.parts, nx, ny, nz);
  return {
    parts: packed.parts,
    color,
    nx,
    ny,
    nz,
    supports,
    floatingAfter,
  };
}

export function coverCount(parts) {
  let n = 0;
  for (const p of parts) n += p.w * p.d * p.h;
  return n;
}

export function hasOverlap(parts) {
  const seen = new Set();
  for (const p of parts) {
    for (let y = p.y0; y < p.y0 + p.h; y++) {
      for (let z = p.z0; z < p.z0 + p.d; z++) {
        for (let x = p.x0; x < p.x0 + p.w; x++) {
          const key = `${x},${y},${z}`;
          if (seen.has(key)) return true;
          seen.add(key);
        }
      }
    }
  }
  return false;
}
