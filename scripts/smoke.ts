import "../lib/env";
import { nebius, lite } from "../lib/clients";

async function main() {
  if (!process.env.NEBIUS_API_KEY) {
    console.log("== Token Factory: SKIPPED (NEBIUS_API_KEY empty) ==");
  } else {
    const client = nebius();
    const models = await client.models.list();
    const ids = models.data.map((m) => m.id).sort();
    console.log(`\n== Token Factory models (${ids.length}) ==`);
    ids.forEach((id) => console.log(" ", id));

    const pick =
      process.env.SMOKE_MODEL ??
      ids.find((id) => /gpt-oss-20b/i.test(id)) ??
      ids[0];
    const t0 = Date.now();
    const chat = await client.chat.completions.create({
      model: pick,
      messages: [{ role: "user", content: "Reply with exactly: pong" }],
      max_tokens: 200,
    });
    console.log(`\n== Chat (${pick}, ${Date.now() - t0} ms) ==`);
    console.log(" ", chat.choices[0].message.content, chat.usage);
  }

  const hotels = await lite<{ data: any[] }>(
    `/data/hotels?countryCode=PT&cityName=Lisbon&limit=5`,
  );
  console.log(`\n== LiteAPI hotels Lisbon (${hotels.data.length}) ==`);
  for (const h of hotels.data) {
    console.log(
      `  ${h.id} | ${h.name} | ${h.latitude},${h.longitude} | ${h.main_photo}`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
