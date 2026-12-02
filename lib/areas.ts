// The only areas we have data for. Search filters hotels to the chosen area's radius.
import { haversineKm } from "./util";

export const AREAS = [
  {
    id: "lisbon-city",
    label: "Lisbon city",
    center: { lat: 38.725, lng: -9.15 },
    radiusKm: 9,
    vibe: ["riverside promenade", "parks", "urban runs"],
  },
  {
    id: "cascais-coast",
    label: "Cascais & Guincho coast",
    center: { lat: 38.705, lng: -9.43 },
    radiusKm: 8,
    vibe: ["seafront promenade", "beaches", "Sintra-Cascais trails"],
  },
] as const;

export type AreaId = (typeof AREAS)[number]["id"];
export type Area = (typeof AREAS)[number];

export const areaById = (id: string | null | undefined): Area | undefined => AREAS.find((a) => a.id === id);
export const areaByLabel = (label: string): Area | undefined =>
  AREAS.find((a) => a.label.toLowerCase() === label.trim().toLowerCase());

export const inArea = (area: Area, p: { lat: number; lng: number }) => haversineKm(area.center, p) <= area.radiusKm;
