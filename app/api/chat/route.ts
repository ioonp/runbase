import { NextResponse } from "next/server";
import { chatTurn } from "@/lib/chat";
import type { Intent } from "@/lib/intent";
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
  const previousIntent: Intent | null =
    body?.previousIntent && typeof body.previousIntent === "object" && JSON.stringify(body.previousIntent).length < 4000
      ? body.previousIntent
      : null;

  try {
    const t0 = Date.now();
    const out = await chatTurn(messages, previousIntent);
    console.log(`[chat] ${Date.now() - t0} ms results=${out.results.length}`);
    return NextResponse.json(out);
  } catch (e) {
    console.error("[chat] failed", e);
    return NextResponse.json({ error: "chat failed" }, { status: 502 });
  }
}
