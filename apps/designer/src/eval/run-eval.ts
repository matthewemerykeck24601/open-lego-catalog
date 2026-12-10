/**
 * Run the eval: design each case, score it, write a summary.
 *   npx tsx apps/designer/src/eval/run-eval.ts --limit 3 --mode full
 *   npx tsx apps/designer/src/eval/run-eval.ts --cases fire-station,space-shuttle
 * Costs money: every case is a full design loop plus one grading call.
 */
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { hasApiKey, makeClient } from "../client.ts";
import { HeadlessRenderer } from "@imagidraft/render";
import { fromDesignFile, runChecks } from "@imagidraft/engine";
import { ApiCaller, costUsd, runDesign } from "../loop.ts";
import { writeRun } from "../outputs.ts";
import { autoScore, combine, gradeLook, sophistication, type EvalCase } from "./score.ts";

const { values } = parseArgs({
  options: {
    cases: { type: "string" },
    limit: { type: "string" },
    mode: { type: "string", default: "full" },
    out: { type: "string" },
    "max-usd": { type: "string", default: "10" },
    "no-grade": { type: "boolean", default: false },
    "no-theme": { type: "boolean", default: false },
  },
});
const all: EvalCase[] = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../eval/cases.json"), "utf8")).cases;
let cases = values.cases ? all.filter((c) => values.cases!.split(",").includes(c.id)) : all;
if (values.limit) cases = cases.slice(0, Number(values.limit));
const mode = values.mode === "draft" ? "draft" : "full";
const maxUsd = Number(values["max-usd"]);
const out = values.out ?? path.join("runs", `eval-${new Date().toISOString().replace(/[:.]/g, "-")}-${mode}`);
fs.mkdirSync(out, { recursive: true });

if (!hasApiKey()) {
  console.error("Set IMAGIDRAFT_ANTHROPIC_API_KEY (cloud) or ANTHROPIC_API_KEY (local).");
  process.exit(2);
}
const client = makeClient();
const renderer = new HeadlessRenderer();
const rows: any[] = [];
let spent = 0;
try {
  for (const c of cases) {
    if (spent >= maxUsd) {
      console.log(`stopping: spent $${spent.toFixed(2)} >= --max-usd ${maxUsd}`);
      break;
    }
    console.log(`\n=== ${c.id}: ${c.prompt}`);
    const dir = path.join(out, c.id);
    try {
      const theme = values["no-theme"] ? undefined : c.theme;
      const r = await runDesign({ description: c.prompt, mode, budgetUsd: c.budgetUsd, theme, renderer, caller: new ApiCaller(), log: (l) => console.log(l) });
      const sum = await writeRun(dir, r, { description: c.prompt, mode, theme }, renderer);
      const model = fromDesignFile(JSON.parse(fs.readFileSync(path.join(dir, "design.json"), "utf8")));
      const checks = runChecks(model);
      const garageGapOk = c.features.includes("garage") && (r.turns.some((t) => t.tools.some((x) => JSON.stringify(x.input).includes('"gap"'))) ?? false);
      const auto = autoScore(c, model, checks, sum.pieces, sum.totalUsd, { garageGapOk });
      let look: number | null = null;
      let grader;
      let gradeCost = 0;
      if (!values["no-grade"] && fs.existsSync(path.join(dir, "render.png"))) {
        const g = await gradeLook(client, c.prompt, fs.readFileSync(path.join(dir, "render.png")));
        grader = g.grade;
        look = (g.grade.score - 1) / 4;
        gradeCost = costUsd(g.usage);
      }
      const score = { ...auto, look, grader, total: combine({ ...auto, look }), sophistication: sophistication(model) };
      fs.writeFileSync(path.join(dir, "score.json"), JSON.stringify(score, null, 1));
      spent += sum.costUsd + gradeCost;
      rows.push({ id: c.id, ...sum, gradeCostUsd: Math.round(gradeCost * 10000) / 10000, score });
      console.log(`score ${score.total} (checks ${auto.checks.toFixed(2)}, parts ${auto.parts.toFixed(2)}, size ${auto.size}, look ${look?.toFixed(2) ?? "-"}) design $${sum.costUsd.toFixed(3)} grade $${gradeCost.toFixed(3)} ${sum.seconds}s`);
    } catch (e) {
      console.error(`case ${c.id} failed:`, e);
      rows.push({ id: c.id, error: String(e) });
    }
    fs.writeFileSync(path.join(out, "results.json"), JSON.stringify(rows, null, 1));
  }
} finally {
  await renderer.close();
}

const ok = rows.filter((r) => !r.error);
const avg = (f: (r: any) => number) => (ok.length ? ok.reduce((s, r) => s + f(r), 0) / ok.length : 0);
const md = [
  `# Eval ${path.basename(out)} (${mode})`,
  "",
  "| case | theme | score | look | checks | parts | distinct | special | detail | searches | pieces | est. $ | turns | tools | renders | in tok | cache read | cache write | out tok | design $ | seconds |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...ok.map((r) => `| ${r.id} | ${r.theme ?? "-"} | ${r.score.total} | ${r.score.grader?.score ?? "-"} | ${r.errors ? `${r.errors} err` : "ok"} | ${r.score.missingFeatures.length ? `missing ${r.score.missingFeatures.join(", ")}` : "all"} | ${r.score.sophistication.distinct} | ${r.score.sophistication.special} | ${r.score.sophistication.detail} | ${r.partSearches} | ${r.pieces} | ${r.totalUsd} | ${r.turns} | ${r.toolCalls} | ${r.renders} | ${r.usage.input} | ${r.usage.cacheRead} | ${r.usage.cacheWrite} | ${r.usage.output} | ${r.costUsd.toFixed(3)} | ${r.seconds} |`),
  "",
  `Average score ${avg((r) => r.score.total).toFixed(3)}, design cost $${avg((r) => r.costUsd).toFixed(3)} per set, ${avg((r) => r.seconds).toFixed(0)} s per set. Total spent $${spent.toFixed(2)}.`,
  ...rows.filter((r) => r.error).map((r) => `- ${r.id} failed: ${r.error}`),
];
fs.writeFileSync(path.join(out, "summary.md"), md.join("\n") + "\n");
console.log("\n" + md.join("\n"));
