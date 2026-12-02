// Smoke test: Nebius model list (if NEBIUS_API_KEY set), one complete() call, one LiteAPI call.
import "../lib/env";
import { complete, listNebiusModels } from "../lib/llm";
import { lite } from "../lib/clients";

async function main() {
  if (process.env.NEBIUS_API_KEY) {
    const ids = await listNebiusModels();
    console.log(`\n== Token Factory models (${ids.length}) ==`);
    ids.forEach((id) => console.log(" ", id));
  } else {
    console.log("== Token Factory model list: SKIPPED (NEBIUS_API_KEY empty) ==");
  }

  const r = await complete({ job: "reply", json: false, messages: [{ role: "user", content: "Reply with exactly: pong" }] });
  console.log(`\n== complete() ${r.provider}/${r.model} ${r.latencyMs} ms in=${r.inputTokens} out=${r.outputTokens} ==\n  ${r.text}`);

  const hotels = await lite<{ data: any[] }>(`/data/hotels?countryCode=PT&cityName=Lisbon&limit=5`);
  console.log(`\n== LiteAPI hotels Lisbon (${hotels.data.length}) ==`);
  for (const h of hotels.data) console.log(`  ${h.id} | ${h.name} | ${h.latitude},${h.longitude} | ${h.main_photo}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
