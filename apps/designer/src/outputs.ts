/** Write a finished run to disk: design file for clients, seller lists, renders and metrics. */
import fs from "node:fs";
import path from "node:path";
import { generateInstructions, optimize, runChecks, toBrickLinkXml, toCsv, toDesignFile, toLDraw } from "@imagidraft/engine";
import type { HeadlessRenderer } from "@imagidraft/render";
import type { RunResult } from "./loop.ts";

export interface RunSummary {
  description: string;
  mode: string;
  theme?: string;
  finished: boolean;
  stopReason: string;
  turns: number;
  toolCalls: number;
  renders: number;
  partSearches: number;
  seconds: number;
  usage: RunResult["usage"];
  costUsd: number;
  pieces: number;
  totalUsd: number;
  checksOk: boolean;
  errors: number;
  warnings: number;
  optimizer: string[];
}

export async function writeRun(dir: string, r: RunResult, meta: { description: string; mode: string; theme?: string }, renderer: HeadlessRenderer | null): Promise<RunSummary> {
  fs.mkdirSync(dir, { recursive: true });
  const { model: m, report } = optimize(r.session.model);
  m.meta.brief = r.brief;
  m.meta.theme = meta.theme;
  const design = toDesignFile(m);
  fs.writeFileSync(path.join(dir, "design.json"), JSON.stringify(design, null, 1));
  const steps = generateInstructions(m).steps.map((s) => s.parts);
  const base = m.list().filter((p) => p.part === "3811" || p.part === "3867").map((p) => p.uid);
  fs.writeFileSync(path.join(dir, "model.ldr"), toLDraw(m, base.length ? [base, ...steps] : steps));
  fs.writeFileSync(path.join(dir, "bricklink.xml"), toBrickLinkXml(m, { includeBaseplate: true }));
  fs.writeFileSync(path.join(dir, "parts.csv"), toCsv(m));
  if (renderer && m.size) fs.writeFileSync(path.join(dir, "render.png"), await renderer.render(m.list(), { cell: 512, columns: 2 }));
  fs.writeFileSync(path.join(dir, "transcript.json"), JSON.stringify({ brief: r.brief, turns: r.turns }, null, 1));
  const checks = runChecks(m);
  const summary: RunSummary = {
    description: meta.description,
    mode: meta.mode,
    theme: meta.theme,
    finished: r.finished,
    stopReason: r.stopReason,
    turns: r.turns.length,
    toolCalls: r.turns.reduce((s, t) => s + t.tools.length, 0),
    renders: r.session.renders,
    partSearches: r.session.searches,
    seconds: Math.round(r.ms / 100) / 10,
    usage: r.usage,
    costUsd: Math.round(r.costUsd * 10000) / 10000,
    pieces: design.stats.pieces,
    totalUsd: design.stats.totalUsd,
    checksOk: checks.ok,
    errors: checks.errors.length,
    warnings: checks.warnings.length,
    optimizer: report.passes,
  };
  fs.writeFileSync(path.join(dir, "metrics.json"), JSON.stringify(summary, null, 1));
  return summary;
}
