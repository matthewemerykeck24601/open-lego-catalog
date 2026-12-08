/** Triangle meshes, boxes, and OBJ/MTL. Coordinates are Y-up. */

export function createMesh(gridUnits = "studs") {
  const pos = [];
  const col = [];
  return {
    gridUnits,
    addTri(a, b, c, rgb) {
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      col.push(rgb[0], rgb[1], rgb[2]);
    },
    addBox(min, max, rgb) {
      const [x0, y0, z0] = min;
      const [x1, y1, z1] = max;
      const v = [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x0, y1, z1],
      ];
      const faces = [
        [0, 2, 1],
        [0, 3, 2],
        [4, 5, 6],
        [4, 6, 7],
        [0, 1, 5],
        [0, 5, 4],
        [3, 7, 6],
        [3, 6, 2],
        [0, 4, 7],
        [0, 7, 3],
        [1, 2, 6],
        [1, 6, 5],
      ];
      for (const [i, j, k] of faces) this.addTri(v[i], v[j], v[k], rgb);
    },
    /** Triangular roof. Ridge runs along X at the middle of Z. */
    addPrismX(x0, x1, z0, z1, y0, y1, rgb) {
      const zm = (z0 + z1) / 2;
      const a = [x0, y0, z0];
      const b = [x1, y0, z0];
      const c = [x1, y0, z1];
      const d = [x0, y0, z1];
      const e = [x0, y1, zm];
      const f = [x1, y1, zm];
      this.addTri(a, c, b, rgb);
      this.addTri(a, d, c, rgb);
      this.addTri(a, b, f, rgb);
      this.addTri(a, f, e, rgb);
      this.addTri(d, f, c, rgb);
      this.addTri(d, e, f, rgb);
      this.addTri(a, e, d, rgb);
      this.addTri(b, c, f, rgb);
    },
    finish() {
      return {
        gridUnits,
        positions: Float32Array.from(pos),
        colors: Uint8Array.from(col),
        count: col.length / 3,
      };
    },
  };
}

export function meshBounds(mesh) {
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p[i + k]);
      max[k] = Math.max(max[k], p[i + k]);
    }
  }
  return { min, max };
}

export function meshColorVariance(mesh) {
  if (!mesh.count) return 0;
  let mean = [0, 0, 0];
  for (let i = 0; i < mesh.count; i++) {
    mean[0] += mesh.colors[i * 3];
    mean[1] += mesh.colors[i * 3 + 1];
    mean[2] += mesh.colors[i * 3 + 2];
  }
  mean = mean.map((v) => v / mesh.count);
  let acc = 0;
  for (let i = 0; i < mesh.count; i++) {
    for (let k = 0; k < 3; k++) {
      const d = mesh.colors[i * 3 + k] - mean[k];
      acc += d * d;
    }
  }
  return Math.sqrt(acc / (mesh.count * 3));
}

const MTL_NAME = "sample-house.mtl";

export function meshToObj(mesh) {
  const groups = new Map();
  for (let i = 0; i < mesh.count; i++) {
    const r = mesh.colors[i * 3];
    const g = mesh.colors[i * 3 + 1];
    const b = mesh.colors[i * 3 + 2];
    const key = `${r},${g},${b}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  let obj = "# lego-grid studs-plates\n";
  obj += `mtllib ${MTL_NAME}\n`;
  let mtl = "# colors for the sample house\n";
  let vcount = 0;
  let mi = 0;
  for (const [key, tris] of groups) {
    const name = `c${mi++}`;
    const [r, g, b] = key.split(",").map(Number);
    mtl += `newmtl ${name}\nKd ${(r / 255).toFixed(6)} ${(g / 255).toFixed(6)} ${(b / 255).toFixed(6)}\n\n`;
    obj += `usemtl ${name}\n`;
    for (const t of tris) {
      const base = t * 9;
      for (let k = 0; k < 3; k++) {
        const o = base + k * 3;
        obj += `v ${mesh.positions[o]} ${mesh.positions[o + 1]} ${mesh.positions[o + 2]}\n`;
      }
      vcount += 3;
      obj += `f ${vcount - 2} ${vcount - 1} ${vcount}\n`;
    }
  }
  return { obj, mtl, mtlName: MTL_NAME };
}

export function parseObj(objText, mtlText = "") {
  const kd = new Map();
  let cur = null;
  for (const line of mtlText.split(/\r?\n/)) {
    const bits = line.trim().split(/\s+/);
    if (bits[0] === "newmtl") cur = bits[1];
    else if (bits[0] === "Kd" && cur) {
      kd.set(cur, [
        Math.round(Number(bits[1]) * 255),
        Math.round(Number(bits[2]) * 255),
        Math.round(Number(bits[3]) * 255),
      ]);
    }
  }
  const verts = [];
  const pos = [];
  const col = [];
  let rgb = [180, 180, 180];
  let gridUnits = "world";
  for (const raw of objText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) {
      if (line.includes("lego-grid")) gridUnits = "studs";
      continue;
    }
    const bits = line.split(/\s+/);
    if (bits[0] === "v") {
      verts.push([Number(bits[1]), Number(bits[2]), Number(bits[3])]);
    } else if (bits[0] === "usemtl") {
      rgb = kd.get(bits[1]) || rgb;
    } else if (bits[0] === "f") {
      const ids = bits.slice(1).map((tok) => {
        const n = Number(tok.split("/")[0]);
        return n < 0 ? verts.length + n : n - 1;
      });
      for (let i = 1; i < ids.length - 1; i++) {
        const tri = [verts[ids[0]], verts[ids[i]], verts[ids[i + 1]]];
        for (const v of tri) pos.push(v[0], v[1], v[2]);
        col.push(rgb[0], rgb[1], rgb[2]);
      }
    }
  }
  return {
    gridUnits,
    positions: Float32Array.from(pos),
    colors: Uint8Array.from(col),
    count: col.length / 3,
  };
}
