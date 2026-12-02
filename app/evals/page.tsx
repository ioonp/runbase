import Link from "next/link";
import evals from "@/data/evals.json";

export const metadata = { title: "RunBase evals" };

type Row = {
  name: string;
  f1: number | null;
  verified_quotes_pct: number | null;
  valid_json_pct: number | null;
  p50_latency_ms: number | null;
  cost_per_1000_hotels_usd: number | null;
};

const COLS: { key: Exclude<keyof Row, "name">; label: string; fmt: (v: number) => string }[] = [
  { key: "f1", label: "F1", fmt: (v) => v.toFixed(2) },
  { key: "verified_quotes_pct", label: "Verified quotes", fmt: (v) => `${v.toFixed(1)}%` },
  { key: "valid_json_pct", label: "Valid JSON", fmt: (v) => `${v.toFixed(1)}%` },
  { key: "p50_latency_ms", label: "p50 latency", fmt: (v) => `${Math.round(v).toLocaleString("en-US")} ms` },
  { key: "cost_per_1000_hotels_usd", label: "Cost / 1,000 hotels", fmt: (v) => `$${v.toFixed(2)}` },
];

export default function EvalsPage() {
  const rows = evals.rows as Row[];
  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">
        <Link href="/" className="text-teal-700">
          RunBase
        </Link>{" "}
        evals
      </h1>
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-stone-500">
              <th className="px-4 py-3 font-medium">Model</th>
              {COLS.map((c) => (
                <th key={c.key} className="whitespace-nowrap px-4 py-3 text-right font-medium">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-b border-stone-100 last:border-0">
                <td className="whitespace-nowrap px-4 py-3 font-medium">{r.name}</td>
                {COLS.map((c) => {
                  const v = r[c.key];
                  return (
                    <td key={c.key} className="px-4 py-3 text-right tabular-nums text-stone-700">
                      {typeof v === "number" ? c.fmt(v) : "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
