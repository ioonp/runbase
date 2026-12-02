// Static data access. Profiles come from the file named in env PROFILES_FILE (per provider/model cache).
import fs from "node:fs";
import path from "node:path";
import hotelsData from "@/data/hotels.json";
import loopsData from "@/data/loops.json";
import { profilesFile } from "./config";
import type { Attr, AttrKey } from "./enrich";

export type Hotel = (typeof hotelsData)[number];
export type Loop = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  km: number;
  surface: string;
  traffic_free: boolean;
  beach: boolean;
  scenic: boolean;
  path?: [number, number][];
};
export type Profile = { id: string; name: string } & Record<AttrKey, Attr>;

export const hotels: Hotel[] = hotelsData;
export const loops = loopsData.loops as Loop[];

let cache: { file: string; byId: Map<string, Profile> } | null = null;

export function profiles(): Map<string, Profile> {
  const file = profilesFile();
  if (cache?.file !== file) {
    const list: Profile[] = JSON.parse(fs.readFileSync(path.join(process.cwd(), file), "utf8"));
    cache = { file, byId: new Map(list.map((p) => [p.id, p])) };
  }
  return cache.byId;
}
