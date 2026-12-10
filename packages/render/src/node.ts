/**
 * Headless renderer: Playwright Chromium + three.js. One browser per
 * process; each render() call draws a grid of views into a PNG.
 */
import { buildSync } from "esbuild";
import path from "node:path";
import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright-core";
import { COLORS, getPart } from "@imagidraft/parts";
import type { Placement } from "@imagidraft/engine";
import type { RenderColor, RenderPart, ViewSpec } from "./scene.ts";

const here = path.dirname(new URL(import.meta.url).pathname);

let bundle: string | null = null;
function getBundle(): string {
  if (bundle) return bundle;
  const r = buildSync({ entryPoints: [path.join(here, "browser-entry.ts")], bundle: true, format: "iife", write: false, platform: "browser", target: "es2020", minify: true });
  bundle = r.outputFiles[0].text;
  return bundle;
}

function chromiumPath(): string | undefined {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const root = "/opt/pw-browsers";
  if (!fs.existsSync(root)) return undefined;
  const dir = fs.readdirSync(root).find((d) => /^chromium-\d+$/.test(d));
  if (!dir) return undefined;
  for (const sub of ["chrome-linux64/chrome", "chrome-linux/chrome"]) {
    const p = path.join(root, dir, sub);
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

export interface RenderOptions {
  views?: ViewSpec[];
  cell?: number;
  columns?: number;
}

export class HeadlessRenderer {
  private browser: Browser | null = null;
  private page: Page | null = null;

  async init() {
    if (this.page) return;
    this.browser = await chromium.launch({ executablePath: chromiumPath(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
    this.page = await this.browser.newPage();
    await this.page.setContent("<!doctype html><html><body></body></html>");
    await this.page.addScriptTag({ content: getBundle() });
  }

  async render(placements: Placement[], opts: RenderOptions = {}): Promise<Buffer> {
    await this.init();
    const parts: Record<string, RenderPart> = {};
    for (const p of placements) {
      if (parts[p.part]) continue;
      const d = getPart(p.part);
      parts[p.part] = { id: d.id, category: d.category, size: d.size, cells: d.cells, studs: d.studs, sideStuds: d.sideStuds, render: d.render as RenderPart["render"] };
    }
    const colors: Record<number, RenderColor> = {};
    for (const c of COLORS) colors[c.id] = { id: c.id, rgb: c.rgb, transparent: c.transparent };
    const dataUrl = await this.page!.evaluate((payload) => window.__render(payload), {
      placements: placements.map((p) => ({ uid: p.uid, part: p.part, color: p.color, x: p.x, y: p.y, z: p.z, rot: p.rot })),
      parts,
      colors,
      views: opts.views,
      cell: opts.cell ?? 400,
      columns: opts.columns ?? 2,
    });
    return Buffer.from(dataUrl.split(",")[1], "base64");
  }

  async close() {
    await this.browser?.close();
    this.browser = null;
    this.page = null;
  }
}
