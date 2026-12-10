/**
 * Eval rubric (0..1):
 *   checks 0.25  - no check errors (minus 0.02 per warning, at most -0.1)
 *   parts  0.20  - share of expected feature families present
 *   size   0.15  - piece count in range (half) and price within budget (half)
 *   look   0.40  - Claude-graded resemblance from the final render, 1..5 -> 0..1
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { getPart } from "@imagidraft/parts";
import type { Model, CheckReport } from "@imagidraft/engine";
import { MODEL, type Usage } from "../loop.ts";

export interface EvalCase {
  id: string;
  prompt: string;
  features: string[];
  pieces: [number, number];
  budgetUsd: number;
  theme?: string;
}

/** Which part categories/tags count as each feature. */
export const FEATURES: Record<string, (cat: string, tags: string[]) => boolean> = {
  window: (c) => c === "window",
  door: (c) => c === "door-frame" || c === "door",
  garage: (c, t) => c === "door-frame" || c === "arch" || t.includes("garage"),
  opening: (c) => c === "door-frame" || c === "arch" || c === "window",
  roof: (c) => c.startsWith("slope") || c === "curved",
  arch: (c) => c === "arch",
  round: (c) => c === "round" || c === "cone",
  cone: (c) => c === "cone",
  tower: (c, t) => c === "round" || t.includes("tower"),
  fence: (c) => c === "fence",
  plant: (c) => c === "plant",
  tile: (c) => c === "tile",
  wing: (c) => c === "wedge" || c.startsWith("slope") || c === "curved",
  glass: (c, t) => c === "glass" || t.includes("glass"),
};

export interface Score {
  checks: number;
  parts: number;
  size: number;
  look: number | null;
  total: number;
  missingFeatures: string[];
  grader?: { score: number; recognizable: boolean; missing: string[]; comment: string };
}

export function autoScore(c: EvalCase, model: Model, checks: CheckReport, pieces: number, totalUsd: number, gap = { garageGapOk: false }): Omit<Score, "look" | "total"> {
  const present = new Set<string>();
  for (const p of model.list()) {
    const def = getPart(p.part);
    for (const [f, test] of Object.entries(FEATURES)) if (test(def.category, def.tags)) present.add(f);
  }
  if (gap.garageGapOk) present.add("garage");
  const missing = c.features.filter((f) => !present.has(f));
  const checksScore = checks.ok ? Math.max(0, 1 - Math.min(0.1, 0.02 * checks.warnings.length) / 0.25) : 0;
  const inRange = pieces >= c.pieces[0] && pieces <= c.pieces[1];
  const inBudget = totalUsd <= c.budgetUsd;
  return {
    checks: checksScore,
    parts: c.features.length ? (c.features.length - missing.length) / c.features.length : 1,
    size: (inRange ? 0.5 : 0) + (inBudget ? 0.5 : 0),
    missingFeatures: missing,
  };
}

/**
 * How sophisticated the part usage is (reported next to the score, not in it):
 *  distinct    - number of different part ids
 *  special     - share of pieces that are not plain bricks, plates or tiles
 *  detail      - share of pieces placed one by one (place_parts), not by macros
 */
export function sophistication(model: Model): { distinct: number; special: number; detail: number } {
  const list = model.list().filter((p) => getPart(p.part).category !== "baseplate");
  if (!list.length) return { distinct: 0, special: 0, detail: 0 };
  const basic = (id: string) => {
    const d = getPart(id);
    return (d.category === "brick" || d.category === "plate" || d.category === "tile") && d.cells.length === d.size.w * d.size.d * d.size.h && d.render.kind === "cells";
  };
  return {
    distinct: new Set(list.map((p) => p.part)).size,
    special: Math.round((list.filter((p) => !basic(p.part)).length / list.length) * 100) / 100,
    detail: Math.round((list.filter((p) => p.group === "detail").length / list.length) * 100) / 100,
  };
}

export function combine(s: Omit<Score, "total">): number {
  const look = s.look ?? 0;
  return Math.round((0.25 * s.checks + 0.2 * s.parts + 0.15 * s.size + 0.4 * look) * 1000) / 1000;
}

const Grade = z.object({
  score: z.number().int().min(1).max(5).describe("1 = does not look like the description, 3 = recognisable with problems, 5 = clearly and charmingly the described set"),
  recognizable: z.boolean(),
  missing: z.array(z.string()).describe("Features a child would expect that are missing"),
  comment: z.string().describe("One or two sentences"),
});

/** Claude grades the final render against the description (low effort, structured output). */
export async function gradeLook(client: Anthropic, description: string, png: Buffer): Promise<{ grade: z.infer<typeof Grade>; usage: Usage }> {
  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: "low", format: zodOutputFormat(Grade) },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } },
          {
            type: "text",
            text: `These are four views (front-right, back-left, front, top) of a brick model a child asked for: "${description}". Grade how well the model looks like that description, judged as a buildable brick set (blocky shapes are expected). Be strict and consistent.`,
          },
        ],
      },
    ],
  });
  const u = res.usage;
  return {
    grade: res.parsed_output!,
    usage: { input: u.input_tokens, output: u.output_tokens, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 },
  };
}
