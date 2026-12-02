// The only place that talks to an LLM provider. Everything else calls complete().
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { llmProvider, modelFor, providerForModel, type Job, type Provider } from "./config";
export { costUSD } from "./prices";

export type Effort = "low" | "medium" | "high";
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type Completion = {
  text: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  model: string;
  provider: Provider;
};

/** JSON job whose output still didn't parse after one retry. */
export class InvalidJSONError extends Error {}

const NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1/";
const JSON_ONLY = "Respond with a single JSON object only. No prose, no code fences.";

let anthropic: Anthropic | null = null;
let nebius: OpenAI | null = null;

/** Strips code fences / surrounding prose and returns the first {...} block. */
export function extractJSON(text: string): string {
  const unfenced = text.replace(/```(?:json)?/gi, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  return start >= 0 && end > start ? unfenced.slice(start, end + 1) : unfenced.trim();
}

export function parseJSON<T = unknown>(text: string): T {
  return JSON.parse(extractJSON(text)) as T;
}

async function callAnthropic(model: string, messages: ChatMessage[], json: boolean, effort: Effort) {
  anthropic ??= new Anthropic();
  const system = [...messages.filter((m) => m.role === "system").map((m) => m.content), ...(json ? [JSON_ONLY] : [])].join("\n\n");
  const res = await anthropic.messages.create({
    model,
    max_tokens: 16000,
    ...(system ? { system } : {}),
    messages: messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    output_config: { effort },
  });
  if (res.stop_reason === "refusal") throw new Error(`refusal: ${res.stop_details?.category ?? "unknown"}`);
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return { text, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
}

async function callNebius(model: string, messages: ChatMessage[], json: boolean, effort: Effort) {
  nebius ??= new OpenAI({ baseURL: NEBIUS_BASE_URL, apiKey: process.env.NEBIUS_API_KEY });
  // One leading system message (some models, e.g. Gemma, reject consecutive system turns)
  const system = [...messages.filter((m) => m.role === "system").map((m) => m.content), ...(json ? [JSON_ONLY] : [])].join("\n\n");
  const msgs = [...(system ? [{ role: "system" as const, content: system }] : []), ...messages.filter((m) => m.role !== "system")];
  const base = {
    model,
    messages: msgs,
    temperature: 0,
    max_tokens: 4000,
    ...(model.includes("gpt-oss") ? { reasoning_effort: effort } : {}),
  };
  let res;
  try {
    res = await nebius.chat.completions.create(json ? { ...base, response_format: { type: "json_object" } } : base);
  } catch (e) {
    // JSON mode not supported by this model → fall back to prompt-only JSON
    if (json && e instanceof OpenAI.BadRequestError) res = await nebius.chat.completions.create(base);
    else throw e;
  }
  return {
    text: res.choices[0]?.message?.content ?? "",
    inputTokens: res.usage?.prompt_tokens ?? 0,
    outputTokens: res.usage?.completion_tokens ?? 0,
  };
}

/**
 * One LLM call. For json jobs the returned text is a parseable JSON object string
 * (fences stripped; one retry on parse failure, then InvalidJSONError).
 * `model` overrides the configured model (provider inferred from it) — used by evals.
 */
export async function complete(opts: {
  job: Job;
  messages: ChatMessage[];
  json: boolean;
  model?: string;
  effort?: Effort; // default "low" (latency); gold labelling uses "high"
}): Promise<Completion> {
  const provider = opts.model ? providerForModel(opts.model) : llmProvider();
  const model = opts.model ?? modelFor(opts.job, provider);
  const call = provider === "anthropic" ? callAnthropic : callNebius;

  const t0 = Date.now();
  let inputTokens = 0, outputTokens = 0, text = "";
  for (let attempt = 1; attempt <= (opts.json ? 2 : 1); attempt++) {
    const r = await call(model, opts.messages, opts.json, opts.effort ?? "low");
    inputTokens += r.inputTokens;
    outputTokens += r.outputTokens;
    text = r.text;
    if (!opts.json) break;
    try {
      text = JSON.stringify(parseJSON(r.text));
      break;
    } catch {
      if (attempt === 2) {
        logCall({ job: opts.job, provider, model, latencyMs: Date.now() - t0, inputTokens, outputTokens, ok: false });
        throw new InvalidJSONError(`${provider}/${model} returned invalid JSON twice`);
      }
    }
  }
  const out = { text, latencyMs: Date.now() - t0, inputTokens, outputTokens, model, provider };
  logCall({ job: opts.job, provider, model, latencyMs: out.latencyMs, inputTokens, outputTokens, ok: true });
  return out;
}

function logCall(e: { job: Job; provider: Provider; model: string; latencyMs: number; inputTokens: number; outputTokens: number; ok: boolean }) {
  console.log(`[llm] ${JSON.stringify(e)}`);
}

/** GET /v1/models on Nebius Token Factory (for picking model IDs). */
export async function listNebiusModels(): Promise<string[]> {
  nebius ??= new OpenAI({ baseURL: NEBIUS_BASE_URL, apiKey: process.env.NEBIUS_API_KEY });
  const res = await nebius.models.list();
  return res.data.map((m) => m.id).sort();
}
