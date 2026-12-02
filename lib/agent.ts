// One agent turn: the model proposes ONE action (ask | search | answer) + reply + quick replies +
// state update; code then enforces the rules (slots, ask streak, question count, reply length).
import { z } from "zod";
import { complete, type ChatMessage } from "./llm";
import { AREAS, areaById, areaByLabel, type AreaId } from "./areas";
import { NEED_KEYS, NEED_HINTS, type NeedKey } from "./needs";
import { hotels, profiles } from "./data";
import { logIntentCall, nextFriday } from "./intent";
import { search } from "./search";
import type { ChatTurn, Stay } from "./types";

export type DialogueState = {
  area: AreaId | null;
  checkin: string | null; // YYYY-MM-DD
  nights: number | null;
  adults: number;
  needs: NeedKey[];
  budget: number | null;
  shownHotelIds: string[]; // most recent first
  askStreak: number; // consecutive "ask" turns, for the max-2 guard
};

export const EMPTY_STATE: DialogueState = {
  area: null,
  checkin: null,
  nights: null,
  adults: 1,
  needs: [],
  budget: null,
  shownHotelIds: [],
  askStreak: 0,
};

export type Action = "ask" | "search" | "answer";
export type AgentResult = {
  action: Action;
  reply: string;
  quickReplies: string[];
  state: DialogueState;
  results: Stay[];
  debug: { modelAction: Action; guards: string[]; latencyMs: number; inputTokens: number; outputTokens: number; model: string };
};

// ---------- dates ----------

const iso = (d: Date) => d.toISOString().slice(0, 10);
const todayUTC = () => {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
};
const plusDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

export function weekendDates() {
  const t = todayUTC();
  const dow = t.getUTCDay(); // 0 Sun … 6 Sat
  const thisWeekend = dow === 6 || dow === 0 ? t : plusDays(t, 5 - dow);
  const nextWeekend = dow === 6 || dow === 0 ? nextFriday(t) : plusDays(thisWeekend, 7);
  return { thisWeekend: iso(thisWeekend), nextWeekend: iso(nextWeekend) };
}

export const DATE_CHIPS = ["This weekend · 2 nights", "Next weekend · 3 nights", "Pick dates"];
const AREA_CHIPS = AREAS.map((a) => a.label);

/** Deterministic reading of tappable replies; code wins over the model for these. */
function overridesFrom(message: string): Partial<DialogueState> {
  const m = message.trim();
  const area = areaByLabel(m);
  if (area) return { area: area.id };
  const { thisWeekend, nextWeekend } = weekendDates();
  if (/^this weekend · 2 nights$/i.test(m)) return { checkin: thisWeekend, nights: 2 };
  if (/^next weekend · 3 nights$/i.test(m)) return { checkin: nextWeekend, nights: 3 };
  const picked = m.match(/^check in (\d{4}-\d{2}-\d{2}) · (\d{1,2}) nights?$/i);
  if (picked) return { checkin: picked[1], nights: Number(picked[2]) };
  return {};
}

// ---------- model I/O ----------

const ModelOut = z.object({
  action: z.enum(["ask", "search", "answer"]).catch("ask"),
  reply: z.string().catch(""),
  quickReplies: z.array(z.string()).catch([]),
  stateUpdate: z
    .object({
      area: z.string().nullable().optional().catch(undefined),
      checkin: z.string().nullable().optional().catch(undefined),
      nights: z.number().nullable().optional().catch(undefined),
      adults: z.number().nullable().optional().catch(undefined),
      needs: z.array(z.string()).optional().catch(undefined),
      budget: z.number().nullable().optional().catch(undefined),
    })
    .catch({}),
});

function systemPrompt() {
  const { thisWeekend, nextWeekend } = weekendDates();
  const today = todayUTC();
  return `You are mova's trip assistant for runners and active travellers. Today is ${iso(today)} (${today.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}).
Each turn choose ONE action:
- "ask": you need information. At most 2 questions. Give 2–4 quickReplies the user can tap.
- "search": find hotels. Only when area, checkin and nights are all known (including your stateUpdate). As soon as they are known, search: don't ask optional questions (running style, extra needs, budget) first — the user can refine after seeing results.
- "answer": the user asks about hotels already shown. Answer in ONE plain sentence ONLY from SHOWN HOTELS data (fields: name, city, address, stars, review_score, profile). If a field answers it, state it directly, e.g. "Hotel X is in Cascais." Say "I don't know" only when no field answers it, and never combine the two. "this one"/"it"/"that hotel" = the FOCUS hotel if given, else the first shown hotel (don't explain which one you picked). No new search.
COVERAGE (we only have hotels here):
${AREAS.map((a) => `- ${a.id}: "${a.label}" — ${a.vibe.join(", ")}`).join("\n")}
Rules:
- If the user wants a destination outside coverage (another city or country), say honestly that we're live on the Lisbon coast for now, mention what the closest area offers, and give the coverage labels as quickReplies, closest match first. Example reply: "We're live on the Lisbon coast for now: ocean runs and Sintra trails. Want that?" quickReplies ["Cascais & Guincho coast", "Lisbon city"].
- If area is known but dates are missing, ask for dates with quickReplies ${JSON.stringify(DATE_CHIPS)}.
- "This weekend" = checkin ${thisWeekend}. "Next weekend" = checkin ${nextWeekend}.
- reply: max 25 words, friendly, plain text. No hotel facts unless taken from SHOWN HOTELS.
- stateUpdate: only fields that change. area = an area id. checkin = YYYY-MM-DD. nights, adults, budget (EUR per night) = numbers.
  needs = the FULL updated list of keys the user wants, from: ${NEED_KEYS.map((k) => `${k} (${NEED_HINTS[k]})`).join("; ")}.
  Record needs as soon as the user mentions them — on EVERY action, including "ask" (e.g. "beautiful places for running plus some trail runs" → ["scenic_run", "trail_loop"]).
Return JSON only: {"action": "...", "reply": "...", "quickReplies": [...], "stateUpdate": {...}}`;
}

function shownHotels(state: DialogueState) {
  const profs = profiles();
  return state.shownHotelIds.slice(0, 6).flatMap((id) => {
    const h = hotels.find((x) => x.id === id);
    if (!h) return [];
    const p = profs.get(id);
    const profile = p
      ? Object.fromEntries(
          Object.entries(p)
            .filter(([k]) => k !== "id" && k !== "name")
            .map(([k, v]: [string, any]) => [k, v.quote ? `${v.value} ("${v.quote}")` : v.value]),
        )
      : {};
    return [{ id: h.id, name: h.name, city: h.city, address: (h as any).address ?? null, stars: h.stars, review_score: h.rating, profile }];
  });
}

// ---------- guards ----------

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

function cleanReply(reply: string, maxQuestions = 2): string {
  let r = reply.replace(/\s+/g, " ").trim();
  // at most N questions: cut after the Nth "?"
  let count = 0;
  for (let i = 0; i < r.length; i++) {
    if (r[i] === "?" && ++count === maxQuestions) {
      r = r.slice(0, i + 1);
      break;
    }
  }
  const w = words(r);
  if (w.length > 25) r = w.slice(0, 25).join(" ").replace(/[,;:]$/, "") + "…";
  return r;
}

function sanitizeUpdate(u: z.infer<typeof ModelOut>["stateUpdate"]): Partial<DialogueState> {
  const out: Partial<DialogueState> = {};
  if (u.area !== undefined) {
    const a = areaById(u.area ?? "") ?? (u.area ? areaByLabel(u.area) : undefined);
    if (a) out.area = a.id;
  }
  if (u.checkin && /^\d{4}-\d{2}-\d{2}$/.test(u.checkin) && u.checkin >= iso(todayUTC())) out.checkin = u.checkin;
  if (typeof u.nights === "number" && u.nights >= 1) out.nights = Math.min(30, Math.round(u.nights));
  if (typeof u.adults === "number" && u.adults >= 1) out.adults = Math.min(6, Math.round(u.adults));
  if (u.needs) out.needs = [...new Set(u.needs.filter((k): k is NeedKey => (NEED_KEYS as readonly string[]).includes(k)))];
  if (u.budget !== undefined) out.budget = typeof u.budget === "number" && u.budget > 0 ? Math.round(u.budget) : null;
  return out;
}

function missingSlot(s: DialogueState): "area" | "dates" | null {
  if (!s.area) return "area";
  if (!s.checkin || !s.nights) return "dates";
  return null;
}

const ASK_FOR: Record<"area" | "dates", { reply: string; chips: string[] }> = {
  area: { reply: "Where should we look? We're live on the Lisbon coast for now.", chips: AREA_CHIPS },
  dates: { reply: "When are you going, and for how many nights?", chips: DATE_CHIPS },
};

// ---------- turn ----------

export async function agentTurn(
  messages: ChatTurn[],
  incoming: DialogueState,
  focusHotelId: string | null,
  opts: { model?: string; skipSearch?: boolean } = {}, // evals: any model, no LiteAPI call
): Promise<AgentResult> {
  const state: DialogueState = { ...EMPTY_STATE, ...incoming };
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const transcript = messages
    .slice(-12)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join("\n");

  const { askStreak: _s, ...stateForModel } = state;
  const prompt: ChatMessage[] = [
    { role: "system", content: systemPrompt() },
    {
      role: "user",
      content: `STATE: ${JSON.stringify(stateForModel)}\nFOCUS hotel: ${focusHotelId ?? "none"}\nSHOWN HOTELS: ${JSON.stringify(shownHotels(state))}\n\nCONVERSATION:\n${transcript}`,
    },
  ];

  const r = await complete({ job: "intent", json: true, messages: prompt, model: opts.model });
  const out = ModelOut.parse(JSON.parse(r.text));

  // merge: model update, then deterministic overrides from tapped replies
  const next: DialogueState = { ...state, ...sanitizeUpdate(out.stateUpdate), ...overridesFrom(lastUser) };
  let action: Action = out.action;
  let reply = out.reply;
  let quickReplies = out.quickReplies.map((q) => q.trim()).filter(Boolean).slice(0, 4);
  const guards: string[] = [];

  if (action === "answer" && next.shownHotelIds.length === 0 && missingSlot(next)) {
    // nothing shown yet — treat as a clarifying turn
    action = "ask";
    guards.push("answer-without-hotels→ask");
  }

  if (action === "search" && missingSlot(next)) {
    const slot = missingSlot(next)!;
    action = "ask";
    reply = ASK_FOR[slot].reply;
    guards.push(`search-missing-${slot}→ask`);
  }

  // Every slot is filled and something changed (or nothing shown yet): optional questions wait — search.
  const searchKey = (s: DialogueState) => JSON.stringify([s.area, s.checkin, s.nights, s.adults, [...s.needs].sort(), s.budget]);
  if (action === "ask" && !missingSlot(next) && (next.shownHotelIds.length === 0 || searchKey(next) !== searchKey(state))) {
    action = "search";
    const d = new Date(next.checkin! + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    reply = `Searching ${areaById(next.area)!.label} from ${d}, ${next.nights} ${next.nights === 1 ? "night" : "nights"}.`;
    guards.push("ask-with-all-slots→search");
  }

  if (action === "ask") {
    if (state.askStreak >= 2) {
      // never 3 clarifying turns in a row: search with defaults
      if (!next.area) next.area = "lisbon-city";
      const datesDefaulted = !next.checkin || !next.nights;
      if (datesDefaulted) {
        next.checkin = iso(nextFriday(todayUTC()));
        next.nights = 2;
      }
      action = "search";
      const where = areaById(next.area)!.label;
      reply = datesDefaulted ? `Searching ${where} for next Friday, 2 nights. Change anything anytime.` : `Searching ${where}. Change anything anytime.`;
      guards.push("ask-streak→search-with-defaults");
    } else {
      const slot = missingSlot(next);
      // the missing slot decides the chips, so the user can always answer with one tap
      if (slot === "area") quickReplies = AREA_CHIPS.slice().sort((a, b) => (quickReplies.indexOf(a) + 1 || 9) - (quickReplies.indexOf(b) + 1 || 9));
      else if (slot === "dates") quickReplies = DATE_CHIPS;
      else if (quickReplies.length < 2) quickReplies = [...quickReplies, "Search now", "Change dates"].slice(0, 4);
    }
  }

  reply = cleanReply(reply || (action === "search" ? "Here are stays that fit." : "Tell me a bit more?"));

  let results: Stay[] = [];
  if (action === "search" && !opts.skipSearch) {
    results = await search({
      area: next.area!,
      checkin: next.checkin!,
      nights: next.nights!,
      adults: next.adults,
      needs: next.needs,
      budget: next.budget,
    });
    if (!results.length) {
      reply = "No live rates for those dates. Try other dates?";
      quickReplies = DATE_CHIPS;
    }
    next.shownHotelIds = [...new Set([...results.map((x) => x.id), ...next.shownHotelIds])].slice(0, 9);
  }
  if (action !== "ask") quickReplies = action === "search" && results.length ? quickReplies.slice(0, 4) : action === "answer" ? [] : quickReplies;
  next.askStreak = action === "ask" ? state.askStreak + 1 : 0;

  logIntentCall({
    kind: "agent",
    message: lastUser,
    provider: r.provider,
    model: r.model,
    ok: true,
    model_action: out.action,
    action,
    guards,
    state_update: out.stateUpdate,
    latency_ms: r.latencyMs,
    tokens_in: r.inputTokens,
    tokens_out: r.outputTokens,
  });

  return {
    action,
    reply,
    quickReplies,
    state: next,
    results,
    debug: { modelAction: out.action, guards, latencyMs: r.latencyMs, inputTokens: r.inputTokens, outputTokens: r.outputTokens, model: r.model },
  };
}
