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
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: (text: string) => void;
  busy: boolean;
  autoFocus?: boolean;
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
      className="flex items-center gap-1 rounded-full border border-line bg-card py-1.5 pl-5 pr-1.5 transition-colors focus-within:border-muted/40"
    >
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Describe your trip…"
        aria-label="Message"
        autoFocus={autoFocus}
        // 16px keeps iOS Safari from zooming in on focus
        className="min-w-0 flex-1 bg-transparent py-1.5 text-[16px] text-ink outline-none placeholder:text-muted/70"
      />
      {mic.ok && (
        <button
          type="button"
          onClick={mic.start}
          aria-label="Speak"
          className={`grid size-9 shrink-0 place-items-center rounded-full transition-colors ${mic.listening ? "bg-accent text-white" : "text-muted hover:bg-bubble"}`}
        >
          <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </button>
      )}
      <button
        type="submit"
        disabled={busy || !value.trim()}
        aria-label="Send"
        className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-white transition-colors hover:bg-accent-hover disabled:opacity-35"
      >
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
      </button>
    </form>
  );
}

const EarlyAccess = () => (
  <a href="mailto:?subject=mova%20early%20access" className="text-[13px] text-muted underline-offset-2 hover:text-ink hover:underline">
    Get early access
  </a>
);

const Wordmark = ({ big }: { big?: boolean }) => (
  <span className={`font-semibold tracking-tight text-accent ${big ? "text-[44px] leading-none" : "text-[20px] leading-none"}`}>mova</span>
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
        <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col justify-center pb-20">
          <div className="mb-10 text-center">
            <h1>
              <Wordmark big />
            </h1>
            <p className="mt-3 text-muted">Stays for people who move.</p>
          </div>
          <Composer value={draft} onChange={setDraft} onSend={send} busy={busy} autoFocus />
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {STARTERS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => send(s.text)}
                className="rounded-full border border-line bg-card px-4 py-2 text-ink transition-colors hover:border-muted/40"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <footer className="pb-5 text-center">
          <EarlyAccess />
        </footer>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 bg-canvas/90 py-4 backdrop-blur">
        <div className="mx-auto max-w-[720px] px-4">
          <button type="button" onClick={() => setMsgs([])} aria-label="New search">
            <Wordmark />
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[720px] flex-1 space-y-8 px-4 pb-40 pt-2">
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] rounded-[18px] bg-bubble px-4 py-2.5 text-ink">{m.content}</p>
            </div>
          ) : (
            <div key={i} className="space-y-3">
              <p className={m.error ? "text-muted" : "text-ink"}>{m.content}</p>
              {m.stays.length > 0 && <ResultsCard stays={m.stays} />}
            </div>
          ),
        )}
        {busy && (
          <div className="flex h-5 items-center gap-1" aria-label="Thinking">
            {[0, 1, 2].map((d) => (
              <span key={d} className="size-1.5 animate-bounce rounded-full bg-muted/60" style={{ animationDelay: `${d * 150}ms` }} />
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="fixed inset-x-0 bottom-0 bg-gradient-to-t from-canvas from-70% to-canvas/0 pb-3 pt-6">
        <div className="mx-auto max-w-[720px] space-y-2 px-4">
          <Composer value={draft} onChange={setDraft} onSend={send} busy={busy} />
          <div className="text-center">
            <EarlyAccess />
          </div>
        </div>
      </div>
    </main>
  );
}
