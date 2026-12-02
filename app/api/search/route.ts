import { NextResponse } from "next/server";
import { search } from "@/lib/search";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const { brief } = await req.json().catch(() => ({ brief: "" }));
  if (typeof brief !== "string" || !brief.trim()) {
    return NextResponse.json({ error: "brief required" }, { status: 400 });
  }
  try {
    const t0 = Date.now();
    const out = await search(brief.slice(0, 1000));
    console.log(`[search] ${Date.now() - t0} ms intent=${out.intent_model} (${out.intent_ms} ms) results=${out.results.length}`);
    return NextResponse.json(out);
  } catch (e) {
    console.error("[search] failed", e);
    return NextResponse.json({ error: "search failed" }, { status: 502 });
  }
}
