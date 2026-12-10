import Anthropic from "@anthropic-ai/sdk";

/**
 * Anthropic client for the designer. Cloud sessions reserve ANTHROPIC_API_KEY
 * for Claude Code itself, so ImagiDraft reads IMAGIDRAFT_ANTHROPIC_API_KEY
 * first and falls back to ANTHROPIC_API_KEY (local machines). The key is
 * never logged.
 */
export function makeClient(): Anthropic {
  const apiKey = process.env.IMAGIDRAFT_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY || undefined;
  return new Anthropic(apiKey ? { apiKey } : {});
}

export function hasApiKey(): boolean {
  return !!(process.env.IMAGIDRAFT_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY);
}
