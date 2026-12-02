"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { Stay } from "@/lib/types";

const StayMap = dynamic(() => import("./StayMap"), { ssr: false, loading: () => <div className="h-full w-full bg-bubble" /> });

const eur = (n: number) => `€${Math.round(n).toLocaleString("en-US")}`;

export default function ResultsCard({ stays, onOpen }: { stays: Stay[]; onOpen?: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [room, setRoom] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function toggle(id: string) {
    setOpen(open === id ? null : id);
    if (open !== id) onOpen?.(id);
    setRoom(null);
    setDone(false);
  }

  return (
    <div className="divide-y divide-line overflow-hidden rounded-[16px] border border-line bg-card">
      {stays.map((s) => {
        const isOpen = open === s.id;
        return (
          <div key={s.id} className={isOpen ? "shadow-[inset_3px_0_0_var(--color-accent)]" : ""}>
            <button
              type="button"
              onClick={() => toggle(s.id)}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-canvas/70"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.photo} alt="" className="size-14 shrink-0 rounded-xl object-cover" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[16px] font-medium text-ink">{s.name}</span>
                  {s.reviewScore != null && (
                    <span className="shrink-0 rounded-full bg-bubble px-2 py-px text-[12px] font-medium tabular-nums text-ink">
                      {s.reviewScore.toFixed(1)}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                  {s.checks.map((c) => (
                    <span key={c.label} className={c.ok ? "text-ok" : "text-no"}>
                      {c.ok ? "✓" : "✗"} {c.label}
                    </span>
                  ))}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-medium tabular-nums text-ink">{eur(s.pricePerNight)}</div>
                <div className="text-muted">/ night</div>
              </div>
            </button>

            {isOpen && (
              <div className="space-y-3 px-4 pb-4">
                <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1">
                  {s.images.map((src) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={src} src={src} alt="" loading="lazy" className="h-28 w-40 shrink-0 snap-start rounded-xl object-cover" />
                  ))}
                </div>
                <div className="h-36 overflow-hidden rounded-xl border border-line">
                  <StayMap lat={s.lat} lng={s.lng} />
                </div>
                <div className="space-y-2">
                  {s.rooms.map((rm) => (
                    <label
                      key={rm.offerId}
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors ${room === rm.offerId ? "border-accent" : "border-line hover:border-muted/40"}`}
                    >
                      <input
                        type="radio"
                        name={`room-${s.id}`}
                        checked={room === rm.offerId}
                        onChange={() => {
                          setRoom(rm.offerId);
                          setDone(false);
                        }}
                        className="accent-accent"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-ink">{rm.name}</span>
                        <span className="text-muted">{rm.refundable ? "Refundable" : "Non-refundable"}</span>
                      </span>
                      <span className="font-medium tabular-nums text-ink">{eur(rm.price_total)}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!room || done}
                  onClick={() => setDone(true)}
                  data-done={done}
                  className="flex h-11 w-full items-center justify-center rounded-full bg-accent font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-35 data-[done=true]:opacity-100"
                >
                  {done ? (
                    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-label="Done">
                      <path d="M5 12l5 5L20 7" />
                    </svg>
                  ) : (
                    "Continue to booking"
                  )}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
