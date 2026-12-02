// Hotel text → running-relevant attributes with verbatim quotes. enrichHotel(hotel, model?) is reusable by the evals.
import { z } from "zod";
import { complete, InvalidJSONError } from "./llm";

export const ATTRS = [
  "early_breakfast",
  "laundry",
  "sauna_or_pool",
  "gym_treadmill",
  "quiet",
  "good_for_running_mentions",
  "near_promenade_or_park",
  "partner_friendly",
] as const;
export type AttrKey = (typeof ATTRS)[number];

export const HINTS: Record<AttrKey, string> = {
  early_breakfast: "breakfast served early (around 7:00 or earlier) or an early breakfast / to-go option",
  laundry: "laundry service, washing machine, or self-service laundry",
  sauna_or_pool: "sauna, steam room, spa, or swimming pool",
  gym_treadmill: "gym, fitness center, or treadmill",
  quiet: "quiet rooms / quiet area / good sleep, no street noise",
  good_for_running_mentions: "guests mention running, jogging, or going for a run",
  near_promenade_or_park: "close to a riverside/seafront promenade, beach walk, or a park/garden",
  partner_friendly: "good for a non-running companion: beach, sights, spa, restaurants or shopping nearby",
};

const AttrSchema = z.object({
  value: z.enum(["yes", "no", "unknown"]).catch("unknown"),
  quote: z.string().nullable().catch(null),
});
export const ProfileSchema = z.object(
  Object.fromEntries(ATTRS.map((k) => [k, AttrSchema])) as Record<AttrKey, typeof AttrSchema>,
);
export type Attr = { value: "yes" | "no" | "unknown"; quote: string | null };
export type Profile = { id: string; name: string } & Record<AttrKey, Attr>;

export type HotelText = {
  id: string;
  name: string;
  description: string;
  facilities: string[];
  reviews: { headline?: string; pros?: string; cons?: string }[];
};

export function sourceText(h: HotelText) {
  const reviews = h.reviews.map((r) => [r.headline, r.pros, r.cons].filter(Boolean).join(" | ")).join("\n");
  return `DESCRIPTION:\n${h.description}\n\nFACILITIES: ${h.facilities.join(", ")}\n\nGUEST REVIEWS:\n${reviews}`;
}

/** Whitespace/case/quote-mark-insensitive form used for the verbatim-quote check. */
export const canon = (s: string) => s.toLowerCase().replace(/[“”"'’‘]/g, "").replace(/\s+/g, " ").trim();

export const ENRICH_SYSTEM = `You extract hotel attributes for runners from the provided text only.
Return a JSON object with exactly these keys: ${ATTRS.join(", ")}.
Each value is {"value": "yes"|"no"|"unknown", "quote": string|null}.
Rules:
- "quote" must be copied VERBATIM from the text (a short exact span, max 25 words) that proves the value. Do not paraphrase, translate or fix typos.
- Use "yes" or "no" only with a supporting quote. If the text doesn't clearly say, use "unknown" with quote null.
Meaning of each key:
${ATTRS.map((k) => `- ${k}: ${HINTS[k]}`).join("\n")}`;

export type EnrichResult = {
  profile: Profile;
  model: string;
  validJson: boolean;
  quotesGiven: number;
  quotesFailed: number;
  tokIn: number;
  tokOut: number;
  ms: number;
};

/**
 * One model call per hotel. Quotes that aren't a substring of the source text are dropped and
 * the value set to "unknown". Network/API errors throw (caller may retry); invalid JSON does not
 * throw — it yields an all-unknown profile with validJson=false so evals can count it.
 */
export async function enrichHotel(h: HotelText, model?: string): Promise<EnrichResult> {
  const src = sourceText(h);
  const srcCanon = canon(src);
  let raw: Partial<Record<AttrKey, Attr>> = {};
  let validJson = true;
  let tokIn = 0, tokOut = 0, ms = 0, usedModel = model ?? "";
  try {
    const r = await complete({
      job: "enrich",
      json: true,
      model,
      messages: [
        { role: "system", content: ENRICH_SYSTEM },
        { role: "user", content: src },
      ],
    });
    const parsed = ProfileSchema.safeParse(JSON.parse(r.text));
    if (parsed.success) raw = parsed.data;
    else validJson = false;
    ({ inputTokens: tokIn, outputTokens: tokOut, latencyMs: ms, model: usedModel } = r);
  } catch (e) {
    if (!(e instanceof InvalidJSONError)) throw e;
    validJson = false;
  }

  let quotesGiven = 0, quotesFailed = 0;
  const attrs = {} as Record<AttrKey, Attr>;
  for (const k of ATTRS) {
    const a = raw[k];
    let value: Attr["value"] = a?.value ?? "unknown";
    let quote = a?.quote?.trim() || null;
    if (quote) {
      quotesGiven++;
      if (!srcCanon.includes(canon(quote))) {
        quotesFailed++;
        value = "unknown";
        quote = null;
      }
    }
    if (value !== "unknown" && !quote) value = "unknown";
    attrs[k] = { value, quote };
  }
  return { profile: { id: h.id, name: h.name, ...attrs }, model: usedModel, validJson, quotesGiven, quotesFailed, tokIn, tokOut, ms };
}
