// "Why these models": which model does what, why, and what a mistake would cost.
// Numbers come from data/evals.json so the text stays in sync with the latest runs.

type Num = number | null | undefined;
export type EvalRow = {
  name: string;
  model: string;
  enrich: { f1_macro: Num; verified_quotes_pct: Num; cost_per_1000_hotels_usd: Num } | null;
  intent: { field_accuracy_pct: Num } | null;
  agent?: { action_accuracy_pct: Num; answer_honesty_pct: Num; p50_latency_ms: Num } | null;
};

// From the full 40-hotel production enrichment runs (scripts/enrich.ts logs), not the 30-hotel gold set.
const FULL_RUN = { nemotronBadQuotesPct: 1.1, qwenBadQuotesPct: 21.7, nemotronTotalUsd: 0.08, hotels: 40 };
// Typical live agent turn from Vercel logs: ~1,000 input + ~400 output tokens at $0.30 / $0.90 per 1M.
const AGENT_TURN_USD = "≈ $0.0007";

const dash = "—";
const f2 = (v: Num) => (v == null ? dash : v.toFixed(2));
const pc = (v: Num) => (v == null ? dash : `${v.toFixed(1)}%`);
const sec = (v: Num) => (v == null ? dash : `${(v / 1000).toFixed(1)} s`);
const usd = (v: Num) => (v == null ? dash : `$${v.toFixed(2)}`);

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-[16px] border border-line bg-card p-4">{children}</div>;
}

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="space-y-2.5">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-muted">{k}</dt>
          <dd className="text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function ModelChoices({ rows }: { rows: EvalRow[] }) {
  const row = (name: string) => rows.find((r) => r.name === name);
  const N = row("nebius-nemotron"), Q = row("nebius-small"), H = row("anthropic-haiku"), K = row("keywords");
  const enrichCount = rows.filter((r) => r.enrich).length;

  const jobs = [
    {
      job: "Hotel enrichment",
      what: "Reads descriptions and reviews; decides early breakfast, quiet, pool… with a verbatim quote as proof.",
      runs: "Once per hotel, offline",
      model: "Nemotron Super",
      risk: "A wrong ✓ (“Quiet” when it isn’t) means a bad stay and lost trust.",
    },
    {
      job: "Conversation agent",
      what: "Understands each message, then asks, searches or answers.",
      runs: "Every message, live",
      model: "Nemotron Super",
      risk: "Wrong dates or area show wrong prices; an invented answer is a trust and legal risk.",
    },
    {
      job: "Prices, availability, ranking, checks",
      what: "Live rates and photos from LiteAPI; ranking and ✓/✗ computed in code.",
      runs: "Every search",
      model: "No model: code + LiteAPI",
      risk: "Prices are never invented; checks give the same answer every time.",
    },
  ];

  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="font-medium text-ink">Why these models</h2>
        <p className="text-muted">Each AI job is judged on what a mistake costs. Anything involving money stays in code.</p>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {jobs.map((j) => (
          <Card key={j.job}>
            <p className="text-[16px] font-medium text-ink">{j.job}</p>
            <p className="mt-1 text-muted">{j.what}</p>
            <div className="mt-3">
              <Facts
                items={[
                  ["Runs", j.runs],
                  ["Model", <span key="m" className="font-medium">{j.model}</span>],
                  ["A mistake costs", j.risk],
                ]}
              />
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Card>
          <p className="text-[16px] font-medium text-ink">Enrichment → Nemotron Super</p>
          <p className="mt-0.5 font-mono text-[12px] text-muted">nvidia/nemotron-3-super-120b-a12b</p>
          <div className="mt-3">
            <Facts
              items={[
                ["What matters", "Accuracy. It runs once per hotel and nobody waits for it."],
                [
                  "Evidence",
                  `Best F1 of ${enrichCount} configs (${f2(N?.enrich?.f1_macro)}); ${pc(N?.enrich?.verified_quotes_pct)} verified quotes on the gold set; ${FULL_RUN.nemotronBadQuotesPct}% bad quotes across all ${FULL_RUN.hotels} hotels.`,
                ],
                [
                  "Cheaper option",
                  `Qwen3-30B costs ${usd(Q?.enrich?.cost_per_1000_hotels_usd)} vs ${usd(N?.enrich?.cost_per_1000_hotels_usd)} per 1,000 hotels, but F1 ${f2(Q?.enrich?.f1_macro)} and ${FULL_RUN.qwenBadQuotesPct}% of quotes not found in the source.`,
                ],
                [
                  "Business case",
                  `The ✓/✗ checks are the product’s promise. Enriching the whole catalogue cost $${FULL_RUN.nemotronTotalUsd.toFixed(2)}.`,
                ],
              ]}
            />
          </div>
        </Card>

        <Card>
          <p className="text-[16px] font-medium text-ink">Conversation agent → Nemotron Super</p>
          <p className="mt-0.5 font-mono text-[12px] text-muted">nvidia/nemotron-3-super-120b-a12b</p>
          <div className="mt-3">
            <Facts
              items={[
                ["What matters", "Right decisions and honest answers, at chat speed."],
                [
                  "Evidence",
                  `Right action ${pc(N?.agent?.action_accuracy_pct)}; answer honesty ${pc(N?.agent?.answer_honesty_pct)}; intent accuracy ${pc(N?.intent?.field_accuracy_pct)} (Haiku ${pc(H?.intent?.field_accuracy_pct)}).`,
                ],
                [
                  "Cheaper option",
                  `Qwen3-30B: right action ${pc(Q?.agent?.action_accuracy_pct)}, honesty ${pc(Q?.agent?.answer_honesty_pct)}; it invented a nightly price in testing.`,
                ],
                [
                  "Trade-off",
                  `Median turn ${sec(N?.agent?.p50_latency_ms)} vs Haiku ${sec(H?.agent?.p50_latency_ms)}; acceptable, since a search also waits for live rates.`,
                ],
                [
                  "Business case",
                  `${AGENT_TURN_USD} per turn, so a booking chat costs under a cent; a wrong price or invented fact costs the booking. NVIDIA open model on Nebius Token Factory.`,
                ],
              ]}
            />
          </div>
        </Card>
      </div>

      <Card>
        <p className="font-medium text-ink">Comparison rows (not used in the app)</p>
        <ul className="mt-2 space-y-1.5">
          <li>
            <span className="font-medium text-ink">keywords</span>
            <span className="text-muted"> · no AI, the floor: F1 {f2(K?.enrich?.f1_macro)} vs {f2(N?.enrich?.f1_macro)}; can’t read German or Portuguese reviews.</span>
          </li>
          <li>
            <span className="font-medium text-ink">anthropic-haiku</span>
            <span className="text-muted"> · closed model; dev stand-in and quality reference. Shows the open model holds up.</span>
          </li>
          <li>
            <span className="font-medium text-ink">nebius-small (Qwen3-30B)</span>
            <span className="text-muted"> · the cheapest candidate; shows why cheapest isn’t safest.</span>
          </li>
          <li>
            <span className="font-medium text-ink">claude-sonnet-5-5</span>
            <span className="text-muted"> · drafted the gold answers only, a different model from those tested.</span>
          </li>
        </ul>
      </Card>
    </section>
  );
}
