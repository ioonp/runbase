// Drafts gold labels for the 30-hotel eval set with claude-sonnet-5-5 (a different model from
// the ones we evaluate). Output: data/eval/hotels.json + data/eval/gold.csv for human review.
// Usage: npm run eval:gold   (refuses to overwrite an existing gold.csv unless --force)
import "../lib/env";
import fs from "node:fs";
import { z } from "zod";
import { complete } from "../lib/llm";
import { ATTRS, HINTS, sourceText, type AttrKey } from "../lib/enrich";
import { pickEvalHotels, loadEvalSet, writeCSV, GOLD_CSV, HOTEL_SET, EVAL_DIR } from "../lib/eval/common";
import { pMap, retry } from "../lib/util";

const GOLD_MODEL = "claude-sonnet-5-5";

const SYSTEM = `You are labelling a gold evaluation set. For one hotel, decide each attribute strictly from the provided text.
Return a JSON object with exactly these keys: ${ATTRS.join(", ")}.
Each value is {"value": "yes"|"no"|"unknown", "quote": string|null}.
Labelling rules:
- "yes": the text clearly states it. "no": the text clearly states the opposite. Otherwise "unknown".
- One guest's passing remark is enough for good_for_running_mentions, but not enough for "no" on quiet unless the complaint is specific to noise in the rooms.
- "quote": the shortest exact span (max 25 words) copied VERBATIM from the text that justifies the value, in its original language. null when unknown.
Definitions:
${ATTRS.map((k) => `- ${k}: ${HINTS[k]}`).join("\n")}`;

const Schema = z.object(
  Object.fromEntries(
    ATTRS.map((k) => [k, z.object({ value: z.enum(["yes", "no", "unknown"]).catch("unknown"), quote: z.string().nullable().catch(null) })]),
  ) as unknown as Record<AttrKey, z.ZodType<{ value: "yes" | "no" | "unknown"; quote: string | null }>>,
);

/** ±90 chars of context around the quote, or a flag if the quote isn't in the source. */
function snippet(src: string, quote: string | null) {
  if (!quote) return "";
  const flat = src.replace(/\s+/g, " ");
  const i = flat.toLowerCase().indexOf(quote.replace(/\s+/g, " ").toLowerCase());
  if (i < 0) return "(QUOTE NOT FOUND IN SOURCE — please check)";
  const a = Math.max(0, i - 90), b = Math.min(flat.length, i + quote.length + 90);
  return `${a > 0 ? "…" : ""}${flat.slice(a, b)}${b < flat.length ? "…" : ""}`;
}

async function main() {
  if (fs.existsSync(GOLD_CSV) && !process.argv.includes("--force")) {
    console.error(`${GOLD_CSV} exists (it may contain your hand corrections). Re-run with --force to overwrite.`);
    process.exit(1);
  }
  fs.mkdirSync(EVAL_DIR, { recursive: true });
  const all = JSON.parse(fs.readFileSync("data/hotels.json", "utf8"));
  const set = pickEvalHotels(all);
  fs.writeFileSync(HOTEL_SET, JSON.stringify(set, null, 2));
  console.log(`eval set: ${set.length} hotels (${set.filter((h) => !h.with_reviews).length} description-only) → ${HOTEL_SET}`);

  let tokIn = 0, tokOut = 0, notFound = 0;
  const rows: string[][] = [];
  const items = loadEvalSet();
  const labelled = await pMap(items, 4, async ({ hotel, meta }, i) => {
    const src = sourceText(hotel);
    const r = await retry(
      () => complete({ job: "enrich", json: true, model: GOLD_MODEL, effort: "high", messages: [{ role: "system", content: SYSTEM }, { role: "user", content: src }] }),
      3,
      hotel.id,
    );
    tokIn += r.inputTokens;
    tokOut += r.outputTokens;
    console.log(`  [${i + 1}/${items.length}] ${hotel.name.slice(0, 40).padEnd(40)} ${r.latencyMs} ms${meta.with_reviews ? "" : "  (description only)"}`);
    return { hotel, src, labels: Schema.parse(JSON.parse(r.text)) };
  });

  for (const { hotel, src, labels } of labelled) {
    for (const k of ATTRS) {
      const { value, quote } = labels[k];
      const snip = snippet(src, value === "unknown" ? null : quote);
      if (snip.startsWith("(QUOTE NOT FOUND")) notFound++;
      rows.push([hotel.id, hotel.name, k, value, value === "unknown" ? "" : (quote ?? ""), snip]);
    }
  }
  writeCSV(GOLD_CSV, ["hotel_id", "hotel_name", "attribute", "value", "quote", "source_snippet"], rows);

  const count = (v: string) => rows.filter((r) => r[3] === v).length;
  console.log(`\nsaved ${GOLD_CSV}: ${rows.length} rows — yes=${count("yes")} no=${count("no")} unknown=${count("unknown")}, ${notFound} quotes not found in source`);
  console.log(`tokens in=${tokIn} out=${tokOut} → $${((tokIn * 2 + tokOut * 10) / 1e6).toFixed(3)} (${GOLD_MODEL})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
