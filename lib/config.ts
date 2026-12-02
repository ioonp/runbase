// LLM configuration. Provider comes from env LLM_PROVIDER ("anthropic" | "nebius", default "anthropic").
export type Provider = "anthropic" | "nebius";
export type Job = "intent" | "enrich" | "reply";

// Nebius Token Factory models — from the live GET /v1/models list (scripts/smoke.ts);
// must be on the hackathon's approved open-weight list.
export const SMALL_MODEL = "openai/gpt-oss-20b"; // enrich — PENDING approval check
export const NEMOTRON_MODEL = "TBD"; // intent + reply — PENDING live model list

// Anthropic stopgap: one model for every job.
export const ANTHROPIC_MODEL = "claude-haiku-5-5";

export const llmProvider = (): Provider => (process.env.LLM_PROVIDER === "nebius" ? "nebius" : "anthropic");

export function modelFor(job: Job, provider: Provider = llmProvider()): string {
  if (provider === "anthropic") return ANTHROPIC_MODEL;
  return job === "enrich" ? SMALL_MODEL : NEMOTRON_MODEL;
}

/** claude-* → anthropic, anything else → nebius (for explicit model overrides, e.g. evals). */
export const providerForModel = (model: string): Provider => (model.startsWith("claude-") ? "anthropic" : "nebius");

/** Enrichment cache file per provider/model, e.g. data/profiles.anthropic-claude-haiku-5-5.json */
export const profilesFileFor = (provider: Provider, model: string) =>
  `data/profiles.${provider}-${model.replace(/[^a-zA-Z0-9.]+/g, "-")}.json`;

/** The profiles file the app reads: env PROFILES_FILE, else the Anthropic stopgap cache. */
export const profilesFile = () => process.env.PROFILES_FILE || profilesFileFor("anthropic", ANTHROPIC_MODEL);

// USD per 1M tokens (input, output) — cost estimates only. Nebius prices are unverified guesses.
export const PRICES: Record<string, { in: number; out: number }> = {
  "openai/gpt-oss-20b": { in: 0.05, out: 0.2 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
};
