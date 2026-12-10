/**
 * Browser entry for the headless renderer: draws a grid of labelled views
 * into one PNG. Bundled with esbuild and injected into a blank page.
 */
import * as THREE from "three";
import { DEFAULT_VIEWS, addLights, buildScene, cameraFor, type RenderColor, type RenderPart, type RenderPlacement, type ViewSpec } from "./scene.ts";

export interface RenderPayload {
  placements: RenderPlacement[];
  parts: Record<string, RenderPart>;
  colors: Record<number, RenderColor>;
  views?: ViewSpec[];
  cell: number; // pixel size of one view
  columns: number;
  highlight?: string[];
}

declare global {
  interface Window {
    __render: (p: RenderPayload) => string;
  }
}

window.__render = (payload: RenderPayload) => {
  const views = payload.views ?? DEFAULT_VIEWS;
  const cols = Math.min(payload.columns, views.length);
  const rows = Math.ceil(views.length / cols);
  const cell = payload.cell;
  const gl = document.createElement("canvas");
  gl.width = cell;
  gl.height = cell;
  const renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(cell, cell, false);
  renderer.setClearColor(0xeef2f6, 1);

  const scene = new THREE.Scene();
  addLights(scene);
  const { group, box } = buildScene(payload.placements, payload.parts, payload.colors);
  scene.add(group);

  const out = document.createElement("canvas");
  out.width = cols * cell;
  out.height = rows * cell;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  views.forEach((v, i) => {
    const cam = cameraFor(v, box.isEmpty() ? new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 1, 1)) : box, 1);
    renderer.render(scene, cam);
    const cx = (i % cols) * cell;
    const cy = Math.floor(i / cols) * cell;
    ctx.drawImage(gl, cx, cy);
    ctx.strokeStyle = "#c5ccd4";
    ctx.strokeRect(cx + 0.5, cy + 0.5, cell - 1, cell - 1);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillRect(cx + 6, cy + 6, 9 * v.label.length + 14, 24);
    ctx.fillStyle = "#1d2733";
    ctx.font = "bold 15px sans-serif";
    ctx.fillText(v.label, cx + 13, cy + 23);
  });
  renderer.dispose();
  return out.toDataURL("image/png");
};
