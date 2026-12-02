import { NextResponse } from "next/server";
import { agentTurn, EMPTY_STATE, type DialogueState } from "@/lib/agent";
import type { ChatTurn } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const messages: ChatTurn[] = Array.isArray(body?.messages)
    ? body.messages
        .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string" && m.content.trim())
        .slice(-20)
        .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 1000) }))
    : [];
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "messages must end with a user message" }, { status: 400 });
  }
  // Client-held state: accepted as-is but every field is re-validated inside agentTurn's merge.
  const raw = body?.state && typeof body.state === "object" && JSON.stringify(body.state).length < 4000 ? body.state : {};
  const state: DialogueState = {
    ...EMPTY_STATE,
    area: raw.area === "lisbon-city" || raw.area === "cascais-coast" ? raw.area : null,
    checkin: typeof raw.checkin === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.checkin) ? raw.checkin : null,
    nights: Number.isInteger(raw.nights) && raw.nights > 0 && raw.nights <= 30 ? raw.nights : null,
    adults: Number.isInteger(raw.adults) && raw.adults > 0 && raw.adults <= 6 ? raw.adults : 1,
    needs: Array.isArray(raw.needs) ? raw.needs.filter((x: unknown) => typeof x === "string").slice(0, 8) : [],
    budget: typeof raw.budget === "number" && raw.budget > 0 ? raw.budget : null,
    shownHotelIds: Array.isArray(raw.shownHotelIds) ? raw.shownHotelIds.filter((x: unknown) => typeof x === "string").slice(0, 9) : [],
    askStreak: Number.isInteger(raw.askStreak) ? Math.max(0, Math.min(5, raw.askStreak)) : 0,
  };
  const focusHotelId = typeof body?.focusHotelId === "string" ? body.focusHotelId : null;

  try {
    const t0 = Date.now();
    const out = await agentTurn(messages, state, focusHotelId);
    console.log(`[chat] ${Date.now() - t0} ms action=${out.action} results=${out.results.length}`);
    const { debug: _debug, ...publicOut } = out;
    return NextResponse.json(publicOut);
  } catch (e) {
    console.error("[chat] failed", e);
    return NextResponse.json({ error: "chat failed" }, { status: 502 });
  }
}
