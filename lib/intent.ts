// Conversation → structured intent (job "intent" via complete()).
// parseConversation is used by /api/chat; parseBrief(brief, model?) is the single-turn form the evals use.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { complete, type ChatMessage } from "./llm";

export const MUST_HAVES = [
  "early_breakfast",
  "laundry",
  "sauna_or_pool",
  "gym_treadmill",
  "quiet",
  "near_promenade_or_park",
  "partner_friendly",
] as const;
export type MustHave = (typeof MUST_HAVES)[number];

/** Each user need maps to exactly one deterministic check in lib/checks.ts. */
export const CHECKS = [
  "near_start",
  "flat_loop",
  "trail_loop",
  "track",
  "early_breakfast",
  "quiet",
  "sauna_or_pool",
  "laundry",
  "gym_treadmill",
  "near_beach",
  "near_park_or_promenade",
  "partner_friendly",
  "under_budget",
  "other",
] as const;
export type CheckKind = (typeof CHECKS)[number];

const num = z.number().nullable().catch(null);
const RawIntentSchema = z.object({
  area: z.enum(["Lisbon", "Cascais"]).nullable().catch(null),
  nights: num,
  checkin: z.string().nullable().catch(null),
  adults: num,
  weekly_km: num,
  run_length_km: num,
  surface_pref: z.enum(["flat-paved", "trail", "track", "any"]).nullable().catch(null),
  needs_track: z.boolean().catch(false),
  race_start: z.boolean().catch(false),
  must_haves: z.array(z.enum(MUST_HAVES).catch("quiet")).catch([]),
  budget_per_night: num,
  needs: z
    .array(z.object({ label: z.string(), check: z.enum(CHECKS).catch("other") }))
    .catch([]),
});
export type RawIntent = z.infer<typeof RawIntentSchema>;

export type Need = { label: string; check: CheckKind };

export type Intent = {
  area: "Lisbon" | "Cascais" | null;
  nights: number;
  checkin: string;
  checkout: string;
  adults: number;
  weekly_km: number | null;
  run_length_km: number | null;
  surface_pref: "flat-paved" | "trail" | "track" | "any";
  needs_track: boolean;
  race_start: boolean;
  must_haves: MustHave[];
  budget_per_night: number | null;
  needs: Need[];
};

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export function nextFriday(today = new Date()) {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + (((5 - d.getUTCDay() + 7) % 7) || 7));
  return d;
}

export const intentSystem = () => `You maintain the search intent for a runner looking for a hotel in Lisbon or Cascais. Today is ${isoDate(new Date())}.
You get the conversation and the PREVIOUS intent (may be null). Return the UPDATED intent as JSON.
Follow-ups modify the previous intent; they never reset it. Keep every field the user didn't change.
- "cheaper" → lower budget_per_night by about 25% (if none, set 120).
- "add X" → add to must_haves and needs. "what about Cascais" → area "Cascais".
Fields (null when unknown):
- area: "Lisbon" | "Cascais" | null (null = both)
- nights, adults (a non-running partner counts), weekly_km, run_length_km (midpoint of a range)
- checkin: YYYY-MM-DD only if the user gives a date
- surface_pref: "flat-paved" (roads, promenades, riverside) | "trail" | "track" | "any"
- needs_track: true only if they want an athletics track
- race_start: true if they want to stay near a race start (Lisbon half marathon)
- must_haves: subset of ${MUST_HAVES.join(", ")}.
  beach/sea/river/park/views → near_promenade_or_park; non-running partner → partner_friendly; pool/spa/sauna → sauna_or_pool; gym/treadmill → gym_treadmill
- budget_per_night: max EUR per night
- needs: the user's own requirements, max 4, most important first. Each {"label": 1–3 word label in the user's words, sentence case, e.g. "Near start", "Early breakfast", "Quiet", "Under €180", "Sauna", "Trails", "Beach for partner"; "check": one of ${CHECKS.join(", ")}}.
  Beach → check "near_beach"; park/river/promenade/views → "near_park_or_promenade".
  Budget → check "under_budget" with label "Under €<budget>"; if there is a budget, always keep this need (drop another one instead). Use "other" only if nothing fits.`;

/** Deterministic defaults and clamping on top of the model's raw output. */
export function normalizeIntent(p: RawIntent): Intent {
  const nights = Math.max(1, Math.min(30, Math.round(p.nights ?? 3)));
  let checkinDate = p.checkin && /^\d{4}-\d{2}-\d{2}$/.test(p.checkin) ? new Date(p.checkin + "T00:00:00Z") : nextFriday();
  if (isNaN(+checkinDate) || checkinDate < new Date()) checkinDate = nextFriday();
  const checkout = new Date(checkinDate);
  checkout.setUTCDate(checkout.getUTCDate() + nights);
  const budget = p.budget_per_night && p.budget_per_night > 0 ? Math.round(p.budget_per_night) : null;
  const needs = p.needs
    .filter((n) => n.label.trim())
    .map((n) => {
      const t = n.label.trim().slice(0, 24);
      // sentence case, but keep currency/acronyms as written after the first word
      const label = t.charAt(0).toUpperCase() + t.slice(1).replace(/\b([A-Z])([a-z]+)/g, (_m, a: string, b: string) => a.toLowerCase() + b);
      return { label, check: n.check };
    })
    // keep the budget label in sync with the (possibly updated) budget
    .filter((n) => n.check !== "under_budget")
    .slice(0, budget ? 3 : 4);
  // a budget is always shown, as the last need
  if (budget) needs.push({ label: `Under €${budget}`, check: "under_budget" });
  return {
    area: p.area,
    nights,
    checkin: isoDate(checkinDate),
    checkout: isoDate(checkout),
    adults: Math.max(1, Math.min(4, Math.round(p.adults ?? 1))),
    weekly_km: p.weekly_km,
    run_length_km: p.run_length_km,
    surface_pref: p.surface_pref ?? "any",
    needs_track: p.needs_track,
    race_start: p.race_start,
    must_haves: [...new Set(p.must_haves)],
    budget_per_night: budget,
    needs,
  };
}

// ---------- reply (template: one short sentence, no numbers, no hotel claims) ----------

export function templateReply(intent: Intent, isFollowUp: boolean, hasResults: boolean): string {
  if (!hasResults) return "Nothing matched that. Try loosening one need.";
  if (isFollowUp) return "Updated with your changes.";
  if (intent.race_start) return "Here are stays for your race weekend.";
  if (intent.must_haves.includes("partner_friendly")) return "Here are stays that work for you both.";
  return "Here are stays that fit your runs.";
}

// ---------- logging ----------

const LOG_FILE = path.join(process.cwd(), "data", "logs", "intent.jsonl");

/** Appends to data/logs/intent.jsonl; on read-only hosts (Vercel) the stdout line is the log. */
export function logIntentCall(entry: Record<string, unknown>) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
  console.log(`[intent] ${line}`);
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, line + "\n");
  } catch {
    // read-only filesystem
  }
}

// ---------- entry points ----------

export async function parseConversation(
  messages: { role: "user" | "assistant"; content: string }[],
  previousIntent: Intent | null = null,
  model?: string,
) {
  const transcript = messages
    .slice(-12)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join("\n");
  const prompt: ChatMessage[] = [
    { role: "system", content: intentSystem() },
    {
      role: "user",
      content: `PREVIOUS INTENT:\n${previousIntent ? JSON.stringify(previousIntent) : "null"}\n\nCONVERSATION:\n${transcript}`,
    },
  ];
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  try {
    const r = await complete({ job: "intent", json: true, messages: prompt, model });
    const raw = RawIntentSchema.parse(JSON.parse(r.text));
    const intent = normalizeIntent(raw);
    logIntentCall({
      message: lastUser,
      turns: messages.length,
      had_previous: Boolean(previousIntent),
      provider: r.provider,
      model: r.model,
      ok: true,
      raw,
      intent,
      latency_ms: r.latencyMs,
      tokens_in: r.inputTokens,
      tokens_out: r.outputTokens,
    });
    return { intent, raw, completion: r };
  } catch (e) {
    logIntentCall({ message: lastUser, turns: messages.length, ok: false, error: (e as Error).message.slice(0, 300) });
    throw e;
  }
}

export async function parseBrief(brief: string, model?: string) {
  return parseConversation([{ role: "user", content: brief }], null, model);
}
