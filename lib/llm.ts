// One JSON-returning LLM call, routed to Nebius (OpenAI-compatible) or Anthropic (official SDK).
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { nebius } from "./clients";
import { model, provider, PRICES, type Role } from "./config";

export type LLMResult<T> = { data: T; model: string; tokIn: number; tokOut: number; ms: number };

let anthropicClient: Anthropic | null = null;

export async function jsonCall<T>(opts: {
  role: Role;
  system: string;
  user: string;
  schema: z.ZodType<T>;
}): Promise<LLMResult<T>> {
  const m = model(opts.role);
  const t0 = Date.now();

  if (provider() === "anthropic") {
    anthropicClient ??= new Anthropic();
    const res = await anthropicClient.messages.parse({
      model: m,
      max_tokens: 16000,
      system: opts.system,
      messages: [{ role: "user", content: opts.user }],
      output_config: { effort: "low", format: zodOutputFormat(opts.schema) },
    });
    if (res.stop_reason === "refusal") throw new Error(`refusal: ${res.stop_details?.category ?? "unknown"}`);
    if (!res.parsed_output) throw new Error(`no parsed output (stop_reason=${res.stop_reason})`);
    return { data: res.parsed_output, model: m, tokIn: res.usage.input_tokens, tokOut: res.usage.output_tokens, ms: Date.now() - t0 };
  }

  const res = await nebius().chat.completions.create({
    model: m,
    messages: [
      { role: "system", content: opts.system },
      { role: "user", content: opts.user },
    ],
    response_format: { type: "json_object" },
    temperature: 0,
    max_tokens: 4000,
    ...(m.includes("gpt-oss") ? { reasoning_effort: "low" as const } : {}),
  });
  const content = res.choices[0].message.content ?? "";
  const data = opts.schema.parse(JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1)));
  return { data, model: m, tokIn: res.usage?.prompt_tokens ?? 0, tokOut: res.usage?.completion_tokens ?? 0, ms: Date.now() - t0 };
}

export const costUSD = (m: string, tokIn: number, tokOut: number) => {
  const p = PRICES[m] ?? { in: 0, out: 0 };
  return (tokIn * p.in + tokOut * p.out) / 1e6;
};
