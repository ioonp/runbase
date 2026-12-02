// Shared eval helpers: the fixed 30-hotel set, its input text, CSV I/O, small stats.
import fs from "node:fs";
import type { HotelText } from "../enrich";

export const EVAL_DIR = "data/eval";
export const GOLD_CSV = `${EVAL_DIR}/gold.csv`;
export const HOTEL_SET = `${EVAL_DIR}/hotels.json`;
export const BRIEFS = `${EVAL_DIR}/briefs.json`;
export const EVALS_JSON = "data/evals.json";

type RawHotel = HotelText & { stars: number; region: string };
export type EvalHotel = { id: string; name: string; stars: number; region: string; with_reviews: boolean };

/**
 * Deterministic stratified pick of 30 hotels: all 3★ and 5★, plus 4★ from both regions.
 * Every hotel in our data has 30 reviews, so 6 picks are evaluated on description +
 * facilities only (with_reviews=false) to cover the "no reviews" case.
 */
export function pickEvalHotels(all: RawHotel[]): EvalHotel[] {
  const byId = (a: RawHotel, b: RawHotel) => a.id.localeCompare(b.id);
  const take = (f: (h: RawHotel) => boolean, n: number) => all.filter(f).sort(byId).slice(0, n);
  const picked = [
    ...take((h) => h.stars === 3, 99),
    ...take((h) => h.stars === 5 && h.region === "Lisbon", 99),
    ...take((h) => h.stars === 5 && h.region === "Cascais", 99),
    ...take((h) => h.stars === 4 && h.region === "Cascais", 5),
    ...take((h) => h.stars === 4 && h.region === "Lisbon", 11),
  ].slice(0, 30);
  // every 5th pick → description only (spreads across strata)
  return picked.map((h, i) => ({ id: h.id, name: h.name, stars: h.stars, region: h.region, with_reviews: i % 5 !== 2 }));
}

export function loadEvalSet(): { hotel: HotelText; meta: EvalHotel }[] {
  const all: RawHotel[] = JSON.parse(fs.readFileSync("data/hotels.json", "utf8"));
  const set: EvalHotel[] = JSON.parse(fs.readFileSync(HOTEL_SET, "utf8"));
  const byId = new Map(all.map((h) => [h.id, h]));
  return set.map((meta) => {
    const h = byId.get(meta.id)!;
    return {
      meta,
      hotel: { id: h.id, name: h.name, description: h.description, facilities: h.facilities, reviews: meta.with_reviews ? h.reviews : [] },
    };
  });
}

// ---------- CSV ----------

const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function writeCSV(file: string, header: string[], rows: string[][]) {
  fs.writeFileSync(file, [header, ...rows].map((r) => r.map((c) => esc(c ?? "")).join(",")).join("\n") + "\n");
}

/** Minimal RFC-4180 parser (quoted fields, escaped quotes, newlines in quotes). */
export function readCSV(file: string): Record<string, string>[] {
  const text = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field), rows.push(row), (row = []), (field = "");
    } else field += c;
  }
  if (field || row.length) row.push(field), rows.push(row);
  const [header, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

// ---------- stats ----------

export const p50 = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const pct = (num: number, den: number) => (den ? (100 * num) / den : null);
