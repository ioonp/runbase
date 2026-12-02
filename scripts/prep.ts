// M1: pick ~40 Lisbon + Cascais hotels, fetch details + reviews, save data/hotels.json
import "../lib/env";
import fs from "node:fs";
import { lite } from "../lib/clients";
import { pMap, retry, stripHtml, haversineKm } from "../lib/util";

const TARGET = { lisbon: 28, cascais: 12 };
const NEAR_LOOP_KM = 1.5;
const PER_LOOP = 2;

type ListHotel = { id: string; name: string; city: string; latitude: number; longitude: number; main_photo: string; thumbnail: string; stars: number; rating: number; reviewCount: number };

const quality = (h: ListHotel) => (h.rating ?? 0) + Math.log10((h.reviewCount ?? 0) + 1);

async function list(city: string): Promise<ListHotel[]> {
  const r = await lite<{ data: ListHotel[] }>(`/data/hotels?countryCode=PT&cityName=${encodeURIComponent(city)}&limit=5000`);
  return r.data.filter((h) => h.main_photo && h.latitude && h.longitude && (h.stars ?? 0) >= 3 && (h.rating ?? 0) >= 8 && (h.reviewCount ?? 0) >= 100);
}

function pick(pool: ListHotel[], loops: any[], n: number) {
  const chosen = new Map<string, ListHotel>();
  const sorted = [...pool].sort((a, b) => quality(b) - quality(a));
  for (const loop of loops) {
    sorted
      .filter((h) => !chosen.has(h.id) && haversineKm(loop, { lat: h.latitude, lng: h.longitude }) <= NEAR_LOOP_KM)
      .slice(0, PER_LOOP)
      .forEach((h) => chosen.size < n && chosen.set(h.id, h));
  }
  for (const h of sorted) if (chosen.size < n && !chosen.has(h.id)) chosen.set(h.id, h);
  return [...chosen.values()];
}

async function main() {
  const { loops } = JSON.parse(fs.readFileSync("data/loops.json", "utf8"));
  const lisLoops = loops.filter((l: any) => l.lng > -9.3);
  const casLoops = loops.filter((l: any) => l.lng <= -9.3);

  const lisbon = await list("Lisbon");
  const cascais = [...(await list("Cascais")), ...(await list("Estoril"))];
  console.log(`candidates after filter: Lisbon ${lisbon.length}, Cascais/Estoril ${cascais.length}`);

  const picked = [
    ...pick(lisbon, lisLoops, TARGET.lisbon).map((h) => ({ ...h, region: "Lisbon" })),
    ...pick(cascais, casLoops, TARGET.cascais).map((h) => ({ ...h, region: "Cascais" })),
  ];
  console.log(`picked ${picked.length} hotels; fetching details + reviews…`);

  const hotels = await pMap(picked, 5, async (h, i) => {
    const [detail, reviews] = await Promise.all([
      retry(() => lite<any>(`/data/hotel?hotelId=${h.id}`), 3, h.id),
      retry(() => lite<any>(`/data/reviews?hotelId=${h.id}&limit=30`), 3, h.id).catch(() => ({ data: [] })),
    ]);
    const d = detail.data;
    const revs = (reviews.data ?? []).map((r: any) => ({
      type: r.type ?? null,
      score: r.averageScore ?? null,
      headline: r.headline ?? "",
      pros: r.pros ?? "",
      cons: r.cons ?? "",
    }));
    console.log(`  [${i + 1}/${picked.length}] ${h.name} — ${revs.length} reviews`);
    return {
      id: h.id,
      name: h.name,
      region: h.region,
      city: h.city,
      lat: h.latitude,
      lng: h.longitude,
      stars: h.stars,
      rating: h.rating,
      reviewCount: h.reviewCount,
      main_photo: h.main_photo,
      thumbnail: h.thumbnail,
      images: (d.hotelImages ?? []).slice(0, 8).map((x: any) => x.urlHd || x.url),
      description: stripHtml(d.hotelDescription),
      facilities: d.hotelFacilities ?? (d.facilities ?? []).map((f: any) => f.name),
      checkin: d.checkinCheckoutTimes ?? null,
      reviews: revs,
    };
  });

  fs.writeFileSync("data/hotels.json", JSON.stringify(hotels, null, 2));
  const withReviews = hotels.filter((h) => h.reviews.length > 0).length;
  const totalReviews = hotels.reduce((s, h) => s + h.reviews.length, 0);
  console.log(`\nsaved data/hotels.json: ${hotels.length} hotels, ${withReviews} with reviews (${totalReviews} reviews total)`);
  const loopCover = loops.map((l: any) => `${l.id}: ${hotels.filter((h) => haversineKm(l, h) <= NEAR_LOOP_KM).length}`);
  console.log(`hotels within ${NEAR_LOOP_KM} km per loop → ${loopCover.join(", ")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
