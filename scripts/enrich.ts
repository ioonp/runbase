// M2: enrich every hotel in data/hotels.json → data/profiles.json.
// Usage: npm run enrich            (uses SMALL_MODEL from lib/config.ts)
//        npm run enrich -- <model>  (any model ID, e.g. for evals)
import "../lib/env";
import fs from "node:fs";
import { model as defaultModel } from "../lib/config";
import { enrichHotel, ATTRS, type HotelText } from "../lib/enrich";
import { costUSD } from "../lib/llm";
import { pMap, retry } from "../lib/util";

async function main() {
  const m = process.argv[2] ?? defaultModel("SMALL_MODEL");
  const hotels: HotelText[] = JSON.parse(fs.readFileSync("data/hotels.json", "utf8"));
  console.log(`model=${m}, ${hotels.length} hotels`);

  let failedCalls = 0;
  const results = await pMap(hotels, 5, async (h, i) => {
    try {
      const r = await retry(() => enrichHotel(h, m), 3, h.id);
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
  fs.writeFileSync("data/profiles.json", JSON.stringify(profiles, null, 2));

  const sum = (f: (r: (typeof ok)[number]) => number) => ok.reduce((s, r) => s + f(r), 0);
  const quotesGiven = sum((r) => r.quotesGiven), quotesFailed = sum((r) => r.quotesFailed);
  const tokIn = sum((r) => r.tokIn), tokOut = sum((r) => r.tokOut);
  const avgMs = sum((r) => r.ms) / Math.max(1, ok.length);
  console.log(`\nsaved data/profiles.json (${profiles.length} profiles, ${failedCalls} calls failed, ${ok.filter((r) => !r.validJson).length} invalid JSON, avg ${Math.round(avgMs)} ms)`);
  console.log(`quotes: ${quotesGiven} given, ${quotesFailed} failed substring check (${((100 * quotesFailed) / Math.max(1, quotesGiven)).toFixed(1)}%)`);
  console.log(`tokens: in=${tokIn} out=${tokOut} → est. cost $${costUSD(m, tokIn, tokOut).toFixed(4)} (${m})`);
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
