// USD per 1M tokens (input, output). Used for cost estimates in logs and evals.
// null = unknown → cost is reported as "—" until filled in.
export const PRICES: Record<string, { in: number; out: number } | null> = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5 }, // Anthropic list price (prompts ≤100K tokens)
  "claude-sonnet-5-5": { in: 2, out: 10 }, // Anthropic list price (gold-label drafting only)
  "openai/gpt-oss-20b": null, // TODO: fill from Nebius Token Factory pricing
  // TODO: add the Nemotron model ID from lib/config.ts with its Nebius price
};

/** USD for the given token counts, or null if the model's price isn't filled in. */
export function costUSD(model: string, inputTokens: number, outputTokens: number): number | null {
  const p = PRICES[model];
  if (!p) return null;
  return (inputTokens * p.in + outputTokens * p.out) / 1e6;
}
