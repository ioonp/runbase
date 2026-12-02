// Model IDs. Nebius is the target; Anthropic is a stopgap used only while NEBIUS_API_KEY is empty.
// Nebius IDs come from the live GET /v1/models list (see scripts/smoke.ts).
export const MODELS = {
  nebius: {
    SMALL_MODEL: "openai/gpt-oss-20b", // batch hotel enrichment
    NEMOTRON_MODEL: "TBD", // runtime intent parsing (Nemotron bounty)
  },
  anthropic: {
    SMALL_MODEL: "claude-haiku-5-5",
    NEMOTRON_MODEL: "claude-opus-5-5", // stand-in until the Nebius key arrives
  },
} as const;

export type Provider = keyof typeof MODELS;
export type Role = keyof (typeof MODELS)["nebius"];

export const provider = (): Provider => (process.env.NEBIUS_API_KEY ? "nebius" : "anthropic");
export const model = (role: Role) => MODELS[provider()][role];

// USD per 1M tokens (input, output) — for cost estimates in logs only.
export const PRICES: Record<string, { in: number; out: number }> = {
  "openai/gpt-oss-20b": { in: 0.05, out: 0.2 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
  "claude-opus-5-5": { in: 4, out: 20 },
};
