// One deterministic check per need kind. true = verified yes, false = verified no, null = unknown.
import placesData from "@/data/places.json";
import { haversineKm } from "./util";
import type { CheckKind } from "./intent";
import type { Loop, Profile } from "./data";

export const NEAR_KM = 1.5;

const startAccess = placesData.race_starts[0].access_points;

export type CheckContext = {
  hotel: { lat: number; lng: number };
  profile: Profile | undefined;
  nearLoops: Loop[];
  pricePerNight: number | null; // null before rates are known
  budget: number | null;
};

const fromProfile = (p: Profile | undefined, key: keyof Omit<Profile, "id" | "name">) => {
  const v = p?.[key]?.value;
  return v === "yes" ? true : v === "no" ? false : null;
};

export function runCheck(kind: CheckKind, c: CheckContext): boolean | null {
  switch (kind) {
    case "near_start":
      return startAccess.some((a) => haversineKm(c.hotel, a) <= NEAR_KM);
    case "flat_loop":
      return c.nearLoops.some((l) => l.surface === "flat-paved");
    case "trail_loop":
      return c.nearLoops.some((l) => l.surface === "trail");
    case "track":
      return c.nearLoops.some((l) => l.surface === "track");
    case "early_breakfast":
    case "quiet":
    case "sauna_or_pool":
    case "laundry":
    case "gym_treadmill":
    case "partner_friendly":
      return fromProfile(c.profile, kind);
    case "near_beach":
      return c.nearLoops.some((l) => l.beach);
    case "near_park_or_promenade":
      return c.nearLoops.length > 0 || fromProfile(c.profile, "near_promenade_or_park");
    case "under_budget":
      return c.pricePerNight == null || c.budget == null ? null : c.pricePerNight <= c.budget;
    case "other":
      return null;
  }
}
