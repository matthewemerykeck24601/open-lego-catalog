/**
 * Solid voxelization at brick scale.
 * One cell is 1 stud in X/Z and 1 plate in Y (8 mm by 3.2 mm).
 * Closed meshes are filled with an even-odd slice test. Each color
 * group is filled on its own so neighboring pieces keep their colors.
 */

const PLATE_PER_STUD = 0.4;

function trianglesOf(mesh) {
  const tris = [];
  for (let i = 0; i < mesh.count; i++) {
    const b = i * 9;
    const p = mesh.positions;
    tris.push({
      a: [p[b], p[b + 1], p[b + 2]],
      b: [p[b + 3], p[b + 4], p[b + 5]],
      c: [p[b + 6], p[b + 7], p[b + 8]],
      rgb: [mesh.colors[i * 3], mesh.colors[i * 3 + 1], mesh.colors[i * 3 + 2]],
    });
  }
  return tris;
}

function transformTriangles(tris, mesh, opts) {
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) {
    for (const v of [t.a, t.b, t.c]) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], v[k]);
        max[k] = Math.max(max[k], v[k]);
      }
    }
  }
  const dx = Math.max(max[0] - min[0], 1e-6);
  const dy = Math.max(max[1] - min[1], 1e-6);
  const dz = Math.max(max[2] - min[2], 1e-6);
  let sx = 1;
  let sy = 1;
  let sz = 1;
  if (mesh.gridUnits === "studs") {
    const fit = Math.min(opts.studs / Math.max(dx, dz), opts.maxPlates / dy);
    const scale = fit < 1 ? fit : 1;
    sx = sz = scale;
    sy = scale;
  } else {
    const scaleXZ = opts.studs / Math.max(dx, dz);
    const plates = (dy * scaleXZ) / PLATE_PER_STUD;
    const scale = plates > opts.maxPlates ? (opts.maxPlates / dy) * PLATE_PER_STUD : scaleXZ;
    sx = sz = scale;
    sy = scale / PLATE_PER_STUD;
  }
  const map = (v) => [
    (v[0] - min[0]) * sx,
    (v[1] - min[1]) * sy,
    (v[2] - min[2]) * sz,
  ];
  return tris.map((t) => ({ ...t, a: map(t.a), b: map(t.b), c: map(t.c) }));
}

function edgeCross(p, q, level, axis) {
  const av = p[axis];
  const bv = q[axis];
  if (av === bv) return null;
  if ((av <= level && bv > level) || (bv <= level && av > level)) {
    const t = (level - av) / (bv - av);
    return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])];
  }
  return null;
}

/**
 * Fill the interior of one closed triangle soup.
 * Returns a list of [x, y, z] cell indices.
 */
export function fillTriangles(tris) {
  let maxX = 0;
  let maxY = 0;
  let maxZ = 0;
  for (const t of tris) {
    for (const v of [t.a, t.b, t.c]) {
      maxX = Math.max(maxX, v[0]);
      maxY = Math.max(maxY, v[1]);
      maxZ = Math.max(maxZ, v[2]);
    }
  }
  const nx = Math.max(1, Math.ceil(maxX - 1e-6));
  const ny = Math.max(1, Math.ceil(maxY - 1e-6));
  const nz = Math.max(1, Math.ceil(maxZ - 1e-6));
  const cells = [];
  for (let y = 0; y < ny; y++) {
    const level = y + 0.5;
    const segments = [];
    for (const t of tris) {
      const hits = [];
      const edges = [
        [t.a, t.b],
        [t.b, t.c],
        [t.c, t.a],
      ];
      for (const [p, q] of edges) {
        const hit = edgeCross(p, q, level, 1);
        if (hit) hits.push(hit);
      }
      if (hits.length >= 2) segments.push([hits[0], hits[1]]);
    }
    const rows = Array.from({ length: nz }, () => []);
    for (const [p, q] of segments) {
      for (let z = 0; z < nz; z++) {
        const zLine = z + 0.5;
        const hit = edgeCross([p[0], p[1], p[2]], [q[0], q[1], q[2]], zLine, 2);
        if (hit) rows[z].push(hit[0]);
      }
    }
    for (let z = 0; z < nz; z++) {
      const xs = rows[z].sort((a, b) => a - b);
      const uniq = [];
      for (const x of xs) {
        if (!uniq.length || Math.abs(x - uniq[uniq.length - 1]) > 1e-5) uniq.push(x);
      }
      for (let i = 0; i + 1 < uniq.length; i += 2) {
        const x0 = uniq[i];
        const x1 = uniq[i + 1];
        for (let x = 0; x < nx; x++) {
          const cx = x + 0.5;
          if (cx >= x0 && cx < x1) cells.push([x, y, z]);
        }
      }
    }
  }
  return { cells, nx, ny, nz };
}

function groupByColor(tris) {
  const groups = [];
  const index = new Map();
  for (const t of tris) {
    const key = `${t.rgb[0]},${t.rgb[1]},${t.rgb[2]}`;
    let g = index.get(key);
    if (!g) {
      g = { rgb: t.rgb, tris: [] };
      index.set(key, g);
      groups.push(g);
    }
    g.tris.push(t);
  }
  return groups;
}

export function voxelizeMesh(mesh, opts) {
  const tris = transformTriangles(trianglesOf(mesh), mesh, opts);
  let nx = 1;
  let ny = 1;
  let nz = 1;
  const stamps = [];
  for (const g of groupByColor(tris)) {
    const filled = fillTriangles(g.tris);
    nx = Math.max(nx, filled.nx);
    ny = Math.max(ny, filled.ny);
    nz = Math.max(nz, filled.nz);
    stamps.push({ rgb: g.rgb, cells: filled.cells });
  }
  // A little headroom if a later group extends the bounds.
  let maxX = nx;
  let maxY = ny;
  let maxZ = nz;
  for (const s of stamps) {
    for (const [x, y, z] of s.cells) {
      maxX = Math.max(maxX, x + 1);
      maxY = Math.max(maxY, y + 1);
      maxZ = Math.max(maxZ, z + 1);
    }
  }
  nx = maxX;
  ny = maxY;
  nz = maxZ;
  const occ = new Uint8Array(nx * ny * nz);
  const rgb = new Uint8Array(nx * ny * nz * 3);
  const at = (x, y, z) => (y * nz + z) * nx + x;
  for (const s of stamps) {
    for (const [x, y, z] of s.cells) {
      const i = at(x, y, z);
      occ[i] = 1;
      rgb[i * 3] = s.rgb[0];
      rgb[i * 3 + 1] = s.rgb[1];
      rgb[i * 3 + 2] = s.rgb[2];
    }
  }
  return { nx, ny, nz, occ, rgb };
}

export function countOcc(grid) {
  let n = 0;
  for (let i = 0; i < grid.occ.length; i++) if (grid.occ[i]) n++;
  return n;
}

/** Drop deep interior cells. Keeps a shell and a solid floor. */
export function hollowGrid(grid, thickness, basePlates) {
  const { nx, ny, nz, occ, rgb } = grid;
  const at = (x, y, z) => (y * nz + z) * nx + x;
  const dist = new Int16Array(occ.length);
  dist.fill(-1);
  const q = [];
  for (let y = 0; y < ny; y++) {
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const i = at(x, y, z);
        if (!occ[i]) continue;
        let exposed = x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1;
        if (!exposed) {
          exposed =
            !occ[at(x - 1, y, z)] ||
            !occ[at(x + 1, y, z)] ||
            !occ[at(x, y - 1, z)] ||
            !occ[at(x, y + 1, z)] ||
            !occ[at(x, y, z - 1)] ||
            !occ[at(x, y, z + 1)];
        }
        if (exposed) {
          dist[i] = 1;
          q.push(i);
        }
      }
    }
  }
  for (let head = 0; head < q.length; head++) {
    const i = q[head];
    const y = Math.floor(i / (nx * nz));
    const rem = i - y * nx * nz;
    const z = Math.floor(rem / nx);
    const x = rem - z * nx;
    const next = dist[i] + 1;
    const nbs = [
      [x - 1, y, z],
      [x + 1, y, z],
      [x, y - 1, z],
      [x, y + 1, z],
      [x, y, z - 1],
      [x, y, z + 1],
    ];
    for (const [xx, yy, zz] of nbs) {
      if (xx < 0 || yy < 0 || zz < 0 || xx >= nx || yy >= ny || zz >= nz) continue;
      const j = at(xx, yy, zz);
      if (!occ[j] || dist[j] !== -1) continue;
      dist[j] = next;
      q.push(j);
    }
  }
  const outOcc = new Uint8Array(occ.length);
  const outRgb = new Uint8Array(rgb.length);
  for (let i = 0; i < occ.length; i++) {
    if (!occ[i]) continue;
    const y = Math.floor(i / (nx * nz));
    if (y < basePlates || (dist[i] !== -1 && dist[i] <= thickness)) {
      outOcc[i] = 1;
      outRgb[i * 3] = rgb[i * 3];
      outRgb[i * 3 + 1] = rgb[i * 3 + 1];
      outRgb[i * 3 + 2] = rgb[i * 3 + 2];
    }
  }
  return { nx, ny, nz, occ: outOcc, rgb: outRgb };
}

/** Recolor surface cells from a front-view picture, then bleed inward. */
export function paintFromImage(grid, image) {
  const { nx, ny, nz, occ } = grid;
  const rgb = new Uint8Array(grid.rgb);
  const at = (x, y, z) => (y * nz + z) * nx + x;
  const surface = new Uint8Array(occ.length);
  for (let y = 0; y < ny; y++) {
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const i = at(x, y, z);
        if (!occ[i]) continue;
        const exposed =
          x === 0 ||
          y === 0 ||
          z === 0 ||
          x === nx - 1 ||
          y === ny - 1 ||
          z === nz - 1 ||
          !occ[at(Math.max(0, x - 1), y, z)] ||
          !occ[at(Math.min(nx - 1, x + 1), y, z)] ||
          !occ[at(x, Math.max(0, y - 1), z)] ||
          !occ[at(x, Math.min(ny - 1, y + 1), z)] ||
          !occ[at(x, y, Math.max(0, z - 1))] ||
          !occ[at(x, y, Math.min(nz - 1, z + 1))];
        if (!exposed) continue;
        surface[i] = 1;
        const u = (x + 0.5) / nx;
        const v = 1 - (y + 0.5) / ny;
        const px = Math.min(image.w - 1, Math.max(0, Math.floor(u * image.w)));
        const py = Math.min(image.h - 1, Math.max(0, Math.floor(v * image.h)));
        const o = (py * image.w + px) * 4;
        rgb[i * 3] = image.data[o];
        rgb[i * 3 + 1] = image.data[o + 1];
        rgb[i * 3 + 2] = image.data[o + 2];
      }
    }
  }
  const q = [];
  const seen = new Uint8Array(occ.length);
  for (let i = 0; i < occ.length; i++) {
    if (surface[i]) {
      seen[i] = 1;
      q.push(i);
    }
  }
  for (let head = 0; head < q.length; head++) {
    const i = q[head];
    const y = Math.floor(i / (nx * nz));
    const rem = i - y * nx * nz;
    const z = Math.floor(rem / nx);
    const x = rem - z * nx;
    const nbs = [
      [x - 1, y, z],
      [x + 1, y, z],
      [x, y - 1, z],
      [x, y + 1, z],
      [x, y, z - 1],
      [x, y, z + 1],
    ];
    for (const [xx, yy, zz] of nbs) {
      if (xx < 0 || yy < 0 || zz < 0 || xx >= nx || yy >= ny || zz >= nz) continue;
      const j = at(xx, yy, zz);
      if (!occ[j] || seen[j]) continue;
      seen[j] = 1;
      rgb[j * 3] = rgb[i * 3];
      rgb[j * 3 + 1] = rgb[i * 3 + 1];
      rgb[j * 3 + 2] = rgb[i * 3 + 2];
      q.push(j);
    }
  }
  return { nx, ny, nz, occ, rgb };
}

export function smoothGrid(grid, passes) {
  const { nx, ny, nz, occ } = grid;
  let rgb = grid.rgb;
  const at = (x, y, z) => (y * nz + z) * nx + x;
  for (let pass = 0; pass < passes; pass++) {
    const next = new Uint8Array(rgb);
    for (let y = 0; y < ny; y++) {
      for (let z = 0; z < nz; z++) {
        for (let x = 0; x < nx; x++) {
          const i = at(x, y, z);
          if (!occ[i]) continue;
          const counts = new Map();
          const nbs = [
            [x - 1, y, z],
            [x + 1, y, z],
            [x, y - 1, z],
            [x, y + 1, z],
            [x, y, z - 1],
            [x, y, z + 1],
          ];
          for (const [xx, yy, zz] of nbs) {
            if (xx < 0 || yy < 0 || zz < 0 || xx >= nx || yy >= ny || zz >= nz) continue;
            const j = at(xx, yy, zz);
            if (!occ[j]) continue;
            const key = `${rgb[j * 3]},${rgb[j * 3 + 1]},${rgb[j * 3 + 2]}`;
            counts.set(key, (counts.get(key) || 0) + 1);
          }
          let best = null;
          let bestN = 0;
          for (const [key, n] of counts) {
            if (n > bestN) {
              bestN = n;
              best = key;
            }
          }
          const own = `${rgb[i * 3]},${rgb[i * 3 + 1]},${rgb[i * 3 + 2]}`;
          const ownN = counts.get(own) || 0;
          if (best && best !== own && ownN <= 1 && bestN >= 4) {
            const [r, g, b] = best.split(",").map(Number);
            next[i * 3] = r;
            next[i * 3 + 1] = g;
            next[i * 3 + 2] = b;
          }
        }
      }
    }
    rgb = next;
  }
  return { nx, ny, nz, occ, rgb };
}

/** Column relief from a picture, used when there is no 3D mesh. */
export function reliefFromImage(image, opts) {
  const studs = opts.studs;
  const depth = Math.max(8, Math.round(studs * 0.65));
  const nx = studs;
  const nz = depth;
  const ny = Math.min(opts.maxPlates, 16);
  const occ = new Uint8Array(nx * ny * nz);
  const rgb = new Uint8Array(nx * ny * nz * 3);
  const at = (x, y, z) => (y * nz + z) * nx + x;
  for (let x = 0; x < nx; x++) {
    for (let z = 0; z < nz; z++) {
      const u = (x + 0.5) / nx;
      const v = (z + 0.5) / nz;
      const px = Math.min(image.w - 1, Math.max(0, Math.floor(u * image.w)));
      const py = Math.min(image.h - 1, Math.max(0, Math.floor(v * image.h)));
      const o = (py * image.w + px) * 4;
      const r = image.data[o];
      const g = image.data[o + 1];
      const b = image.data[o + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const lum = (r + g + b) / (3 * 255);
      const background = lum > 0.92 && sat < 0.12;
      if (background) continue;
      const h = Math.max(2, Math.min(ny, 2 + Math.round((1 - lum) * (ny - 2))));
      for (let y = 0; y < h; y++) {
        const i = at(x, y, z);
        occ[i] = 1;
        rgb[i * 3] = r;
        rgb[i * 3 + 1] = g;
        rgb[i * 3 + 2] = b;
      }
    }
  }
  return { nx, ny, nz, occ, rgb };
}
