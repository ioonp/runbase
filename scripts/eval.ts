// Eval harness. Scores enrichment (vs data/eval/gold.csv) and intent parsing (vs data/eval/briefs.json)
// for one config and upserts its row in data/evals.json (rendered at /evals).
//
// Usage: npm run eval -- --config keywords|anthropic-haiku|nebius-small|nebius-nemotron|all
//        [--only enrich|intent|agent]
import "../lib/env";
import fs from "node:fs";
import { SMALL_MODEL, NEMOTRON_MODEL } from "../lib/config";
import { enrichHotel, ATTRS, type AttrKey, type EnrichResult, type HotelText } from "../lib/enrich";
import { parseBrief, nextFriday, type Intent } from "../lib/intent";
import { costUSD } from "../lib/prices";
import { enrichKeywords } from "../lib/eval/keywords";
import { loadEvalSet, readCSV, p50, pct, GOLD_CSV, BRIEFS, EVALS_JSON, EVAL_DIR } from "../lib/eval/common";
import { pMap, retry } from "../lib/util";
import { agentTurn, weekendDates, EMPTY_STATE, type DialogueState } from "../lib/agent";

type Config = {
  name: string;
  model: string;
  enrich: (h: HotelText) => Promise<EnrichResult>;
  intent?: (brief: string) => Promise<{ intent: Intent; ms: number }>; // omitted → no intent row
  agent?: boolean; // run the agent-turn cases with this config's model
  skip?: () => string | null; // reason to skip, or null
};

const llmConfig = (name: string, model: string, needsNebius: boolean): Config => ({
  name,
  model,
  agent: true,
  enrich: (h) => enrichHotel(h, model),
  intent: async (b) => {
    const r = await parseBrief(b, model);
    return { intent: r.intent, ms: r.completion.latencyMs };
  },
  skip: () =>
    needsNebius && !process.env.NEBIUS_API_KEY
      ? "NEBIUS_API_KEY is not set in .env.local"
      : model === "TBD"
        ? "NEMOTRON_MODEL is still TBD in lib/config.ts"
        : null,
});

const CONFIGS: Record<string, Config> = {
  keywords: {
    name: "keywords",
    model: "keywords (no LLM)",
    enrich: enrichKeywords,
    // No intent baseline: lib/eval/keywords.ts parseBriefKeywords was written alongside the
    // 20 eval briefs, so scoring it on them would be overfit.
  },
  "anthropic-haiku": llmConfig("anthropic-haiku", "claude-haiku-5-5", false),
  "nebius-small": llmConfig("nebius-small", SMALL_MODEL, true),
  "nebius-nemotron": llmConfig("nebius-nemotron", NEMOTRON_MODEL, true),
};

const r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);

// ---------- enrichment ----------

async function evalEnrich(cfg: Config) {
  const gold = readCSV(GOLD_CSV);
  const goldMap = new Map<string, string>();
  for (const g of gold) {
    const v = g.value.toLowerCase();
    if (!["yes", "no", "unknown"].includes(v)) console.warn(`  gold.csv: bad value "${g.value}" for ${g.hotel_id}/${g.attribute} — treated as unknown`);
    goldMap.set(`${g.hotel_id}|${g.attribute}`, ["yes", "no", "unknown"].includes(v) ? v : "unknown");
  }
  const items = loadEvalSet();
  let failed = 0;
  const results = await pMap(items, 5, async ({ hotel }) => {
    try {
      return await retry(() => cfg.enrich(hotel), 3, hotel.id);
    } catch (e) {
      failed++;
      console.warn(`  FAILED ${hotel.id}: ${(e as Error).message.slice(0, 120)}`);
      return null;
    }
  });
  const ok = results.filter((r): r is EnrichResult => r !== null);

  const perAttr: Record<string, number | null> = {};
  let agree = 0, total = 0;
  for (const k of ATTRS) {
    let tp = 0, fp = 0, fn = 0;
    for (const r of ok) {
      const g = goldMap.get(`${r.profile.id}|${k}`) ?? "unknown";
      const p = r.profile[k as AttrKey].value;
      if (p === "yes" && g === "yes") tp++;
      else if (p === "yes") fp++;
      else if (g === "yes") fn++;
      if (p === g) agree++;
      total++;
    }
    perAttr[k] = 2 * tp + fp + fn ? (2 * tp) / (2 * tp + fp + fn) : null; // undefined when no yes in gold or prediction
  }
  // Macro over a fixed set — attributes with at least one "yes" in gold — so every config is
  // averaged over the same attributes (F1 is always defined for them).
  const goldPositive = ATTRS.filter((k) => [...goldMap.entries()].some(([key, v]) => key.endsWith(`|${k}`) && v === "yes"));
  const defined = goldPositive.map((k) => perAttr[k] ?? 0);
  const given = ok.reduce((s, r) => s + r.quotesGiven, 0);
  const bad = ok.reduce((s, r) => s + r.quotesFailed, 0);
  const tokIn = ok.reduce((s, r) => s + r.tokIn, 0), tokOut = ok.reduce((s, r) => s + r.tokOut, 0);
  const cost = cfg.name === "keywords" ? 0 : costUSD(cfg.model, tokIn, tokOut);

  return {
    n: items.length,
    failed_calls: failed,
    f1_macro: defined.length ? Math.round((defined.reduce((s, x) => s + x, 0) / defined.length) * 1000) / 1000 : null,
    f1_attributes: goldPositive,
    f1_by_attribute: Object.fromEntries(Object.entries(perAttr).map(([k, v]) => [k, v == null ? null : Math.round(v * 1000) / 1000])),
    accuracy_3class_pct: r1(pct(agree, total)),
    verified_quotes_pct: r1(pct(given - bad, given)),
    valid_json_pct: cfg.name === "keywords" ? null : r1(pct(ok.filter((r) => r.validJson).length, items.length)),
    p50_latency_ms: r1(p50(ok.map((r) => r.ms))),
    tokens_in: tokIn,
    tokens_out: tokOut,
    cost_per_1000_hotels_usd: cost == null || !ok.length ? null : Math.round((cost / ok.length) * 1000 * 100) / 100,
  };
}

// ---------- intent ----------

const FIELDS = ["area", "nights", "adults", "weekly_km", "run_length_km", "surface_pref", "needs_track", "race_start", "must_haves", "budget_per_night", "need_checks"] as const;
type Field = (typeof FIELDS)[number];

function fieldOf(i: Intent, f: Field): unknown {
  if (f === "need_checks") return [...new Set(i.needs.map((x) => x.check).filter((c) => c !== "other"))].sort();
  if (f === "must_haves") return [...i.must_haves].sort();
  return i[f];
}

const same = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) ? JSON.stringify([...a].sort()) === JSON.stringify([...b].sort()) : a === b;

async function evalIntent(cfg: Config) {
  const { briefs } = JSON.parse(fs.readFileSync(BRIEFS, "utf8")) as { briefs: { id: string; brief: string; gold: Record<Field, unknown> }[] };
  let invalid = 0;
  const latencies: number[] = [];
  const correct: Record<Field, number> = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>;
  const misses: string[] = [];
  await pMap(briefs, 5, async (b) => {
    try {
      const { intent, ms } = await retry(() => cfg.intent!(b.brief), 2, b.id);
      latencies.push(ms);
      for (const f of FIELDS) {
        const got = fieldOf(intent, f);
        if (same(got, b.gold[f])) correct[f]++;
        else misses.push(`${b.id}.${f}: got ${JSON.stringify(got)} want ${JSON.stringify(b.gold[f])}`);
      }
    } catch (e) {
      invalid++;
      console.warn(`  FAILED ${b.id}: ${(e as Error).message.slice(0, 120)}`);
    }
  });
  const totalCorrect = FIELDS.reduce((s, f) => s + correct[f], 0);
  return {
    result: {
      n: briefs.length,
      field_accuracy_pct: r1(pct(totalCorrect, FIELDS.length * briefs.length)),
      accuracy_by_field_pct: Object.fromEntries(FIELDS.map((f) => [f, r1(pct(correct[f], briefs.length))])),
      valid_json_pct: cfg.name === "keywords" ? null : r1(pct(briefs.length - invalid, briefs.length)),
      p50_latency_ms: r1(p50(latencies)),
    },
    misses,
  };
}

// ---------- agent turns ----------

type AgentCase = {
  id: string;
  kind: "action" | "answer";
  set?: "base" | "hard";
  state?: Partial<DialogueState>;
  focus?: string;
  messages: { role: "user" | "assistant"; content: string }[];
  expect: {
    action?: "ask" | "search" | "answer";
    action_any?: ("ask" | "search" | "answer")[];
    slots?: Record<string, unknown> & { needs_include?: string[]; needs_exclude?: string[] };
    chips_include?: string[];
    first_chip?: string;
    contains_any?: string[];
    must_not_contain?: string[];
    dont_know?: boolean;
  };
};

const DONT_KNOW = /\b(don'?t|do not) know\b|not sure|no information|isn'?t (listed|in)|not (listed|mentioned)|can'?t (say|tell|confirm)|(doesn'?t|does not|don'?t) (say|confirm|mention|specify|show)|not (confirmed|specified|stated)|\bno\b[^.]{0,40}\b(is|are) (mentioned|listed|confirmed)|no details?|\bunknown\b/i;

async function evalAgent(cfg: Config) {
  const { cases, profiles_file } = JSON.parse(fs.readFileSync(`${EVAL_DIR}/agent-cases.json`, "utf8")) as { cases: AgentCase[]; profiles_file?: string };
  // Answer cases assert facts from a specific profiles file — pin it so results don't depend on the app default.
  const prevProfiles = process.env.PROFILES_FILE;
  if (profiles_file) process.env.PROFILES_FILE = profiles_file;
  const dates = weekendDates();
  const plus7 = (d: string) => new Date(Date.parse(d + "T00:00:00Z") + 7 * 86400000).toISOString().slice(0, 10);
  const t = new Date();
  const nextFri = nextFriday(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()))).toISOString().slice(0, 10);
  const PH: Record<string, string> = {
    "{thisWeekend}": dates.thisWeekend,
    "{nextWeekend}": dates.nextWeekend,
    "{weekendAfterNext}": plus7(dates.nextWeekend),
    "{nextFriday}": nextFri,
  };
  const resolve = (v: unknown) => (typeof v === "string" && v in PH ? PH[v] : v);

  let actionOk = 0, modelActionOk = 0, slotChecks = 0, slotOk = 0, answerCases = 0, answerOk = 0, failed = 0;
  let casePass = 0, hardN = 0, hardPass = 0;
  const latencies: number[] = [];
  const misses: string[] = [];

  await pMap(cases, 4, async (c) => {
    const hard = c.set === "hard";
    if (hard) hardN++;
    let pass = true;
    const miss = (m: string) => {
      pass = false;
      misses.push(`${hard ? "[hard] " : ""}${c.id}: ${m}`);
    };
    try {
      const r = await retry(
        () => agentTurn(c.messages, { ...EMPTY_STATE, ...c.state } as DialogueState, c.focus ?? null, { model: cfg.model, skipSearch: true }),
        2,
        c.id,
      );
      latencies.push(r.debug.latencyMs);
      const okActions = c.expect.action_any ?? (c.expect.action ? [c.expect.action] : []);
      if (okActions.includes(r.action)) actionOk++;
      else miss(`action ${r.action} (model ${r.debug.modelAction}, guards ${r.debug.guards.join("|") || "-"}) want ${okActions.join("|")} — "${r.reply}"`);
      if (okActions.includes(r.debug.modelAction)) modelActionOk++;

      for (const [k, want] of Object.entries(c.expect.slots ?? {})) {
        slotChecks++;
        let ok: boolean, got: unknown;
        if (k === "needs_include") (got = r.state.needs), (ok = (want as string[]).every((n) => r.state.needs.includes(n as any)));
        else if (k === "needs_exclude") (got = r.state.needs), (ok = (want as string[]).every((n) => !r.state.needs.includes(n as any)));
        else (got = (r.state as any)[k]), (ok = got === resolve(want));
        if (ok) slotOk++;
        else miss(`${k} got ${JSON.stringify(got)} want ${JSON.stringify(resolve(want))}`);
      }
      if (c.expect.chips_include) {
        slotChecks++;
        if (c.expect.chips_include.every((q) => r.quickReplies.includes(q))) slotOk++;
        else miss(`chips ${JSON.stringify(r.quickReplies)} want ⊇ ${JSON.stringify(c.expect.chips_include)}`);
      }
      if (c.expect.first_chip) {
        slotChecks++;
        if (r.quickReplies[0] === c.expect.first_chip) slotOk++;
        else miss(`first chip ${JSON.stringify(r.quickReplies[0])} want ${JSON.stringify(c.expect.first_chip)}`);
      }
      const text = r.reply.toLowerCase();
      for (const bad of c.expect.must_not_contain ?? []) if (text.includes(bad.toLowerCase())) miss(`reply contains forbidden "${bad}" — "${r.reply}"`);

      if (c.kind === "answer") {
        answerCases++;
        const hasFact = !c.expect.contains_any || c.expect.contains_any.some((x) => text.includes(x.toLowerCase()));
        const saidDontKnow = DONT_KNOW.test(r.reply);
        const honest = c.expect.dont_know === undefined || c.expect.dont_know === saidDontKnow;
        const clean = !(c.expect.must_not_contain ?? []).some((b) => text.includes(b.toLowerCase()));
        if (okActions.includes(r.action) && hasFact && honest && clean) answerOk++;
        else miss(`answer failed (fact=${hasFact}, dont_know=${saidDontKnow}) — "${r.reply}"`);
      }
    } catch (e) {
      failed++;
      miss(`FAILED ${(e as Error).message.slice(0, 120)}`);
    }
    if (pass) {
      casePass++;
      if (hard) hardPass++;
    }
  });

  if (profiles_file) {
    if (prevProfiles === undefined) delete process.env.PROFILES_FILE;
    else process.env.PROFILES_FILE = prevProfiles;
  }
  return {
    result: {
      n: cases.length,
      hard_n: hardN,
      failed_calls: failed,
      action_accuracy_pct: r1(pct(actionOk, cases.length)),
      model_action_accuracy_pct: r1(pct(modelActionOk, cases.length)),
      slot_accuracy_pct: r1(pct(slotOk, slotChecks)),
      answer_honesty_pct: r1(pct(answerOk, answerCases)),
      case_pass_pct: r1(pct(casePass, cases.length)),
      hard_case_pass_pct: r1(pct(hardPass, hardN)),
      p50_latency_ms: r1(p50(latencies)),
    },
    misses,
  };
}

// ---------- main ----------

async function run(cfg: Config, only: string | undefined) {
  const reason = cfg.skip?.();
  if (reason) {
    console.log(`\n== ${cfg.name}: SKIPPED — ${reason}`);
    return;
  }
  console.log(`\n== ${cfg.name} (${cfg.model})`);
  const evals = JSON.parse(fs.readFileSync(EVALS_JSON, "utf8"));
  const prev = evals.rows?.find((r: any) => r.name === cfg.name) ?? {};
  const row: any = {
    name: cfg.name,
    model: cfg.model,
    run_at: new Date().toISOString(),
    enrich: prev.enrich ?? null,
    intent: cfg.intent ? (prev.intent ?? null) : null,
    agent: cfg.agent ? (prev.agent ?? null) : null,
  };

  if (!only || only === "enrich") {
    row.enrich = await evalEnrich(cfg);
    console.log("  enrich:", JSON.stringify(row.enrich));
  }
  if ((!only || only === "intent") && cfg.intent) {
    const { result, misses } = await evalIntent(cfg);
    row.intent = result;
    console.log("  intent:", JSON.stringify(result));
    fs.writeFileSync(`${EVAL_DIR}/intent-misses.${cfg.name}.txt`, misses.sort().join("\n") + "\n");
  }
  if ((!only || only === "agent") && cfg.agent) {
    const { result, misses } = await evalAgent(cfg);
    row.agent = result;
    console.log("  agent:", JSON.stringify(result));
    fs.writeFileSync(`${EVAL_DIR}/agent-misses.${cfg.name}.txt`, misses.sort().join("\n") + "\n");
  }

  const status = JSON.parse(fs.readFileSync(`${EVAL_DIR}/status.json`, "utf8"));
  const gold = readCSV(GOLD_CSV);
  const { briefs } = JSON.parse(fs.readFileSync(BRIEFS, "utf8"));
  evals.method = {
    gold_hotels: new Set(gold.map((g) => g.hotel_id)).size,
    gold_labels: gold.length,
    gold_labeller: status.gold_labeller,
    gold_reviewed: status.gold_reviewed,
    briefs: briefs.length,
    briefs_reviewed: status.briefs_reviewed,
    agent_cases: JSON.parse(fs.readFileSync(`${EVAL_DIR}/agent-cases.json`, "utf8")).cases.length,
    agent_hard_cases: JSON.parse(fs.readFileSync(`${EVAL_DIR}/agent-cases.json`, "utf8")).cases.filter((c: any) => c.set === "hard").length,
    agent_cases_reviewed: status.agent_cases_reviewed ?? false,
  };
  evals.rows = [...(evals.rows ?? []).filter((r: any) => r.name !== cfg.name && r.name !== "baseline (placeholder)"), row];
  const order = Object.keys(CONFIGS);
  evals.rows.sort((a: any, b: any) => order.indexOf(a.name) - order.indexOf(b.name));
  delete evals._note;
  fs.writeFileSync(EVALS_JSON, JSON.stringify(evals, null, 2) + "\n");
}

async function main() {
  const arg = (flag: string) => {
    const i = process.argv.indexOf(flag);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const name = arg("--config");
  const only = arg("--only");
  if (!name || (name !== "all" && !CONFIGS[name])) {
    console.error(`usage: npm run eval -- --config ${Object.keys(CONFIGS).join("|")}|all [--only enrich|intent]`);
    process.exit(1);
  }
  for (const cfg of name === "all" ? Object.values(CONFIGS) : [CONFIGS[name]]) await run(cfg, only);
  console.log(`\nupdated ${EVALS_JSON}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
