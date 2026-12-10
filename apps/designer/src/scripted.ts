/**
 * A scripted stand-in for the model: replays fixed tool calls through the
 * real loop. Used by tests and the offline demo (no API key, no cost).
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { ModelCaller } from "./loop.ts";

export type ScriptStep = { text?: string; calls: Array<{ name: string; input: unknown }> };

export class ScriptedCaller implements ModelCaller {
  private i = 0;
  constructor(private steps: ScriptStep[]) {}
  async next(): Promise<Anthropic.Beta.BetaMessage> {
    const step = this.steps[this.i++] ?? { text: "Done.", calls: [] };
    const content: any[] = [];
    if (step.text) content.push({ type: "text", text: step.text, citations: null });
    step.calls.forEach((c, k) => content.push({ type: "tool_use", id: `toolu_${this.i}_${k}`, name: c.name, input: c.input }));
    return {
      id: `msg_${this.i}`,
      type: "message",
      role: "assistant",
      model: "scripted",
      content,
      stop_reason: step.calls.length ? "tool_use" : "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    } as unknown as Anthropic.Beta.BetaMessage;
  }
}
