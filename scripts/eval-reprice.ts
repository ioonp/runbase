// Recompute enrichment cost per 1,000 hotels in data/evals.json from the stored token counts,
// using the current lib/prices.ts — no model calls. Usage: npx tsx scripts/eval-reprice.ts
import fs from "node:fs";
import { costUSD } from "../lib/prices";

const FILE = "data/evals.json";
const evals = JSON.parse(fs.readFileSync(FILE, "utf8"));

for (const row of evals.rows) {
  if (!row.enrich || row.name === "keywords") continue;
  const ok = row.enrich.n - (row.enrich.failed_calls ?? 0);
  const cost = costUSD(row.model, row.enrich.tokens_in, row.enrich.tokens_out);
  row.enrich.cost_per_1000_hotels_usd = cost == null || ok <= 0 ? null : Math.round((cost / ok) * 1000 * 100) / 100;
  console.log(
    `${row.name.padEnd(16)} ${row.model.padEnd(36)} in=${row.enrich.tokens_in} out=${row.enrich.tokens_out} → ` +
      (row.enrich.cost_per_1000_hotels_usd == null ? "price unknown" : `$${row.enrich.cost_per_1000_hotels_usd} per 1,000 hotels`),
  );
}

fs.writeFileSync(FILE, JSON.stringify(evals, null, 2) + "\n");
