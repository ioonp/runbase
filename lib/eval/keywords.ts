// No-LLM baselines: regex rules for enrichment and for brief → intent.
import { ATTRS, sourceText, type AttrKey, type Attr, type EnrichResult, type HotelText } from "../enrich";
import { normalizeIntent, type CheckKind, type Intent, type MustHave } from "../intent";

// ---------- enrichment ----------

const YES: Record<AttrKey, RegExp> = {
  early_breakfast: /early breakfast|(breakfast|frühstück|pequeno[- ]almoço)[^.!?\n|]{0,60}\b(0?[4-6][:.h]\d\d|0?[4-6]\s?(a\.?m\.?|h)\b|7[:.]00|7\s?a\.?m\.?)/i,
  laundry: /laundry|washing machine|washer\b|lavandaria|waschmaschine|wäscheservice/i,
  sauna_or_pool: /sauna|\bspa\b|swimming pool|\bpool\b|steam room|hammam|piscina/i,
  gym_treadmill: /\bgym\b|fitness|treadmill|ginásio/i,
  quiet: /\bquiet\b|soundproof|peaceful|\bsilent\b|\bruhig\b|tranquil/i,
  good_for_running_mentions: /\b(run|running|jog|jogging|runners?)\b/i,
  near_promenade_or_park: /promenade|\bpark\b|riverside|\briver\b|seafront|waterfront|\bgardens?\b|\bbeach\b/i,
  partner_friendly: /\bbeach\b|restaurants?|shopping|\bshops\b|sights|attractions|walking distance|museums?|old town/i,
};
const NO: Partial<Record<AttrKey, RegExp>> = {
  quiet: /\bnois(y|e)\b|\bloud\b|\blaut\b|barulh/i,
};

const sentences = (text: string) =>
  text
    .split(/(?<=[.!?])\s+|\n+|\s\|\s/)
    .map((s) => s.trim())
    .filter(Boolean);

export async function enrichKeywords(h: HotelText): Promise<EnrichResult> {
  const t0 = performance.now();
  const sents = sentences(sourceText(h));
  const attrs = {} as Record<AttrKey, Attr>;
  let quotesGiven = 0;
  for (const k of ATTRS) {
    const yes = sents.find((s) => YES[k].test(s));
    const no = !yes && NO[k] ? sents.find((s) => NO[k]!.test(s)) : undefined;
    const hit = yes ?? no;
    if (hit) quotesGiven++;
    attrs[k] = { value: yes ? "yes" : no ? "no" : "unknown", quote: hit ? hit.slice(0, 300) : null };
  }
  return {
    profile: { id: h.id, name: h.name, ...attrs },
    model: "keywords",
    validJson: true,
    quotesGiven,
    quotesFailed: 0, // quotes are sentences cut from the source, so always verifiable
    tokIn: 0,
    tokOut: 0,
    ms: performance.now() - t0,
  };
}

// ---------- intent ----------
// NOTE: written alongside data/eval/briefs.json, so it is NOT a fair baseline on those briefs.
// Kept only for ad-hoc comparison; scripts/eval.ts does not score it.

const n = (re: RegExp, s: string) => {
  const m = s.match(re);
  return m ? Number(m[1]) : null;
};

export function parseBriefKeywords(brief: string): Intent {
  const s = brief.toLowerCase();
  const area = /cascais|estoril/.test(s) ? "Cascais" : /lisbon|lisboa|lissabon/.test(s) ? "Lisbon" : null;
  const nights = n(/(\d+)\s*(?:nights?|n\b|nächte|noites)/, s);
  const partner = /partner|wife|husband|\bbf\b|\bgf\b|boyfriend|girlfriend|two runners|me \+/.test(s);
  const adults = n(/(\d+)\s*(?:adults|erwachsene)/, s) ?? (partner ? 2 : null);
  const weekly = n(/(\d+)\s*(?:k|km)\s*(?:a|per|\/|pro)\s*(?:week|wk|woche)/, s);
  const range = s.match(/(\d+)\s*[–-]\s*(\d+)\s*(?:k|km)\b/);
  const single = s.replace(/(\d+)\s*(?:k|km)\s*(?:a|per|\/|pro)\s*(?:week|wk|woche)/g, "").match(/(\d+)\s*(?:k|km)\b/);
  const runLength = range ? (Number(range[1]) + Number(range[2])) / 2 : single ? Number(single[1]) : null;
  const trail = /trail/.test(s), track = /\btrack\b|\bbahn\b/.test(s), flat = /\bflat\b|\bflach\b|roads?\b/.test(s);
  const surface = trail && !track && !flat ? "trail" : track && !trail && !flat ? "track" : flat && !trail ? "flat-paved" : "any";
  const raceStart = /near (?:the )?start|close to (?:the )?start|nah am start/.test(s);
  const budget = n(/(?:max|under|budget|bis)\s*~?€?\s*(\d{2,4})/, s) ?? n(/(\d{2,4})\s*(?:€|eur)?\s*(?:a|per|\/)\s*night/, s);

  const mh: [MustHave, RegExp][] = [
    ["early_breakfast", /early breakfast|breakfast before|frühstück vor/],
    ["quiet", /quiet|ruhig/],
    ["sauna_or_pool", /sauna|\bspa\b|pool/],
    ["laundry", /laundry|waschmaschine|washing/],
    ["gym_treadmill", /\bgym\b|treadmill/],
    ["near_promenade_or_park", /beach|strand|\bpark\b|views|\bsea\b|river|pretty|küste/],
    ["partner_friendly", /partner|wife|husband|\bbf\b|doesn.?t run|läuft nicht|not running/],
  ];
  const must = mh.filter(([, re]) => re.test(s)).map(([k]) => k);

  const checks: CheckKind[] = [];
  if (raceStart) checks.push("near_start");
  if (surface === "flat-paved") checks.push("flat_loop");
  if (surface === "trail") checks.push("trail_loop");
  if (track) checks.push("track");
  for (const k of must) {
    if (k === "near_promenade_or_park") checks.push(/beach|strand/.test(s) ? "near_beach" : "near_park_or_promenade");
    else checks.push(k);
  }

  return normalizeIntent({
    area,
    nights,
    checkin: null,
    adults,
    weekly_km: weekly,
    run_length_km: runLength,
    surface_pref: surface,
    needs_track: track,
    race_start: raceStart,
    must_haves: must,
    budget_per_night: budget,
    needs: [...new Set(checks)].map((c) => ({ label: c, check: c })),
  });
}
