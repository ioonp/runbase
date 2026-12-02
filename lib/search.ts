// M3: brief → intent (LLM) → deterministic scoring → LiteAPI rates → top 3.
import { z } from "zod";
import hotelsData from "@/data/hotels.json";
import profilesData from "@/data/profiles.json";
import loopsData from "@/data/loops.json";
import { jsonCall } from "./llm";
import { lite } from "./clients";
import { haversineKm } from "./util";

const NEAR_KM = 1.5;
const RATE_CANDIDATES = 10;

// ---------- intent ----------

export const MUST_HAVES = [
  "early_breakfast",
  "laundry",
  "sauna_or_pool",
  "gym_treadmill",
  "quiet",
  "near_promenade_or_park",
  "partner_friendly",
] as const;
type MustHave = (typeof MUST_HAVES)[number];

const IntentSchema = z.object({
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

function nextFriday(today = new Date()) {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + (((5 - d.getUTCDay() + 7) % 7) || 7));
  return d;
}

const intentSystem = () => `You turn a runner's trip brief into JSON. Today is ${isoDate(new Date())}.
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

export async function parseIntent(brief: string): Promise<{ intent: Intent; model: string; ms: number }> {
  const r = await jsonCall({ role: "NEMOTRON_MODEL", system: intentSystem(), user: brief, schema: IntentSchema });
  const p = r.data;
  const nights = Math.max(1, Math.min(30, Math.round(p.nights ?? 3)));
  let checkinDate = p.checkin && /^\d{4}-\d{2}-\d{2}$/.test(p.checkin) ? new Date(p.checkin + "T00:00:00Z") : nextFriday();
  if (isNaN(+checkinDate) || checkinDate < new Date()) checkinDate = nextFriday();
  const checkout = new Date(checkinDate);
  checkout.setUTCDate(checkout.getUTCDate() + nights);
  return {
    model: r.model,
    ms: r.ms,
    intent: {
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
    },
  };
}

// ---------- scoring (deterministic) ----------

type Loop = { id: string; name: string; lat: number; lng: number; km: number; surface: string; traffic_free: boolean };
type Hotel = (typeof hotelsData)[number];
type Profile = Record<string, { value: string; quote: string | null }> & { id: string };

const loops = loopsData.loops as Loop[];
const profiles = new Map((profilesData as unknown as Profile[]).map((p) => [p.id, p]));

export function scoreHotel(h: Hotel, intent: Intent) {
  const near = loops.filter((l) => haversineKm(h, l) <= NEAR_KM);

  // Running: up to 2 best nearby loops; surface match and traffic-free count.
  const loopScore = (l: Loop) =>
    (intent.surface_pref === "any" || l.surface === intent.surface_pref || (intent.needs_track && l.surface === "track") ? 1 : 0.3) *
    (l.traffic_free ? 1 : 0.7);
  const best = near.map(loopScore).sort((a, b) => b - a).slice(0, 2);
  const runW = (intent.weekly_km ?? 0) >= 50 ? 50 : 40;
  const running = (best.reduce((s, x) => s + x, 0) / 2) * runW;

  const trackW = intent.needs_track ? 15 : 0;
  const track = intent.needs_track && near.some((l) => l.surface === "track") ? trackW : 0;

  // Must-haves: only "yes" counts; unknown/no are neutral.
  const prof = profiles.get(h.id);
  const mhW = intent.must_haves.length ? 40 : 0;
  const matched = intent.must_haves.filter((k) => prof?.[k]?.value === "yes");
  const mh = intent.must_haves.length ? (matched.length / intent.must_haves.length) * mhW : 0;

  const starsW = 10;
  const stars = (Math.max(0, Math.min(2, (h.stars ?? 3) - 3)) / 2) * starsW;

  const max = runW + trackW + mhW + starsW;
  return {
    match_pct: Math.round((100 * (running + track + mh + stars)) / max),
    near_loops: near.map((l) => l.id),
    matched_must_haves: matched,
  };
}

// ---------- rates (LiteAPI) ----------

export type Room = { name: string; price_total: number; refundable: boolean; offerId: string };

async function fetchRates(hotelIds: string[], intent: Intent): Promise<Map<string, Room[]>> {
  const res = await lite<{ data?: any[] }>("/hotels/rates", {
    method: "POST",
    body: JSON.stringify({
      hotelIds,
      checkin: intent.checkin,
      checkout: intent.checkout,
      occupancies: [{ adults: intent.adults }],
      currency: "EUR",
      guestNationality: "DE",
      timeout: 8,
    }),
  });
  const out = new Map<string, Room[]>();
  for (const h of res.data ?? []) {
    const rooms: Room[] = (h.roomTypes ?? [])
      .map((rt: any) => ({
        name: rt.rates?.[0]?.name ?? "Room",
        price_total: Number(rt.offerRetailRate?.amount ?? rt.rates?.[0]?.retailRate?.total?.[0]?.amount),
        refundable: rt.rates?.[0]?.cancellationPolicies?.refundableTag === "RFN",
        offerId: rt.offerId,
      }))
      .filter((r: Room) => r.offerId && Number.isFinite(r.price_total))
      .sort((a: Room, b: Room) => a.price_total - b.price_total);
    // one cheapest offer per (name, refundable)
    const seen = new Set<string>();
    const unique = rooms.filter((r) => {
      const k = `${r.name.toLowerCase()}|${r.refundable}`;
      return seen.has(k) ? false : (seen.add(k), true);
    });
    // 5 cheapest, plus the cheapest refundable one if it isn't already in there
    const top = unique.slice(0, 5);
    const refundable = unique.find((r) => r.refundable);
    if (refundable && !top.includes(refundable)) top.push(refundable);
    if (top.length) out.set(h.hotelId, top);
  }
  return out;
}

// ---------- search ----------

export type Result = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  photo: string;
  price_per_night: number;
  match_pct: number;
  rooms: Room[];
};

export async function search(brief: string) {
  const { intent, model, ms } = await parseIntent(brief);

  const ranked = hotelsData
    .map((h) => ({ h, ...scoreHotel(h, intent) }))
    .filter((r) => r.near_loops.length > 0) // must be able to run from the door
    .sort((a, b) => b.match_pct - a.match_pct || (b.h.rating ?? 0) - (a.h.rating ?? 0))
    .slice(0, RATE_CANDIDATES);

  const rates = await fetchRates(ranked.map((r) => r.h.id), intent);

  const priced: (Result & { in_budget: boolean })[] = ranked
    .filter((r) => rates.has(r.h.id))
    .map((r) => {
      const rooms = rates.get(r.h.id)!;
      const price_per_night = Math.round(rooms[0].price_total / intent.nights);
      return {
        id: r.h.id,
        name: r.h.name,
        lat: r.h.lat,
        lng: r.h.lng,
        photo: r.h.main_photo,
        price_per_night,
        match_pct: r.match_pct,
        rooms,
        in_budget: intent.budget_per_night == null || price_per_night <= intent.budget_per_night,
      };
    });

  // In-budget first (by match), then over-budget by match to fill up to 3.
  const results = [...priced.filter((p) => p.in_budget), ...priced.filter((p) => !p.in_budget)]
    .slice(0, 3)
    .map(({ in_budget: _ignored, ...r }) => r);

  return { intent, intent_model: model, intent_ms: ms, results };
}
