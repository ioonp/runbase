// M2: enrich every hotel in data/hotels.json (cached per provider/model, see below).
// Usage: npm run enrich            (provider from LLM_PROVIDER, model from lib/config.ts)
//        npm run enrich -- <model>  (any model ID, e.g. for evals)
// Output is cached per provider/model: data/profiles.<provider>-<model>.json
import "../lib/env";
import fs from "node:fs";
import { llmProvider, modelFor, profilesFileFor, providerForModel } from "../lib/config";
import { enrichHotel, ATTRS, type HotelText } from "../lib/enrich";
import { costUSD } from "../lib/llm";
import { pMap, retry } from "../lib/util";

async function main() {
  const override = process.argv[2];
  const provider = override ? providerForModel(override) : llmProvider();
  const m = override ?? modelFor("enrich", provider);
  const outFile = profilesFileFor(provider, m);
  const hotels: HotelText[] = JSON.parse(fs.readFileSync("data/hotels.json", "utf8"));
  console.log(`model=${m}, ${hotels.length} hotels`);

  let failedCalls = 0;
  const results = await pMap(hotels, 5, async (h, i) => {
    try {
      const r = await retry(() => enrichHotel(h, override), 3, h.id);
      console.log(
        `  [${i + 1}/${hotels.length}] ${h.name.slice(0, 40).padEnd(40)} ${r.ms} ms  in=${r.tokIn} out=${r.tokOut}${r.validJson ? "" : "  INVALID JSON"}`,
      );
      return r;
    } catch (e) {
      failedCalls++;
      console.warn(`  FAILED ${h.id}: ${(e as Error).message.slice(0, 160)}`);
      return null;
    }
  });

  const ok = results.filter((r) => r !== null);
  const profiles = ok.map((r) => r.profile);
  fs.writeFileSync(outFile, JSON.stringify(profiles, null, 2));

  const sum = (f: (r: (typeof ok)[number]) => number) => ok.reduce((s, r) => s + f(r), 0);
  const quotesGiven = sum((r) => r.quotesGiven), quotesFailed = sum((r) => r.quotesFailed);
  const tokIn = sum((r) => r.tokIn), tokOut = sum((r) => r.tokOut);
  const avgMs = sum((r) => r.ms) / Math.max(1, ok.length);
  console.log(`\nsaved ${outFile} (${profiles.length} profiles, ${failedCalls} calls failed, ${ok.filter((r) => !r.validJson).length} invalid JSON, avg ${Math.round(avgMs)} ms)`);
  console.log(`quotes: ${quotesGiven} given, ${quotesFailed} failed substring check (${((100 * quotesFailed) / Math.max(1, quotesGiven)).toFixed(1)}%)`);
  const cost = costUSD(m, tokIn, tokOut);
  console.log(`tokens: in=${tokIn} out=${tokOut} → est. cost ${cost == null ? "unknown (price TODO in lib/prices.ts)" : "$" + cost.toFixed(4)} (${m})`);
  for (const k of ATTRS) {
    const c = { yes: 0, no: 0, unknown: 0 };
    profiles.forEach((p) => c[p[k].value]++);
    console.log(`  ${k.padEnd(27)} yes=${c.yes} no=${c.no} unknown=${c.unknown}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
