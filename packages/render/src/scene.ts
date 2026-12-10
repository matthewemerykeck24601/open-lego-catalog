/**
 * Build a three.js scene from placements and part definitions. Runs in the
 * browser (web app, headless renderer); the iOS app has its own RealityKit
 * renderer reading the same design file and parts library.
 *
 * World units: 1 unit = 1 stud (8 mm) on x/z; 1 plate = 0.4 units on y.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface RenderPart {
  id: string;
  category: string;
  size: { w: number; d: number; h: number };
  cells: Array<[number, number, number]>;
  studs: Array<[number, number, number]>;
  /** Studs on a side face (headlight bricks, brackets): drawn pointing outward. */
  sideStuds?: Array<[number, number, number]>;
  render: { kind: string; profile?: Array<[number, number]>; topRadius?: number; style?: string; door?: boolean; openH?: number };
}

export interface RenderColor {
  id: number;
  rgb: string;
  transparent?: boolean;
}

export interface RenderPlacement {
  uid: string;
  part: string;
  color: number;
  x: number;
  y: number;
  z: number;
  rot: number;
}

export const PLATE = 0.4;
const STUD_R = 0.3;
const STUD_H = 0.2;
const GAP = 0.015;

function shapeGeometry(def: RenderPart): THREE.BufferGeometry {
  const { w, d, h } = def.size;
  const r = def.render;
  const H = h * PLATE;
  switch (r.kind) {
    case "slope": {
      const shape = new THREE.Shape();
      const pts = r.profile!;
      // Shape x = -z so that rotating +90° about y maps extrusion onto +x.
      shape.moveTo(-pts[0][0], pts[0][1] * PLATE);
      for (const [z, y] of pts.slice(1)) shape.lineTo(-z, y * PLATE);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: w - 2 * GAP, bevelEnabled: false });
      g.rotateY(Math.PI / 2);
      g.translate(GAP - w / 2, 0, -d / 2);
      return g;
    }
    case "cylinder": {
      const g = new THREE.CylinderGeometry(w / 2 - GAP, w / 2 - GAP, H - GAP, 24);
      g.translate(0, H / 2, 0);
      return g;
    }
    case "cone": {
      const g = new THREE.CylinderGeometry((w / 2) * (r.topRadius ?? 0.3), w / 2 - GAP, H - GAP, 24);
      g.translate(0, H / 2, 0);
      return g;
    }
    case "dome": {
      const base = new THREE.CylinderGeometry(w / 2 - GAP, w / 2 - GAP, H * 0.35, 24);
      base.translate(0, H * 0.175, 0);
      const top = new THREE.SphereGeometry(w / 2 - GAP, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      top.scale(1, (H * 0.65) / (w / 2), 1);
      top.translate(0, H * 0.35, 0);
      return mergeGeometries([base.toNonIndexed(), top.toNonIndexed()])!;
    }
    case "arch": {
      const shape = new THREE.Shape();
      const hw = w / 2 - GAP;
      shape.moveTo(-hw, 0);
      shape.lineTo(hw, 0);
      shape.lineTo(hw, H - GAP);
      shape.lineTo(-hw, H - GAP);
      shape.closePath();
      const a = w / 2 - 1;
      const top = (r.openH ?? 2) * PLATE;
      const b = Math.min(a, top * 0.7);
      const hole = new THREE.Path();
      hole.moveTo(-a, 0);
      hole.lineTo(-a, top - b);
      hole.absellipse(0, top - b, a, b, Math.PI, 0, true, 0);
      hole.lineTo(a, 0);
      hole.closePath();
      shape.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(shape, { depth: d - 2 * GAP, bevelEnabled: false, curveSegments: 16 });
      g.translate(0, 0, -d / 2 + GAP);
      return g;
    }
    case "frame": {
      const t = 0.22;
      const sill = r.door ? 0.06 : 0.3;
      const pieces: THREE.BufferGeometry[] = [];
      const box = (bw: number, bh: number, x: number, y: number) => {
        const g = new THREE.BoxGeometry(bw, bh, d - 2 * GAP);
        g.translate(x, y, 0);
        pieces.push(g.toNonIndexed());
      };
      box(t, H - GAP, -w / 2 + t / 2 + GAP, H / 2);
      box(t, H - GAP, w / 2 - t / 2 - GAP, H / 2);
      box(w - 2 * GAP, t, 0, H - t / 2 - GAP);
      box(w - 2 * GAP, sill, 0, sill / 2);
      return mergeGeometries(pieces)!;
    }
    case "glass": {
      const g = new THREE.BoxGeometry(w - 0.3, H - 0.3, 0.08);
      g.translate(0, H / 2, 0);
      return g;
    }
    case "door": {
      const g = new THREE.BoxGeometry(w - 0.35, H - 0.3, 0.2);
      g.translate(0, H / 2 + 0.05, 0);
      return g;
    }
    case "bar": {
      const g = new THREE.CylinderGeometry(0.08, 0.12, H, 8);
      g.translate(0, H / 2, 0);
      return g;
    }
    case "plant": {
      if (r.style === "pine") {
        const parts: THREE.BufferGeometry[] = [];
        const trunk = new THREE.CylinderGeometry(0.25, 0.3, H * 0.2, 8);
        trunk.translate(0, H * 0.1, 0);
        parts.push(trunk.toNonIndexed());
        for (let i = 0; i < 3; i++) {
          const c = new THREE.ConeGeometry((w / 2) * (1 - i * 0.25), H * 0.35, 10);
          c.translate(0, H * (0.32 + i * 0.22), 0);
          parts.push(c.toNonIndexed());
        }
        return mergeGeometries(parts)!;
      }
      if (r.style === "flower") {
        const g = new THREE.SphereGeometry(0.4, 10, 6);
        g.scale(1, 0.5, 1);
        g.translate(0, H, 0);
        return g;
      }
      const g = new THREE.SphereGeometry(w / 2, 14, 10);
      g.scale(1, H / w, 1);
      g.translate(0, H / 2, 0);
      return g;
    }
    default: {
      // union of cells: one box per vertical run in each column
      const cols = new Map<string, number[]>();
      for (const [x, y, z] of def.cells) {
        const k = `${x},${z}`;
        if (!cols.has(k)) cols.set(k, []);
        cols.get(k)!.push(y);
      }
      const boxes: THREE.BufferGeometry[] = [];
      // merge whole rectangular parts into one box for clean edges
      if (def.cells.length === w * d * h) {
        const g = new THREE.BoxGeometry(w - 2 * GAP, H - GAP, d - 2 * GAP);
        g.translate(0, H / 2, 0);
        return g;
      }
      for (const [k, ys] of cols) {
        const [x, z] = k.split(",").map(Number);
        ys.sort((a, b) => a - b);
        let start = ys[0];
        let prev = ys[0];
        const flush = () => {
          const n = prev - start + 1;
          const g = new THREE.BoxGeometry(1, n * PLATE, 1);
          g.translate(x + 0.5 - w / 2, (start + n / 2) * PLATE, z + 0.5 - d / 2);
          boxes.push(g.toNonIndexed());
        };
        for (const y of ys.slice(1)) {
          if (y !== prev + 1) {
            flush();
            start = y;
          }
          prev = y;
        }
        flush();
      }
      const g = mergeGeometries(boxes)!;
      g.scale((w - 2 * GAP) / w, 1, (d - 2 * GAP) / d);
      return g;
    }
  }
}

export interface SceneResult {
  group: THREE.Group;
  box: THREE.Box3;
}

export function buildScene(placements: RenderPlacement[], parts: Record<string, RenderPart>, colors: Record<number, RenderColor>): SceneResult {
  const group = new THREE.Group();
  const geoCache = new Map<string, THREE.BufferGeometry>();
  const edgeCache = new Map<string, THREE.BufferGeometry>();
  const matCache = new Map<number, THREE.Material>();
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28 });
  const studMats = new Map<number, THREE.Matrix4[]>();

  const material = (cid: number) => {
    let m = matCache.get(cid);
    if (!m) {
      const c = colors[cid];
      const col = new THREE.Color(`#${c?.rgb ?? "888888"}`);
      m = c?.transparent
        ? new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: 0.62, roughness: 0.05, metalness: 0.1, emissive: col.clone().multiplyScalar(0.15) })
        : new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, metalness: 0 });
      matCache.set(cid, m);
    }
    return m;
  };

  for (const p of placements) {
    const def = parts[p.part];
    if (!def) continue;
    let geo = geoCache.get(def.id);
    if (!geo) {
      geo = shapeGeometry(def);
      geoCache.set(def.id, geo);
      edgeCache.set(def.id, new THREE.EdgesGeometry(geo, 25));
    }
    const swap = p.rot === 90 || p.rot === 270;
    const w = swap ? def.size.d : def.size.w;
    const d = swap ? def.size.w : def.size.d;
    const holder = new THREE.Group();
    holder.position.set(p.x + w / 2, p.y * PLATE, p.z + d / 2);
    holder.rotation.y = (-p.rot * Math.PI) / 180;
    holder.userData = { part: true, base: def.category === "baseplate", uid: p.uid };
    const mesh = new THREE.Mesh(geo, material(p.color));
    holder.add(mesh);
    if (def.category !== "baseplate") holder.add(new THREE.LineSegments(edgeCache.get(def.id)!, edgeMat));
    holder.updateMatrixWorld(true);
    // studs as instances
    const list = studMats.get(p.color) ?? [];
    for (const [sx, sy, sz] of def.studs) {
      const m = new THREE.Matrix4().makeTranslation(sx - def.size.w / 2, sy * PLATE + STUD_H / 2, sz - def.size.d / 2);
      list.push(new THREE.Matrix4().multiplyMatrices(holder.matrixWorld, m));
    }
    studMats.set(p.color, list);
    // side studs: point along the outward normal of the face they sit on
    for (const [sx, sy, sz] of def.sideStuds ?? []) {
      const { w, d } = def.size;
      const n = sz >= d ? [0, 0, 1] : sz <= 0 ? [0, 0, -1] : sx >= w ? [1, 0, 0] : [-1, 0, 0];
      const m = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(n[0], n[1], n[2])));
      m.setPosition(sx - w / 2 + (n[0] * STUD_H) / 2, sy * PLATE, sz - d / 2 + (n[2] * STUD_H) / 2);
      list.push(new THREE.Matrix4().multiplyMatrices(holder.matrixWorld, m));
    }
    group.add(holder);
  }
  const studGeo = new THREE.CylinderGeometry(STUD_R, STUD_R, STUD_H, 12);
  for (const [cid, mats] of studMats) {
    if (!mats.length) continue;
    const inst = new THREE.InstancedMesh(studGeo, material(cid), mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    group.add(inst);
  }
  // Frame the model, not the whole baseplate: box of non-base parts plus a margin.
  const box = new THREE.Box3();
  for (const c of group.children) if (c.userData.part && !c.userData.base) box.expandByObject(c);
  if (box.isEmpty()) box.setFromObject(group);
  else box.expandByVector(new THREE.Vector3(1.5, 0, 1.5));
  return { group, box };
}

export interface ViewSpec {
  label: string;
  azimuth: number; // degrees; 0 = from the front (+z), 90 = from the east (+x)
  elevation: number; // degrees
}

export const DEFAULT_VIEWS: ViewSpec[] = [
  { label: "front-right", azimuth: 35, elevation: 30 },
  { label: "back-left", azimuth: 215, elevation: 30 },
  { label: "front", azimuth: 0, elevation: 0 },
  { label: "top", azimuth: 0, elevation: 89.9 },
];

export function cameraFor(view: ViewSpec, box: THREE.Box3, aspect: number): THREE.OrthographicCamera {
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1);
  const az = (view.azimuth * Math.PI) / 180;
  const el = (view.elevation * Math.PI) / 180;
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const cam = new THREE.OrthographicCamera(-radius * aspect, radius * aspect, radius, -radius, 0.1, radius * 10);
  cam.position.copy(center).addScaledVector(dir, radius * 4);
  cam.up.set(0, 1, 0);
  if (view.elevation > 89) cam.up.set(0, 0, -1);
  cam.lookAt(center);
  // tighten the frame to the projected box
  cam.updateMatrixWorld(true);
  const pts: THREE.Vector3[] = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z).applyMatrix4(cam.matrixWorldInverse));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  let hw = (Math.max(...xs) - Math.min(...xs)) / 2;
  let hh = (Math.max(...ys) - Math.min(...ys)) / 2;
  if (hw / hh > aspect) hh = hw / aspect;
  else hw = hh * aspect;
  const pad = 1.08;
  cam.left = cx - hw * pad;
  cam.right = cx + hw * pad;
  cam.top = cy + hh * pad;
  cam.bottom = cy - hh * pad;
  cam.updateProjectionMatrix();
  return cam;
}

export function addLights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(30, 60, 45);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xffffff, 0.5);
  fill.position.set(-40, 20, -30);
  scene.add(fill);
}
