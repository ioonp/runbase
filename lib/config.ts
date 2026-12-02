// LLM configuration. Provider comes from env LLM_PROVIDER ("nebius" | "anthropic", default "nebius").
export type Provider = "anthropic" | "nebius";
export type Job = "intent" | "enrich" | "reply";

// Nebius Token Factory models — from the live GET /v1/models list (scripts/smoke.ts);
// must be on the hackathon's approved open-weight list.
export const SMALL_MODEL = "Qwen/Qwen3-30B-A3B-Instruct-2507"; // enrich: open-weight (Apache-2.0), 3B active, fast
export const NEMOTRON_MODEL = "nvidia/nemotron-3-super-120b-a12b"; // intent + agent turns: NVIDIA open model

// Anthropic fallback (dev / eval baseline): one model for every job.
export const ANTHROPIC_MODEL = "claude-haiku-5-5";

export const llmProvider = (): Provider => (process.env.LLM_PROVIDER === "anthropic" ? "anthropic" : "nebius");

export function modelFor(job: Job, provider: Provider = llmProvider()): string {
  if (provider === "anthropic") return ANTHROPIC_MODEL;
  return job === "enrich" ? SMALL_MODEL : NEMOTRON_MODEL;
}

/** claude-* → anthropic, anything else → nebius (for explicit model overrides, e.g. evals). */
export const providerForModel = (model: string): Provider => (model.startsWith("claude-") ? "anthropic" : "nebius");

/** Enrichment cache file per provider/model, e.g. data/profiles.anthropic-claude-haiku-5-5.json */
export const profilesFileFor = (provider: Provider, model: string) =>
  `data/profiles.${provider}-${model.replace(/[^a-zA-Z0-9.]+/g, "-")}.json`;

/** Production enrichment: Nemotron Super scored best on the gold set (F1 0.87, 1% bad quotes vs Qwen's 22%). */
export const PROFILES_MODEL = NEMOTRON_MODEL;

/** The profiles file the app reads: env PROFILES_FILE, else the production enrichment cache. */
export const profilesFile = () => process.env.PROFILES_FILE || profilesFileFor("nebius", PROFILES_MODEL);
