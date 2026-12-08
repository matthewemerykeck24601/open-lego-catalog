/** Minimal GLB reader: positions, indices, vertex colors, base color. */

const JSON_TYPE = 0x4e4f534a;
const COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function readAccessor(json, bin, index) {
  const acc = json.accessors[index];
  const view = json.bufferViews[acc.bufferView];
  const start = (view.byteOffset || 0) + (acc.byteOffset || 0);
  const n = NCOMP[acc.type];
  const size = COMP[acc.componentType];
  const count = acc.count;
  const out = new Float32Array(count * n);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < n; k++) {
      const o = start + (i * n + k) * size;
      let value = 0;
      if (acc.componentType === 5126) value = dv.getFloat32(o, true);
      else if (acc.componentType === 5123) value = dv.getUint16(o, true);
      else if (acc.componentType === 5125) value = dv.getUint32(o, true);
      else if (acc.componentType === 5121) value = dv.getUint8(o);
      else if (acc.componentType === 5122) value = dv.getInt16(o, true);
      else value = dv.getInt8(o);
      out[i * n + k] = value;
    }
  }
  return out;
}

export function parseGlb(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error("Not a GLB file");
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset + 8 <= view.byteLength) {
    const len = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const data = new Uint8Array(buffer, offset + 8, len);
    if (type === JSON_TYPE) json = JSON.parse(new TextDecoder().decode(data));
    else if (!bin) bin = data;
    offset += 8 + len;
  }
  if (!json || !bin) throw new Error("GLB is missing JSON or BIN");
  const pos = [];
  const col = [];
  const meshes = json.meshes || [];
  for (const mesh of meshes) {
    for (const prim of mesh.primitives || []) {
      if (prim.mode && prim.mode !== 4) continue;
      const material = (json.materials || [])[prim.material] || {};
      const factor = material.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1];
      const base = [Math.round(factor[0] * 255), Math.round(factor[1] * 255), Math.round(factor[2] * 255)];
      const positions = readAccessor(json, bin, prim.attributes.POSITION);
      let indices = null;
      if (prim.indices !== undefined) indices = readAccessor(json, bin, prim.indices);
      let colors = null;
      if (prim.attributes.COLOR_0 !== undefined) colors = readAccessor(json, bin, prim.attributes.COLOR_0);
      const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(positions.length / 9);
      for (let t = 0; t < triCount; t++) {
        const ids = indices
          ? [indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2]]
          : [t * 3, t * 3 + 1, t * 3 + 2];
        for (const id of ids) {
          pos.push(positions[id * 3], positions[id * 3 + 1], positions[id * 3 + 2]);
        }
        let rgb = base;
        if (colors) {
          const id = ids[0];
          const comps = colors.length / (indices ? indices.length : positions.length / 3);
          const span = comps >= 3 ? Math.round(colors.length / (positions.length / 3)) : 3;
          const maxC = Math.max(colors[id * span], colors[id * span + 1] || 0, colors[id * span + 2] || 0);
          const scale = maxC > 1.01 ? 1 : 255;
          rgb = [
            Math.round(colors[id * span] * scale),
            Math.round(colors[id * span + 1] * scale),
            Math.round((colors[id * span + 2] || 0) * scale),
          ];
        }
        col.push(rgb[0], rgb[1], rgb[2]);
      }
    }
  }
  return {
    gridUnits: "world",
    positions: Float32Array.from(pos),
    colors: Uint8Array.from(col),
    count: col.length / 3,
  };
}

/** Browser helper: sample an embedded base-color texture onto triangles. */
export async function colorizeGlbTexture(buffer, mesh) {
  const view = new DataView(buffer);
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset + 8 <= view.byteLength) {
    const len = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const data = new Uint8Array(buffer, offset + 8, len);
    if (type === JSON_TYPE) json = JSON.parse(new TextDecoder().decode(data));
    else if (!bin) bin = data;
    offset += 8 + len;
  }
  const images = json.images || [];
  if (!images.length || typeof createImageBitmap === "undefined") return mesh;
  const imgDef = images[0];
  if (imgDef.bufferView === undefined) return mesh;
  const bv = json.bufferViews[imgDef.bufferView];
  const bytes = bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
  const blob = new Blob([bytes], { type: imgDef.mimeType || "image/png" });
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
  // Without UVs, leave material colors in place.
  const hasUv = (json.meshes || []).some((m) => (m.primitives || []).some((p) => p.attributes?.TEXCOORD_0 !== undefined));
  if (!hasUv) return mesh;
  const tinted = new Uint8Array(mesh.colors);
  let tri = 0;
  for (const gmesh of json.meshes || []) {
    for (const prim of gmesh.primitives || []) {
      if (!prim.attributes?.TEXCOORD_0 || (prim.mode && prim.mode !== 4)) continue;
      const uv = readAccessor(json, bin, prim.attributes.TEXCOORD_0);
      let indices = null;
      if (prim.indices !== undefined) indices = readAccessor(json, bin, prim.indices);
      const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(uv.length / 6);
      for (let t = 0; t < triCount; t++) {
        const id = indices ? indices[t * 3] : t * 3;
        const u = uv[id * 2];
        const v = uv[id * 2 + 1];
        const px = Math.min(bitmap.width - 1, Math.max(0, Math.floor(u * bitmap.width)));
        const py = Math.min(bitmap.height - 1, Math.max(0, Math.floor((1 - v) * bitmap.height)));
        const o = (py * bitmap.width + px) * 4;
        if (tri < mesh.count) {
          tinted[tri * 3] = pixels[o];
          tinted[tri * 3 + 1] = pixels[o + 1];
          tinted[tri * 3 + 2] = pixels[o + 2];
        }
        tri++;
      }
    }
  }
  return { ...mesh, colors: tinted };
}
