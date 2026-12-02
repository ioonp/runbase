// USD per 1M tokens (input, output). Used for cost estimates in logs and evals.
// null = unknown → cost is reported as "—".
// Nebius: Token Factory organization prices page, standard (non-batch, non-fast) tier, eu-north1,
// read 2026-12-02. Anthropic: list price.
export const PRICES: Record<string, { in: number; out: number } | null> = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5 }, // Anthropic list price (prompts ≤100K tokens)
  "claude-sonnet-5-5": { in: 2, out: 10 }, // Anthropic list price (gold-label drafting only)
  "Qwen/Qwen3-30B-A3B-Instruct-2507": { in: 0.1, out: 0.3 }, // Token Factory, valid from 01 Nov 2025
  "nvidia/nemotron-3-super-120b-a12b": { in: 0.3, out: 0.9 }, // Token Factory, valid from 01 Mar 2026
  "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B": { in: 0.06, out: 0.24 }, // Token Factory, valid from 01 Jan 2026
};

/** USD for the given token counts, or null if the model's price isn't filled in. */
export function costUSD(model: string, inputTokens: number, outputTokens: number): number | null {
  const p = PRICES[model];
  if (!p) return null;
  return (inputTokens * p.in + outputTokens * p.out) / 1e6;
}
