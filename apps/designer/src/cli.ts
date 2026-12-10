#!/usr/bin/env -S npx tsx
/**
 * Run the design loop for one description.
 *   npx tsx apps/designer/src/cli.ts "red fire station with two garage doors" --mode full --budget 50
 * Needs IMAGIDRAFT_ANTHROPIC_API_KEY (cloud sessions) or ANTHROPIC_API_KEY (local).
 */
import path from "node:path";
import { parseArgs } from "node:util";
import { HeadlessRenderer } from "@imagidraft/render";
import { ApiCaller, runDesign } from "./loop.ts";
import { writeRun } from "./outputs.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { theme: { type: "string" }, mode: { type: "string", default: "full" }, budget: { type: "string" }, out: { type: "string" }, "no-render": { type: "boolean", default: false }, quiet: { type: "boolean", default: false } },
});
const description = positionals.join(" ").trim();
if (!description) {
  console.error('usage: cli.ts "<set description>" [--theme city|knights|space|homes|racing|trains|pirates|ninjas] [--mode draft|full] [--budget 40] [--out dir]');
  process.exit(2);
}
const mode = values.mode === "draft" ? "draft" : "full";
const renderer = values["no-render"] ? null : new HeadlessRenderer();
const out = values.out ?? path.join("runs", `${new Date().toISOString().replace(/[:.]/g, "-")}-${mode}`);
try {
  const r = await runDesign({
    description,
    mode,
    budgetUsd: values.budget ? Number(values.budget) : undefined,
    theme: values.theme,
    renderer,
    caller: new ApiCaller(values.quiet ? undefined : (t) => process.stdout.write(t)),
    log: (l) => console.log(l),
  });
  const s = await writeRun(out, r, { description, mode, theme: values.theme }, renderer);
  console.log(JSON.stringify(s, null, 1));
  console.log(`wrote ${out}`);
} finally {
  await renderer?.close();
}
