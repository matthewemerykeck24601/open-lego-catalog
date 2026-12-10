/**
 * The design loop: Claude (set designer) calls engine tools until it
 * finishes. Manual streaming loop on our own server because every tool is
 * our own geometry code, and we need per-turn usage, images in tool results
 * and hard limits on turns.
 */
import Anthropic from "@anthropic-ai/sdk";
import { makeClient } from "./client.ts";
import { DesignSession, toolDefinitions, type ToolOutcome } from "./tools.ts";
import { systemPrompt, themePrompt, userPrompt, type DesignMode } from "./prompt.ts";
import type { HeadlessRenderer } from "@imagidraft/render";

export const MODEL = "claude-opus-5-5";

/** USD per million tokens for the model above (from the claude-api skill's pricing table). */
export const PRICES = { input: 4, output: 20, cacheWrite5m: 5, cacheRead: 0.2 };

export interface Usage {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export function costUsd(u: Usage): number {
  return (u.input * PRICES.input + u.output * PRICES.output + u.cacheWrite * PRICES.cacheWrite5m + u.cacheRead * PRICES.cacheRead) / 1e6;
}

export interface ModeConfig {
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  maxTurns: number;
  maxTokens: number;
}

export const MODES: Record<DesignMode, ModeConfig> = {
  draft: { effort: "low", maxTurns: 8, maxTokens: 16000 },
  full: { effort: "high", maxTurns: 40, maxTokens: 32000 },
};

export interface TurnLog {
  turn: number;
  ms: number;
  usage: Usage;
  stop: string | null;
  text: string;
  tools: Array<{ name: string; input: unknown; ok: boolean; result: string }>;
}

export interface RunResult {
  session: DesignSession;
  finished: boolean;
  stopReason: string;
  turns: TurnLog[];
  usage: Usage;
  costUsd: number;
  ms: number;
  brief: string;
}

/** Anything that returns the next assistant message: the real API or a scripted stand-in. */
export interface ModelCaller {
  next(req: { system: string[]; tools: ReturnType<typeof toolDefinitions>; messages: Anthropic.Beta.BetaMessageParam[]; mode: ModeConfig }): Promise<Anthropic.Beta.BetaMessage>;
}

export class ApiCaller implements ModelCaller {
  private client = makeClient();
  constructor(private onText?: (t: string) => void) {}

  async next(req: Parameters<ModelCaller["next"]>[0]): Promise<Anthropic.Beta.BetaMessage> {
    const tools: Anthropic.Beta.BetaTool[] = req.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.input_schema as Anthropic.Beta.BetaTool.InputSchema,
      eager_input_streaming: true,
    }));
    for (let attempt = 0; ; attempt++) {
      const stream = this.client.beta.messages.stream({
        model: MODEL,
        max_tokens: req.mode.maxTokens,
        // Main prompt and theme block each get a cache breakpoint, so the main
        // prompt's cache is shared across themes.
        system: req.system.map((text) => ({ type: "text" as const, text, cache_control: { type: "ephemeral" as const } })),
        tools,
        messages: req.messages,
        thinking: { type: "adaptive" },
        output_config: { effort: req.mode.effort },
        // cache the growing conversation too (last cacheable block)
        cache_control: { type: "ephemeral" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
      if (this.onText) stream.on("text", (d) => this.onText!(d));
      try {
        return await stream.finalMessage();
      } catch (e) {
        // A tool input that could not be parsed (eager streaming) or a dropped
        // connection: re-issue the turn. API errors are not retried here (the
        // SDK already retries what it can).
        if (e instanceof Anthropic.APIError || attempt >= 2) throw e;
      }
    }
  }
}

export interface RunOptions {
  description: string;
  mode: DesignMode;
  budgetUsd?: number;
  /** Theme id from @imagidraft/parts THEMES (city, knights, space...). */
  theme?: string;
  renderer: HeadlessRenderer | null;
  caller: ModelCaller;
  log?: (line: string) => void;
}

export async function runDesign(o: RunOptions): Promise<RunResult> {
  const t0 = Date.now();
  const mode = MODES[o.mode];
  const session = new DesignSession(o.renderer, { title: o.description, description: o.description, budgetUsd: o.budgetUsd, theme: o.theme });
  const system = [systemPrompt(), themePrompt(o.theme)];
  const tools = toolDefinitions();
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: userPrompt(o.description, o.mode, o.budgetUsd) }];
  const usage: Usage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
  const turns: TurnLog[] = [];
  let finished = false;
  let stopReason = "max_turns";
  let brief = "";
  const log = o.log ?? (() => {});

  for (let turn = 1; turn <= mode.maxTurns; turn++) {
    const ts = Date.now();
    const msg = await o.caller.next({ system, tools, messages, mode });
    const u: Usage = {
      input: msg.usage.input_tokens ?? 0,
      output: msg.usage.output_tokens ?? 0,
      cacheWrite: msg.usage.cache_creation_input_tokens ?? 0,
      cacheRead: msg.usage.cache_read_input_tokens ?? 0,
    };
    usage.input += u.input;
    usage.output += u.output;
    usage.cacheWrite += u.cacheWrite;
    usage.cacheRead += u.cacheRead;
    const text = msg.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n");
    if (!brief && text.trim()) brief = text.trim();
    const tl: TurnLog = { turn, ms: Date.now() - ts, usage: u, stop: msg.stop_reason, text, tools: [] };
    turns.push(tl);
    log(`turn ${turn}: ${msg.stop_reason}, in ${u.input}+${u.cacheRead}r+${u.cacheWrite}w, out ${u.output}, ${tl.ms} ms`);

    messages.push({ role: "assistant", content: msg.content as Anthropic.Beta.BetaContentBlockParam[] });

    if (msg.stop_reason === "refusal") {
      stopReason = "refusal";
      break;
    }
    if (msg.stop_reason === "pause_turn") continue;
    const calls = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (msg.stop_reason === "max_tokens") {
      // Never run tools on a truncated input.
      messages.push({ role: "user", content: calls.map((c) => ({ type: "tool_result" as const, tool_use_id: c.id, is_error: true, content: "Your output hit max_tokens before this call finished. Make smaller calls." })) });
      if (!calls.length) messages.push({ role: "user", content: "Continue." });
      continue;
    }
    if (!calls.length) {
      if (finished) break;
      // Ended without finish_design: nudge once, then stop.
      if (turns.filter((t) => !t.tools.length).length >= 2) {
        stopReason = "end_turn";
        break;
      }
      messages.push({ role: "user", content: "Keep going with the tools, and call finish_design when the model is done." });
      continue;
    }
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const c of calls) {
      const out: ToolOutcome = await session.call(c.name, c.input);
      const textOut = out.content.filter((x) => x.type === "text").map((x) => x.text).join("\n");
      tl.tools.push({ name: c.name, input: c.input, ok: !out.isError, result: textOut.slice(0, 2000) });
      log(`  ${c.name} ${out.isError ? "ERR" : "ok"}: ${textOut.split("\n")[0].slice(0, 160)}`);
      results.push({
        type: "tool_result",
        tool_use_id: c.id,
        is_error: out.isError || undefined,
        content: out.content.map((x) =>
          x.type === "image" ? { type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: x.data! } } : { type: "text" as const, text: x.text! },
        ),
      });
      if (out.finished) finished = true;
    }
    messages.push({ role: "user", content: results });
    if (finished) {
      stopReason = "finished";
      break;
    }
  }
  return { session, finished, stopReason, turns, usage, costUsd: costUsd(usage), ms: Date.now() - t0, brief };
}
