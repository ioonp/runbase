"use client";

import { useEffect, useRef, useState } from "react";
import ResultsCard from "./ResultsCard";
import type { Intent } from "@/lib/intent";
import type { Stay } from "@/lib/types";

const STARTERS = [
  {
    label: "Half marathon weekend",
    text: "Lisbon half marathon weekend, 2 nights, near the start, early breakfast on race day, quiet room, max 180 a night",
  },
  {
    label: "Holiday runs, partner at the beach",
    text: "Lisbon, 4 nights, easy holiday runs 5–8 km, love trails and views, partner doesn't run and wants the beach, quiet",
  },
];

type Msg =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; stays: Stay[]; intent: Intent | null; error?: boolean };

function useSpeech(onText: (text: string, final: boolean) => void) {
  const [ok, setOk] = useState(false);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    const w = window as any;
    setOk(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);
  function start() {
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR || listening) return;
    const rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      const text = Array.from(e.results as ArrayLike<any>).map((r) => r[0].transcript).join("");
      onText(text, e.results[e.results.length - 1].isFinal);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  }
  return { ok, listening, start };
}

function Composer({
  value,
  onChange,
  onSend,
  busy,
  big,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: (text: string) => void;
  busy: boolean;
  big?: boolean;
}) {
  const mic = useSpeech((text, final) => {
    onChange(text);
    if (final) onSend(text);
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSend(value);
      }}
      className={`flex items-center rounded-full border border-stone-300 bg-white pl-5 shadow-sm focus-within:border-teal-700 focus-within:ring-4 focus-within:ring-teal-700/10 ${big ? "py-1.5" : "py-1"}`}
    >
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Describe your running trip…"
        aria-label="Message"
        autoFocus={big}
        className="min-w-0 flex-1 bg-transparent py-2 text-[16px] outline-none placeholder:text-stone-400"
      />
      {mic.ok && (
        <button
          type="button"
          onClick={mic.start}
          aria-label="Speak"
          className={`mr-1 grid size-10 shrink-0 place-items-center rounded-full transition-colors ${mic.listening ? "bg-red-500 text-white" : "text-stone-500 hover:bg-stone-100"}`}
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </button>
      )}
      <button
        type="submit"
        disabled={busy || !value.trim()}
        aria-label="Send"
        className="mr-1.5 grid size-10 shrink-0 place-items-center rounded-full bg-teal-700 text-white transition-colors hover:bg-teal-800 disabled:bg-stone-200 disabled:text-stone-400"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
      </button>
    </form>
  );
}

const EarlyAccess = () => (
  <a href="mailto:?subject=RunBase%20early%20access" className="text-xs font-medium text-teal-700 underline-offset-2 hover:underline">
    Get early access
  </a>
);

export default function Home() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs, busy]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    const history: Msg[] = [...msgs, { role: "user", content }];
    setMsgs(history);
    setDraft("");
    setBusy(true);
    const previousIntent = [...msgs].reverse().find((m): m is Extract<Msg, { role: "assistant" }> => m.role === "assistant" && !m.error)?.intent ?? null;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: history.filter((m) => !(m.role === "assistant" && m.error)).map((m) => ({ role: m.role, content: m.content })),
          previousIntent,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setMsgs((m) => [...m, { role: "assistant", content: data.reply, stays: data.results ?? [], intent: data.intent ?? null }]);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", content: "Something went wrong. Try again.", stays: [], intent: null, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  if (msgs.length === 0) {
    return (
      <main className="flex min-h-dvh flex-col px-4">
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 pb-16">
          <h1 className="text-center text-3xl font-semibold tracking-tight text-teal-800">RunBase</h1>
          <Composer value={draft} onChange={setDraft} onSend={send} busy={busy} big />
          <div className="flex flex-wrap justify-center gap-2">
            {STARTERS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => send(s.text)}
                className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700 transition-colors hover:border-teal-700 hover:text-teal-800"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <footer className="pb-4 text-center">
          <EarlyAccess />
        </footer>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 bg-[#f6f7f5]/90 px-4 py-3 backdrop-blur">
        <div className="mx-auto max-w-2xl">
          <button type="button" onClick={() => setMsgs([])} className="font-semibold tracking-tight text-teal-800">
            RunBase
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 pb-40 pt-2">
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] rounded-3xl rounded-br-lg bg-teal-700 px-4 py-2.5 text-[15px] text-white">{m.content}</p>
            </div>
          ) : (
            <div key={i} className="space-y-3">
              <p className={`text-[15px] ${m.error ? "text-stone-500" : "text-stone-800"}`}>{m.content}</p>
              {m.stays.length > 0 && <ResultsCard stays={m.stays} />}
            </div>
          ),
        )}
        {busy && (
          <div className="flex w-fit items-center gap-1 rounded-3xl bg-white px-4 py-3 shadow-sm" aria-label="Thinking">
            {[0, 1, 2].map((d) => (
              <span key={d} className="size-2 animate-bounce rounded-full bg-stone-400" style={{ animationDelay: `${d * 150}ms` }} />
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="fixed inset-x-0 bottom-0 bg-gradient-to-t from-[#f6f7f5] from-70% to-transparent px-4 pb-3 pt-6">
        <div className="mx-auto max-w-2xl space-y-2">
          <Composer value={draft} onChange={setDraft} onSend={send} busy={busy} />
          <div className="text-center">
            <EarlyAccess />
          </div>
        </div>
      </div>
    </main>
  );
}
