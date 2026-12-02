import Link from "next/link";
import evalsData from "@/data/evals.json";

export const metadata = { title: "RunBase evals" };

type Num = number | null | undefined;
type Row = {
  name: string;
  model: string;
  enrich: { f1_macro: Num; verified_quotes_pct: Num; valid_json_pct: Num; p50_latency_ms: Num; cost_per_1000_hotels_usd: Num } | null;
  intent: { field_accuracy_pct: Num; valid_json_pct: Num; p50_latency_ms: Num } | null;
};
type Method = {
  gold_hotels: number;
  gold_labels: number;
  gold_labeller: string;
  gold_reviewed: boolean;
  briefs: number;
  briefs_reviewed: boolean;
};

const evals = evalsData as unknown as { rows: Row[]; method?: Method };

const dash = "—";
const f2 = (v: Num) => (v == null ? dash : v.toFixed(2));
const pc = (v: Num) => (v == null ? dash : `${v.toFixed(1)}%`);
const ms = (v: Num) => (v == null ? dash : v < 1 ? "<1 ms" : `${Math.round(v).toLocaleString("en-US")} ms`);
const usd = (v: Num) => (v == null ? dash : `$${v.toFixed(2)}`);

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto rounded-3xl border border-stone-200 bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-stone-200 text-stone-500">
            {head.map((h, i) => (
              <th key={h} className={`whitespace-nowrap px-3 py-3 font-medium ${i < 2 ? "text-left" : "text-right"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r[0])} className="border-b border-stone-100 last:border-0">
              {r.map((c, i) => (
                <td
                  key={i}
                  className={`whitespace-nowrap px-3 py-3 tabular-nums ${i === 0 ? "font-medium" : i === 1 ? "text-stone-500" : "text-right text-stone-800"}`}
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

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">
        <Link href="/" className="text-teal-700">
          RunBase
        </Link>{" "}
        evals
      </h1>

      <section className="space-y-3">
        <h2 className="font-semibold">Hotel enrichment</h2>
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
          <p className="text-stone-500">No runs yet.</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Intent parsing</h2>
        {intentRows.length ? (
          <Table
            head={["Config", "Model", "Field accuracy", "Valid JSON", "p50 latency"]}
            rows={intentRows.map((r) => [r.name, r.model, pc(r.intent!.field_accuracy_pct), pc(r.intent!.valid_json_pct), ms(r.intent!.p50_latency_ms)])}
          />
        ) : (
          <p className="text-stone-500">No runs yet.</p>
        )}
      </section>

      {m && (
        <ul className="space-y-1 text-sm text-stone-600">
          <li>
            Enrichment gold set: {m.gold_labels} labels on {m.gold_hotels} Lisbon/Cascais hotels; macro F1 over 8 attributes, positive class = yes.
          </li>
          <li>
            Gold labels drafted by {m.gold_labeller}, a different model from those evaluated
            {m.gold_reviewed ? ", then corrected by hand." : "; human correction pending."}
          </li>
          <li>
            Intent: {m.briefs} runner briefs with gold JSON{m.briefs_reviewed ? " (human-reviewed)" : " (review pending)"}; accuracy over 11 fields.
          </li>
        </ul>
      )}
    </main>
  );
}
