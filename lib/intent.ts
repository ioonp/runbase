// Brief → structured intent. parseBrief(brief, model) is reusable by the evals with any model.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { jsonCall } from "./llm";
import { model as defaultModel } from "./config";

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

export const RawIntentSchema = z.object({
  nights: z.number().nullable(),
  checkin: z.string().nullable(),
  adults: z.number().nullable(),
  weekly_km: z.number().nullable(),
  run_length_km: z.number().nullable(),
  surface_pref: z.enum(["flat-paved", "trail", "track", "any"]).nullable(),
  needs_track: z.boolean(),
  must_haves: z.array(z.enum(MUST_HAVES)),
  budget_per_night: z.number().nullable(),
});
export type RawIntent = z.infer<typeof RawIntentSchema>;

export type Intent = {
  nights: number;
  checkin: string;
  checkout: string;
  adults: number;
  weekly_km: number | null;
  run_length_km: number | null;
  surface_pref: "flat-paved" | "trail" | "track" | "any";
  needs_track: boolean;
  must_haves: MustHave[];
  budget_per_night: number | null;
};

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export function nextFriday(today = new Date()) {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + (((5 - d.getUTCDay() + 7) % 7) || 7));
  return d;
}

export const intentSystem = () => `You turn a runner's trip brief into JSON. Today is ${isoDate(new Date())}.
Fields (use null when the brief doesn't say):
- nights: number of nights
- checkin: YYYY-MM-DD only if the brief gives a date
- adults: number of adults staying (a non-running partner counts)
- weekly_km: weekly running volume in km
- run_length_km: typical single run length in km (midpoint if a range)
- surface_pref: "flat-paved" (roads, promenades, riverside paths), "trail", "track", or "any"
- needs_track: true only if they want an athletics track
- must_haves: subset of ${MUST_HAVES.join(", ")}.
  Map: beach/sea/river/park → near_promenade_or_park; non-running partner or companion → partner_friendly; pool/spa/sauna → sauna_or_pool; gym/treadmill → gym_treadmill; washing clothes → laundry.
- budget_per_night: max price per night as a number`;

/** Deterministic defaults and clamping on top of the model's raw output. */
export function normalizeIntent(p: RawIntent): Intent {
  const nights = Math.max(1, Math.min(30, Math.round(p.nights ?? 3)));
  let checkinDate = p.checkin && /^\d{4}-\d{2}-\d{2}$/.test(p.checkin) ? new Date(p.checkin + "T00:00:00Z") : nextFriday();
  if (isNaN(+checkinDate) || checkinDate < new Date()) checkinDate = nextFriday();
  const checkout = new Date(checkinDate);
  checkout.setUTCDate(checkout.getUTCDate() + nights);
  return {
    nights,
    checkin: isoDate(checkinDate),
    checkout: isoDate(checkout),
    adults: Math.max(1, Math.min(4, Math.round(p.adults ?? 1))),
    weekly_km: p.weekly_km,
    run_length_km: p.run_length_km,
    surface_pref: p.surface_pref ?? "any",
    needs_track: p.needs_track,
    must_haves: [...new Set(p.must_haves)],
    budget_per_night: p.budget_per_night,
  };
}

const LOG_FILE = path.join(process.cwd(), "data", "logs", "intent.jsonl");

/** Appends one line to data/logs/intent.jsonl; on read-only hosts (Vercel) it goes to stdout only. */
function logIntentCall(entry: Record<string, unknown>) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
  console.log(`[intent] ${line}`);
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, line + "\n");
  } catch {
    // read-only filesystem: the stdout line above is the log
  }
}

export async function parseBrief(brief: string, model: string = defaultModel("NEMOTRON_MODEL")) {
  try {
    const r = await jsonCall({ model, system: intentSystem(), user: brief, schema: RawIntentSchema });
    const intent = normalizeIntent(r.data);
    logIntentCall({ brief, model, ok: true, raw: r.data, intent, ms: r.ms, tokens_in: r.tokIn, tokens_out: r.tokOut });
    return { intent, raw: r.data, model, ms: r.ms, tokIn: r.tokIn, tokOut: r.tokOut };
  } catch (e) {
    logIntentCall({ brief, model, ok: false, error: (e as Error).message.slice(0, 300) });
    throw e;
  }
}
