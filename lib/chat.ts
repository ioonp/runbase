// Chat turn: conversation → updated intent (LLM) → deterministic ranking → LiteAPI rates → top 3 stays.
import { parseConversation, templateReply, type Intent } from "./intent";
import { runCheck, NEAR_KM, type CheckContext } from "./checks";
import { hotels, loops, profiles, type Hotel, type Profile } from "./data";
import { lite } from "./clients";
import { haversineKm } from "./util";
import type { ChatTurn, Room, Stay } from "./types";

const RATE_CANDIDATES = 10;

// ---------- ranking (deterministic, from M3) ----------

export function scoreHotel(h: Hotel, intent: Intent, prof: Profile | undefined) {
  const near = loops.filter((l) => haversineKm(h, l) <= NEAR_KM);

  // Running: up to 2 best nearby loops; surface match and traffic-free count.
  const loopScore = (l: (typeof loops)[number]) =>
    (intent.surface_pref === "any" || l.surface === intent.surface_pref || (intent.needs_track && l.surface === "track") ? 1 : 0.3) *
    (l.traffic_free ? 1 : 0.7);
  const best = near.map(loopScore).sort((a, b) => b - a).slice(0, 2);
  const runW = (intent.weekly_km ?? 0) >= 50 ? 50 : 40;
  const running = (best.reduce((s, x) => s + x, 0) / 2) * runW;

  const trackW = intent.needs_track ? 15 : 0;
  const track = intent.needs_track && near.some((l) => l.surface === "track") ? trackW : 0;

  // Must-haves: only "yes" counts; unknown/no are neutral.
  const mhW = intent.must_haves.length ? 40 : 0;
  const matched = intent.must_haves.filter((k) => prof?.[k]?.value === "yes");
  const mh = intent.must_haves.length ? (matched.length / intent.must_haves.length) * mhW : 0;

  // Needs known before rates (everything except budget): fraction verified true.
  const ctx: CheckContext = { hotel: h, profile: prof, nearLoops: near, pricePerNight: null, budget: null };
  const preNeeds = intent.needs.filter((n) => n.check !== "under_budget" && n.check !== "other");
  const needsW = preNeeds.length ? 40 : 0;
  const needs = preNeeds.length ? (preNeeds.filter((n) => runCheck(n.check, ctx) === true).length / preNeeds.length) * needsW : 0;

  // Race weekend: being near the start dominates.
  const raceW = intent.race_start ? 60 : 0;
  const race = intent.race_start && runCheck("near_start", { hotel: h, profile: prof, nearLoops: near, pricePerNight: null, budget: null }) ? raceW : 0;

  const starsW = 10;
  const stars = (Math.max(0, Math.min(2, (h.stars ?? 3) - 3)) / 2) * starsW;

  const max = runW + trackW + mhW + needsW + raceW + starsW;
  const nearStart = runCheck("near_start", ctx) === true;
  return {
    score: (running + track + mh + needs + race + stars) / max,
    near,
    // must be able to run from the door — or, for a race weekend, be near the start
    eligible: near.length > 0 || (intent.race_start && nearStart),
  };
}

// ---------- rates (LiteAPI, from M3) ----------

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

// ---------- chat turn ----------

export async function chatTurn(messages: ChatTurn[], previousIntent: Intent | null) {
  const { intent } = await parseConversation(messages, previousIntent);
  const profs = profiles();

  const ranked = hotels
    .filter((h) => !intent.area || h.region === intent.area)
    .map((h) => ({ h, prof: profs.get(h.id), ...scoreHotel(h, intent, profs.get(h.id)) }))
    .filter((r) => r.eligible)
    .sort((a, b) => b.score - a.score || (b.h.rating ?? 0) - (a.h.rating ?? 0))
    .slice(0, RATE_CANDIDATES);

  const rates = ranked.length ? await fetchRates(ranked.map((r) => r.h.id), intent) : new Map<string, Room[]>();

  const priced = ranked
    .filter((r) => rates.has(r.h.id))
    .map((r) => {
      const rooms = rates.get(r.h.id)!;
      const pricePerNight = Math.round(rooms[0].price_total / intent.nights);
      const ctx: CheckContext = { hotel: r.h, profile: r.prof, nearLoops: r.near, pricePerNight, budget: intent.budget_per_night };
      const stay: Stay = {
        id: r.h.id,
        name: r.h.name,
        photo: r.h.main_photo,
        ...(typeof r.h.rating === "number" && r.h.rating > 0 ? { reviewScore: r.h.rating } : {}),
        pricePerNight,
        checks: intent.needs.map((n) => ({ label: n.label, ok: runCheck(n.check, ctx) })),
        lat: r.h.lat,
        lng: r.h.lng,
        images: r.h.images?.length ? r.h.images : [r.h.main_photo],
        rooms,
      };
      const inBudget = intent.budget_per_night == null || pricePerNight <= intent.budget_per_night;
      return { stay, inBudget };
    });

  // In-budget first (keeping rank order), then over-budget to fill up to 3.
  const results = [...priced.filter((p) => p.inBudget), ...priced.filter((p) => !p.inBudget)].slice(0, 3).map((p) => p.stay);

  return {
    reply: templateReply(intent, Boolean(previousIntent), results.length > 0),
    intent,
    results,
  };
}
