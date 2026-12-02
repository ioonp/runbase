// Deterministic search: area filter → rank by needs → LiteAPI rates → top 3 with 3–4 differentiating checks.
import { areaById } from "./areas";
import { inArea } from "./areas";
import { hotels, profiles, type Hotel } from "./data";
import { lite } from "./clients";
import { NEED_LABELS, budgetLabel, runNeed, type NeedKey } from "./needs";
import type { Room, Stay } from "./types";

const RATE_CANDIDATES = 10;

/** Order used to fill checks up to 3 (and to break ties when rows look identical). */
const FALLBACK: NeedKey[] = ["scenic_run", "trail_loop", "quiet", "early_breakfast", "sauna_or_pool", "gym_treadmill", "flat_loop", "near_beach", "laundry", "partner_friendly"];

export type SearchParams = {
  area: string;
  checkin: string;
  nights: number;
  adults: number;
  needs: NeedKey[];
  budget: number | null;
};

async function fetchRates(hotelIds: string[], p: SearchParams, checkout: string): Promise<Map<string, Room[]>> {
  const res = await lite<{ data?: any[] }>("/hotels/rates", {
    method: "POST",
    body: JSON.stringify({
      hotelIds,
      checkin: p.checkin,
      checkout,
      occupancies: [{ adults: p.adults }],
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
    const seen = new Set<string>();
    const unique = rooms.filter((r) => {
      const k = `${r.name.toLowerCase()}|${r.refundable}`;
      return seen.has(k) ? false : (seen.add(k), true);
    });
    const top = unique.slice(0, 5);
    const refundable = unique.find((r) => r.refundable);
    if (refundable && !top.includes(refundable)) top.push(refundable);
    if (top.length) out.set(h.hotelId, top);
  }
  return out;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export async function search(p: SearchParams): Promise<Stay[]> {
  const area = areaById(p.area);
  if (!area) return [];
  const profs = profiles();
  const needs = [...new Set(p.needs)];

  // Rank: share of the user's needs verified true, then stars and review score.
  const ranked = hotels
    .filter((h) => inArea(area, h))
    .map((h) => {
      const prof = profs.get(h.id);
      const met = needs.filter((k) => runNeed(k, h, prof) === true).length;
      const score = (needs.length ? (met / needs.length) * 70 : 0) + ((h.stars ?? 3) - 3) * 5 + (h.rating ?? 0) * 2;
      return { h, prof, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, RATE_CANDIDATES);

  const checkout = addDays(p.checkin, p.nights);
  const rates = ranked.length ? await fetchRates(ranked.map((r) => r.h.id), p, checkout) : new Map<string, Room[]>();

  const priced = ranked
    .filter((r) => rates.has(r.h.id))
    .map((r) => ({ ...r, rooms: rates.get(r.h.id)!, pricePerNight: Math.round(rates.get(r.h.id)![0].price_total / p.nights) }));
  const inBudget = (x: (typeof priced)[number]) => p.budget == null || x.pricePerNight <= p.budget;
  const top = [...priced.filter(inBudget), ...priced.filter((x) => !inBudget(x))].slice(0, 3);

  const keys = chooseCheckKeys(needs, top.map((t) => ({ hotel: t.h, prof: t.prof })), p.budget != null);

  return top.map((t) => ({
    id: t.h.id,
    name: t.h.name,
    photo: t.h.main_photo,
    ...(typeof t.h.rating === "number" && t.h.rating > 0 ? { reviewScore: t.h.rating } : {}),
    pricePerNight: t.pricePerNight,
    checks: [
      ...keys.map((k) => ({ label: NEED_LABELS[k], ok: runNeed(k, t.h, t.prof) })),
      ...(p.budget != null ? [{ label: budgetLabel(p.budget), ok: t.pricePerNight <= p.budget }] : []),
    ],
    lat: t.h.lat,
    lng: t.h.lng,
    images: t.h.images?.length ? t.h.images : [t.h.main_photo],
    rooms: t.rooms,
  }));
}

/**
 * 3–4 checks per hotel (budget counts as one): the user's needs first, topped up from FALLBACK.
 * If every row would show the same ✓/✗ pattern, swap the last top-up (or add one) for the next
 * fallback that actually differs between the hotels.
 */
function chooseCheckKeys(needs: NeedKey[], rows: { hotel: Hotel; prof: ReturnType<ReturnType<typeof profiles>["get"]> }[], hasBudget: boolean): NeedKey[] {
  const slots = hasBudget ? 3 : 4;
  const min = hasBudget ? 2 : 3;
  const keys: NeedKey[] = needs.slice(0, slots);
  for (const k of FALLBACK) if (keys.length < min && !keys.includes(k)) keys.push(k);

  const pattern = (ks: NeedKey[]) => rows.map((r) => ks.map((k) => (runNeed(k, r.hotel, r.prof) === true ? "1" : "0")).join(""));
  const identical = (ks: NeedKey[]) => rows.length > 1 && new Set(pattern(ks)).size === 1;
  if (!identical(keys)) return keys;

  const differs = FALLBACK.find((k) => !keys.includes(k) && new Set(rows.map((r) => runNeed(k, r.hotel, r.prof) === true)).size > 1);
  if (!differs) return keys;
  if (keys.length < slots) return [...keys, differs];
  // full: replace the last key that wasn't the user's own need (else the last one)
  const i = [...keys].reverse().findIndex((k) => !needs.includes(k));
  const idx = i >= 0 ? keys.length - 1 - i : keys.length - 1;
  return keys.map((k, j) => (j === idx ? differs : k));
}
