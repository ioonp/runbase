"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { Result } from "@/lib/types";

const Map = dynamic(() => import("./Map"), { ssr: false, loading: () => <div className="h-full w-full bg-stone-200" /> });

const DEMO = {
  A: "Lisbon half marathon weekend, 2 nights, stay near the start, early breakfast on race day, quiet room, max 180 a night",
  B: "Lisbon, 4 nights, easy holiday runs 5–8 km, love trails and views, partner doesn't run and wants the beach, quiet",
};

const eur = (n: number) => `€${Math.round(n).toLocaleString("en-US")}`;

export default function Home() {
  const [brief, setBrief] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [selected, setSelected] = useState(0);
  const [booking, setBooking] = useState<number | null>(null);
  const [room, setRoom] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [listening, setListening] = useState(false);
  const [micOk, setMicOk] = useState(false);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const w = window as any;
    setMicOk(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    cardRefs.current[selected]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selected]);

  async function search(text = brief) {
    if (!text.trim() || loading) return;
    setLoading(true);
    setError(false);
    setResults([]);
    setBooking(null);
    setRoom(null);
    setDone(false);
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ brief: text }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setResults(data.results ?? []);
      setSelected(0);
      if (!data.results?.length) setError(true);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  function demo(key: keyof typeof DEMO) {
    setBrief(DEMO[key]);
    search(DEMO[key]);
  }

  function listen() {
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR || listening) return;
    const rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      const text = Array.from(e.results as ArrayLike<any>).map((r) => r[0].transcript).join("");
      setBrief(text);
      if (e.results[e.results.length - 1].isFinal) search(text);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  }

  function select(i: number) {
    setSelected(i);
    if (booking !== i) {
      setBooking(null);
      setRoom(null);
      setDone(false);
    }
  }

  return (
    <main className="flex h-dvh flex-col">
      <header className="z-10 border-b border-stone-200 bg-white px-4 py-3 shadow-sm">
        <form
          className="mx-auto flex max-w-5xl items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <span className="hidden text-lg font-semibold tracking-tight text-teal-700 sm:block">RunBase</span>
          <div className="flex min-w-0 flex-1 items-center rounded-full border border-stone-300 bg-stone-50 pl-4 focus-within:border-teal-600 focus-within:ring-2 focus-within:ring-teal-600/20">
            <input
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder="Lisbon, 4 nights, 10 km easy runs…"
              aria-label="Describe your trip"
              className="min-w-0 flex-1 bg-transparent py-2.5 text-[15px] outline-none placeholder:text-stone-400"
            />
            {micOk && (
              <button
                type="button"
                onClick={listen}
                aria-label="Speak your trip"
                className={`mr-1 grid size-9 shrink-0 place-items-center rounded-full transition-colors ${listening ? "bg-red-500 text-white" : "text-stone-500 hover:bg-stone-200"}`}
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
              </button>
            )}
            <button
              type="submit"
              disabled={loading || !brief.trim()}
              aria-label="Search"
              className="mr-1 grid size-9 shrink-0 place-items-center rounded-full bg-teal-700 text-white transition-colors hover:bg-teal-800 disabled:bg-stone-300"
            >
              {loading ? (
                <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
              ) : (
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              )}
            </button>
          </div>
          {(["A", "B"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => demo(k)}
              disabled={loading}
              title={DEMO[k]}
              className="grid size-10 shrink-0 place-items-center rounded-full border border-stone-300 bg-white text-sm font-semibold text-stone-700 transition-colors hover:border-teal-600 hover:text-teal-700 disabled:opacity-50"
            >
              {k}
            </button>
          ))}
        </form>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="relative h-[40vh] shrink-0 md:h-auto md:flex-1">
          <Map results={results} selected={selected} onSelect={select} />
        </div>

        <aside className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-stone-100 p-3 md:w-[400px] md:flex-none">
          {loading &&
            [0, 1, 2].map((i) => (
              <div key={i} className="overflow-hidden rounded-2xl bg-white shadow-sm">
                <div className="h-40 animate-pulse bg-stone-200" />
                <div className="space-y-2 p-4">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-stone-200" />
                  <div className="h-4 w-1/3 animate-pulse rounded bg-stone-200" />
                </div>
              </div>
            ))}

          {!loading && error && (
            <div className="rounded-2xl bg-white p-6 text-center text-stone-500 shadow-sm">No hotels found. Try again.</div>
          )}

          {!loading &&
            !error &&
            results.length === 0 &&
            [0, 1, 2].map((i) => <div key={i} className="h-56 rounded-2xl border-2 border-dashed border-stone-300" />)}

          {!loading &&
            results.map((r, i) => {
              const isSel = i === selected;
              const isBooking = booking === i;
              return (
                <article
                  key={r.id}
                  ref={(el) => {
                    cardRefs.current[i] = el;
                  }}
                  onClick={() => select(i)}
                  className={`cursor-pointer overflow-hidden rounded-2xl bg-white shadow-sm transition-shadow ${isSel ? "ring-2 ring-teal-700" : "hover:shadow-md"}`}
                >
                  <div className="relative h-40 bg-stone-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.photo} alt={r.name} className="h-full w-full object-cover" loading="lazy" />
                    <span className="absolute left-3 top-3 grid size-7 place-items-center rounded-full bg-white/95 text-sm font-semibold shadow">
                      {i + 1}
                    </span>
                    <span
                      className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-sm font-semibold tabular-nums shadow ${i === 0 ? "bg-teal-700 text-white" : "bg-white/95 text-teal-800"}`}
                    >
                      {r.match_pct}%
                    </span>
                  </div>
                  <div className="flex items-center gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate font-semibold">{r.name}</h2>
                      <p className="text-stone-600 tabular-nums">
                        <span className="font-semibold text-stone-900">{eur(r.price_per_night)}</span> / night
                      </p>
                    </div>
                    {!isBooking && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          select(i);
                          setBooking(i);
                          setRoom(null);
                          setDone(false);
                        }}
                        className="rounded-full bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
                      >
                        Book
                      </button>
                    )}
                  </div>

                  {isBooking && (
                    <div className="space-y-2 border-t border-stone-100 p-4 pt-3" onClick={(e) => e.stopPropagation()}>
                      {r.rooms.map((rm) => (
                        <label
                          key={rm.offerId}
                          className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors ${room === rm.offerId ? "border-teal-700 bg-teal-50" : "border-stone-200 hover:border-stone-300"}`}
                        >
                          <input
                            type="radio"
                            name={`room-${r.id}`}
                            checked={room === rm.offerId}
                            onChange={() => {
                              setRoom(rm.offerId);
                              setDone(false);
                            }}
                            className="accent-teal-700"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{rm.name}</span>
                            <span className={`text-xs ${rm.refundable ? "text-teal-700" : "text-stone-500"}`}>
                              {rm.refundable ? "Refundable" : "Non-refundable"}
                            </span>
                          </span>
                          <span className="text-sm font-semibold tabular-nums">{eur(rm.price_total)}</span>
                        </label>
                      ))}
                      <button
                        disabled={!room || done}
                        onClick={() => setDone(true)}
                        className="mt-1 flex w-full items-center justify-center gap-2 rounded-full bg-teal-700 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:bg-stone-300 data-[done=true]:bg-teal-700"
                        data-done={done}
                      >
                        {done ? (
                          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 12l5 5L20 7" />
                          </svg>
                        ) : (
                          "Continue to booking"
                        )}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
        </aside>
      </div>

      <footer className="flex justify-end border-t border-stone-200 bg-white px-4 py-1.5">
        <a
          href="mailto:?subject=RunBase%20early%20access"
          className="text-xs font-medium text-teal-700 underline-offset-2 hover:underline"
        >
          Get early access
        </a>
      </footer>
    </main>
  );
}
