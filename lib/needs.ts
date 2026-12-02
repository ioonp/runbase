// User needs → deterministic checks. Each check is computed strictly from profiles, loops or price.
// true = verified, false = verified not / not within distance, null = unknown (shown as greyed ✗).
import placesData from "@/data/places.json";
import { haversineKm } from "./util";
import { loops, type Loop, type Profile } from "./data";

export const NEED_KEYS = [
  "scenic_run",
  "trail_loop",
  "flat_loop",
  "track",
  "near_start",
  "near_beach",
  "near_park",
  "early_breakfast",
  "quiet",
  "sauna_or_pool",
  "gym_treadmill",
  "laundry",
  "partner_friendly",
] as const;
export type NeedKey = (typeof NEED_KEYS)[number];

export const NEED_LABELS: Record<NeedKey, string> = {
  scenic_run: "Scenic runs",
  trail_loop: "Trails",
  flat_loop: "Flat loop",
  track: "Track",
  near_start: "Near start",
  near_beach: "Beach",
  near_park: "Park nearby",
  early_breakfast: "Early breakfast",
  quiet: "Quiet",
  sauna_or_pool: "Pool or sauna",
  gym_treadmill: "Gym",
  laundry: "Laundry",
  partner_friendly: "Partner-friendly",
};

/** What each key means — shown to the model so it maps the user's words onto keys. */
export const NEED_HINTS: Record<NeedKey, string> = {
  scenic_run: "beautiful/scenic/seafront/riverside running",
  trail_loop: "trail running",
  flat_loop: "flat, paved, traffic-free running",
  track: "athletics track",
  near_start: "stay near a race start (Lisbon half marathon)",
  near_beach: "beach nearby",
  near_park: "a park nearby",
  early_breakfast: "early breakfast",
  quiet: "quiet room",
  sauna_or_pool: "pool, spa or sauna",
  gym_treadmill: "gym or treadmill",
  laundry: "laundry / washing machine",
  partner_friendly: "good for a non-running partner",
};

// Distance rules (km)
const TRAIL_KM = 1.0; // a trail loop starts within 1 km
const SCENIC_KM = 0.5; // within 500 m of a promenade / seafront
const LOOP_KM = 1.5; // other loop types
const START_KM = 1.5; // race-start access point

/** Shortest distance from p to a loop: to its polyline (densified) if it has one, else to its point. */
export function distanceToLoopKm(p: { lat: number; lng: number }, l: Loop): number {
  if (!l.path || l.path.length < 2) return haversineKm(p, l);
  let best = Infinity;
  for (let i = 0; i < l.path.length - 1; i++) {
    const [aLat, aLng] = l.path[i], [bLat, bLng] = l.path[i + 1];
    const steps = Math.max(1, Math.ceil(haversineKm({ lat: aLat, lng: aLng }, { lat: bLat, lng: bLng }) / 0.05)); // ~50 m
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      best = Math.min(best, haversineKm(p, { lat: aLat + (bLat - aLat) * t, lng: aLng + (bLng - aLng) * t }));
    }
  }
  return best;
}

const startAccess = placesData.race_starts[0].access_points;

const fromProfile = (p: Profile | undefined, key: "early_breakfast" | "quiet" | "sauna_or_pool" | "gym_treadmill" | "laundry" | "partner_friendly" | "near_promenade_or_park") => {
  const v = p?.[key]?.value;
  return v === "yes" ? true : v === "no" ? false : null;
};

const near = (p: { lat: number; lng: number }, f: (l: Loop) => boolean, km: number) => loops.some((l) => f(l) && distanceToLoopKm(p, l) <= km);

export function runNeed(key: NeedKey, hotel: { lat: number; lng: number }, profile: Profile | undefined): boolean | null {
  switch (key) {
    case "scenic_run":
      return near(hotel, (l) => l.scenic, SCENIC_KM);
    case "trail_loop":
      return near(hotel, (l) => l.surface === "trail", TRAIL_KM);
    case "flat_loop":
      return near(hotel, (l) => l.surface === "flat-paved", LOOP_KM);
    case "track":
      return near(hotel, (l) => l.surface === "track", LOOP_KM);
    case "near_beach":
      return near(hotel, (l) => l.beach, SCENIC_KM);
    case "near_park":
      return near(hotel, (l) => !l.scenic && l.surface !== "track", LOOP_KM) || fromProfile(profile, "near_promenade_or_park");
    case "near_start":
      return startAccess.some((a) => haversineKm(hotel, a) <= START_KM);
    case "early_breakfast":
    case "quiet":
    case "sauna_or_pool":
    case "gym_treadmill":
    case "laundry":
    case "partner_friendly":
      return fromProfile(profile, key);
  }
}

export const budgetLabel = (budget: number) => `Under €${budget}`;
