import Link from "next/link";
import evalsData from "@/data/evals.json";
import ModelChoices, { type EvalRow } from "./ModelChoices";

export const metadata = { title: "mova evals" };

type Num = number | null | undefined;
type Row = {
  name: string;
  model: string;
  enrich: { f1_macro: Num; f1_attributes?: string[]; verified_quotes_pct: Num; valid_json_pct: Num; p50_latency_ms: Num; cost_per_1000_hotels_usd: Num } | null;
  intent: { field_accuracy_pct: Num; valid_json_pct: Num; p50_latency_ms: Num } | null;
  agent?: { action_accuracy_pct: Num; model_action_accuracy_pct: Num; slot_accuracy_pct: Num; answer_honesty_pct: Num; hard_case_pass_pct?: Num; hard_n?: number; p50_latency_ms: Num } | null;
};
type Method = {
  gold_hotels: number;
  gold_labels: number;
  gold_labeller: string;
  gold_reviewed: boolean;
  briefs: number;
  briefs_reviewed: boolean;
  agent_cases?: number;
  agent_hard_cases?: number;
  agent_cases_reviewed?: boolean;
};

const evals = evalsData as unknown as { rows: Row[]; method?: Method };

const dash = "—";
const f2 = (v: Num) => (v == null ? dash : v.toFixed(2));
const pc = (v: Num) => (v == null ? dash : `${v.toFixed(1)}%`);
const ms = (v: Num) => (v == null ? dash : v < 1 ? "<1 ms" : `${Math.round(v).toLocaleString("en-US")} ms`);
const usd = (v: Num) => (v == null ? dash : `$${v.toFixed(2)}`);

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto rounded-[16px] border border-line bg-card">
      <table className="w-full">
        <thead>
          <tr className="border-b border-line text-muted">
            {head.map((h, i) => (
              <th key={h} className={`whitespace-nowrap px-3 py-3 font-medium ${i < 2 ? "text-left" : "text-right"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r[0])} className="border-b border-line last:border-0">
              {r.map((c, i) => (
                <td
                  key={i}
                  className={`whitespace-nowrap px-3 py-3 tabular-nums ${i === 0 ? "font-medium text-ink" : i === 1 ? "text-muted" : "text-right text-ink"}`}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function EvalsPage() {
  const rows = evals.rows ?? [];
  const m = evals.method;
  const enrichRows = rows.filter((r) => r.enrich);
  const intentRows = rows.filter((r) => r.intent);
  const agentRows = rows.filter((r) => r.agent);

  return (
    <main className="mx-auto max-w-5xl space-y-10 px-4 py-10">
      <h1 className="flex items-baseline gap-2">
        <Link href="/" className="text-[20px] font-semibold tracking-tight text-accent">
          mova
        </Link>
        <span className="text-muted">evals</span>
      </h1>

      <ModelChoices rows={rows as unknown as EvalRow[]} />

      <section className="space-y-3">
        <h2 className="font-medium text-ink">Hotel enrichment</h2>
        {enrichRows.length ? (
          <Table
            head={["Config", "Model", "F1 (macro)", "Verified quotes", "Valid JSON", "p50 latency", "Cost / 1,000 hotels"]}
            rows={enrichRows.map((r) => [
              r.name,
              r.model,
              f2(r.enrich!.f1_macro),
              pc(r.enrich!.verified_quotes_pct),
              pc(r.enrich!.valid_json_pct),
              ms(r.enrich!.p50_latency_ms),
              usd(r.enrich!.cost_per_1000_hotels_usd),
            ])}
          />
        ) : (
          <p className="text-muted">No runs yet.</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium text-ink">Intent parsing</h2>
        {intentRows.length ? (
          <Table
            head={["Config", "Model", "Field accuracy", "Valid JSON", "p50 latency"]}
            rows={intentRows.map((r) => [r.name, r.model, pc(r.intent!.field_accuracy_pct), pc(r.intent!.valid_json_pct), ms(r.intent!.p50_latency_ms)])}
          />
        ) : (
          <p className="text-muted">No runs yet.</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium text-ink">Agent turns</h2>
        {agentRows.length ? (
          <Table
            head={["Config", "Model", "Action", "Model action (pre-guard)", "Slots & chips", "Answer honesty", "Hard cases passed", "p50 latency"]}
            rows={agentRows.map((r) => [
              r.name,
              r.model,
              pc(r.agent!.action_accuracy_pct),
              pc(r.agent!.model_action_accuracy_pct),
              pc(r.agent!.slot_accuracy_pct),
              pc(r.agent!.answer_honesty_pct),
              pc(r.agent!.hard_case_pass_pct),
              ms(r.agent!.p50_latency_ms),
            ])}
          />
        ) : (
          <p className="text-muted">No runs yet.</p>
        )}
      </section>

      {m && (
        <ul className="space-y-1 text-muted">
          <li>
            Enrichment gold set: {m.gold_labels} labels on {m.gold_hotels} Lisbon/Cascais hotels; macro F1 over the{" "}
            {enrichRows.find((r) => r.enrich?.f1_attributes)?.enrich?.f1_attributes?.length ?? 7} attributes with at least one &ldquo;yes&rdquo; in
            gold, positive class = yes.
          </li>
          <li>
            Gold labels drafted by {m.gold_labeller}, a different model from those evaluated
            {m.gold_reviewed ? ", then corrected by hand." : "; human correction pending."}
          </li>
          <li>
            Intent: {m.briefs} runner briefs with gold JSON{m.briefs_reviewed ? " (human-reviewed)" : " (review pending)"}; accuracy over 11 fields.
          </li>
          {m.agent_cases != null && (
            <li>
              Agent: {m.agent_cases} scripted turns{m.agent_hard_cases ? `, ${m.agent_hard_cases} adversarial` : ""}
              {m.agent_cases_reviewed ? " (human-reviewed)" : " (review pending)"}; answers must come from hotel data or say &ldquo;I don&rsquo;t know&rdquo;.
            </li>
          )}
          <li>Small test sets: gaps of 1–3 points are within run-to-run noise. Only large gaps (e.g. Qwen vs Nemotron) are solid.</li>
        </ul>
      )}
    </main>
  );
}
