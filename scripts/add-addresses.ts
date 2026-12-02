// One-off: add LiteAPI street addresses to data/hotels.json (prep.ts didn't keep them).
import "../lib/env";
import fs from "node:fs";
import { lite } from "../lib/clients";

async function main() {
  const hotels = JSON.parse(fs.readFileSync("data/hotels.json", "utf8"));
  const byId = new Map<string, { address?: string; city?: string; zip?: string }>();
  for (const city of ["Lisbon", "Cascais", "Estoril"]) {
    const r = await lite<{ data: any[] }>(`/data/hotels?countryCode=PT&cityName=${city}&limit=5000`);
    for (const h of r.data) byId.set(h.id, { address: h.address, city: h.city, zip: h.zip });
  }
  let n = 0;
  for (const h of hotels) {
    const x = byId.get(h.id);
    if (x?.address) {
      h.address = [x.address, x.zip, x.city].filter(Boolean).join(", ");
      n++;
    } else h.address = null;
  }
  fs.writeFileSync("data/hotels.json", JSON.stringify(hotels, null, 2));
  console.log(`addresses added for ${n}/${hotels.length} hotels`);
  for (const h of hotels.slice(0, 3)) console.log(`  ${h.name} → ${h.address}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
