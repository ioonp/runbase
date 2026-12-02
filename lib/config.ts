// Model IDs. Nebius is the target; Anthropic is a dev stopgap used only while NEBIUS_API_KEY is empty.
// Nebius IDs come from the live GET /v1/models list (see scripts/smoke.ts) and must be on the
// hackathon's approved open-weight list.
export const MODELS = {
  nebius: {
    SMALL_MODEL: "openai/gpt-oss-20b", // batch hotel enrichment — PENDING approval check
    NEMOTRON_MODEL: "TBD", // runtime intent parsing (Nemotron bounty) — PENDING live model list
  },
  anthropic: {
    SMALL_MODEL: "claude-haiku-5-5",
    NEMOTRON_MODEL: "claude-opus-5-5",
  },
} as const;

export type Provider = keyof typeof MODELS;
export type Role = keyof (typeof MODELS)["nebius"];

export const defaultProvider = (): Provider => (process.env.NEBIUS_API_KEY ? "nebius" : "anthropic");
export const model = (role: Role): string => MODELS[defaultProvider()][role];
export const providerFor = (modelId: string): Provider => (modelId.startsWith("claude-") ? "anthropic" : "nebius");

// USD per 1M tokens (input, output) — for cost estimates only. Nebius prices are unverified guesses.
export const PRICES: Record<string, { in: number; out: number }> = {
  "openai/gpt-oss-20b": { in: 0.05, out: 0.2 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
  "claude-opus-5-5": { in: 4, out: 20 },
};
