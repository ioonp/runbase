// M2: extract running-relevant attributes per hotel with SMALL_MODEL, validate quotes in code.
import "../lib/env";
import fs from "node:fs";
import { z } from "zod";
import { model, provider } from "../lib/config";
import { jsonCall, costUSD } from "../lib/llm";
import { pMap, retry } from "../lib/util";

const ATTRS = [
  "early_breakfast",
  "laundry",
  "sauna_or_pool",
  "gym_treadmill",
  "quiet",
  "good_for_running_mentions",
  "near_promenade_or_park",
  "partner_friendly",
] as const;
type Key = (typeof ATTRS)[number];

const HINTS: Record<Key, string> = {
  early_breakfast: "breakfast served early (around 7:00 or earlier) or an early breakfast / to-go option",
  laundry: "laundry service, washing machine, or self-service laundry",
  sauna_or_pool: "sauna, steam room, spa, or swimming pool",
  gym_treadmill: "gym, fitness center, or treadmill",
  quiet: "quiet rooms / quiet area / good sleep, no street noise",
  good_for_running_mentions: "guests mention running, jogging, or going for a run",
  near_promenade_or_park: "close to a riverside/seafront promenade, beach walk, or a park/garden",
  partner_friendly: "good for a non-running companion: beach, sights, spa, restaurants or shopping nearby",
};

const AttrSchema = z.object({ value: z.enum(["yes", "no", "unknown"]), quote: z.string().nullable() });
const ProfileSchema = z.object(Object.fromEntries(ATTRS.map((k) => [k, AttrSchema])) as Record<Key, typeof AttrSchema>);
type Attr = z.infer<typeof AttrSchema>;

function sourceText(h: any) {
  const reviews = h.reviews
    .map((r: any) => [r.headline, r.pros, r.cons].filter(Boolean).join(" | "))
    .join("\n");
  return `DESCRIPTION:\n${h.description}\n\nFACILITIES: ${h.facilities.join(", ")}\n\nGUEST REVIEWS:\n${reviews}`;
}

// Whitespace/case/quote-mark-insensitive comparison for the substring check.
const canon = (s: string) =>
  s.toLowerCase().replace(/[“”"'’‘]/g, "").replace(/\s+/g, " ").trim();

const SYSTEM = `You extract hotel attributes for runners from the provided text only.
Return a JSON object with exactly these keys: ${ATTRS.join(", ")}.
Each value is {"value": "yes"|"no"|"unknown", "quote": string|null}.
Rules:
- "quote" must be copied VERBATIM from the text (a short exact span, max 25 words) that proves the value. Do not paraphrase, translate or fix typos.
- Use "yes" or "no" only with a supporting quote. If the text doesn't clearly say, use "unknown" with quote null.
Meaning of each key:
${ATTRS.map((k) => `- ${k}: ${HINTS[k]}`).join("\n")}`;

async function main() {
  const hotels = JSON.parse(fs.readFileSync("data/hotels.json", "utf8"));
  const m = model("SMALL_MODEL");
  console.log(`provider=${provider()} model=${m}`);
  let tokIn = 0, tokOut = 0, quotesGiven = 0, quotesFailed = 0, callsFailed = 0;
  const latencies: number[] = [];

  const profiles = await pMap(hotels, 5, async (h: any, i) => {
    const src = sourceText(h);
    const srcCanon = canon(src);
    let raw: Partial<Record<Key, Attr>> = {};
    try {
      const r = await retry(() => jsonCall({ role: "SMALL_MODEL", system: SYSTEM, user: src, schema: ProfileSchema }), 3, h.id);
      raw = r.data;
      tokIn += r.tokIn;
      tokOut += r.tokOut;
      latencies.push(r.ms);
      console.log(`  [${i + 1}/${hotels.length}] ${h.name.slice(0, 40).padEnd(40)} ${r.ms} ms  in=${r.tokIn} out=${r.tokOut}`);
    } catch (e) {
      callsFailed++;
      console.warn(`  FAILED ${h.id}: ${(e as Error).message.slice(0, 160)}`);
    }

    const attrs = {} as Record<Key, Attr>;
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
    return { id: h.id, name: h.name, ...attrs };
  });

  fs.writeFileSync("data/profiles.json", JSON.stringify(profiles, null, 2));
  const avgMs = latencies.reduce((s, x) => s + x, 0) / Math.max(1, latencies.length);
  console.log(`\nsaved data/profiles.json (${profiles.length} profiles, ${callsFailed} calls failed, avg latency ${Math.round(avgMs)} ms)`);
  console.log(
    `quotes: ${quotesGiven} given, ${quotesFailed} failed substring check (${((100 * quotesFailed) / Math.max(1, quotesGiven)).toFixed(1)}%)`,
  );
  console.log(`tokens: in=${tokIn} out=${tokOut} → est. cost $${costUSD(m, tokIn, tokOut).toFixed(4)} (${m})`);
  for (const k of ATTRS) {
    const c = { yes: 0, no: 0, unknown: 0 };
    profiles.forEach((p: any) => c[p[k].value as keyof typeof c]++);
    console.log(`  ${k.padEnd(27)} yes=${c.yes} no=${c.no} unknown=${c.unknown}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
