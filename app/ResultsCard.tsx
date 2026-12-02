"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { Stay } from "@/lib/types";

const StayMap = dynamic(() => import("./StayMap"), { ssr: false, loading: () => <div className="h-full w-full bg-stone-100" /> });

const eur = (n: number) => `€${Math.round(n).toLocaleString("en-US")}`;

export default function ResultsCard({ stays }: { stays: Stay[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [room, setRoom] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function toggle(id: string) {
    setOpen(open === id ? null : id);
    setRoom(null);
    setDone(false);
  }

  return (
    <div className="divide-y divide-stone-100 overflow-hidden rounded-3xl border border-stone-200 bg-white">
      {stays.map((s) => {
        const isOpen = open === s.id;
        return (
          <div key={s.id}>
            <button
              type="button"
              onClick={() => toggle(s.id)}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-3 p-3 text-left transition-colors hover:bg-stone-50 sm:gap-4 sm:p-4"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.photo} alt="" className="size-16 shrink-0 rounded-2xl object-cover sm:size-[72px]" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">{s.name}</span>
                  {s.reviewScore != null && (
                    <span className="shrink-0 rounded-md bg-teal-50 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-teal-800">
                      {s.reviewScore.toFixed(1)}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px]">
                  {s.checks.map((c) => (
                    <span key={c.label} className={c.ok ? "font-medium text-green-800" : "text-stone-400 line-through decoration-stone-300"}>
                      {c.ok ? "✓" : "✗"} {c.label}
                    </span>
                  ))}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-semibold tabular-nums">{eur(s.pricePerNight)}</div>
                <div className="text-xs text-stone-500">/ night</div>
              </div>
            </button>

            {isOpen && (
              <div className="space-y-3 px-3 pb-4 sm:px-4">
                <div className="-mx-3 flex snap-x gap-2 overflow-x-auto px-3 pb-1 sm:-mx-4 sm:px-4">
                  {s.images.map((src) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={src} src={src} alt="" loading="lazy" className="h-28 w-40 shrink-0 snap-start rounded-2xl object-cover" />
                  ))}
                </div>
                <div className="h-36 overflow-hidden rounded-2xl">
                  <StayMap lat={s.lat} lng={s.lng} />
                </div>
                <div className="space-y-2">
                  {s.rooms.map((rm) => (
                    <label
                      key={rm.offerId}
                      className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3 transition-colors ${room === rm.offerId ? "border-teal-700 bg-teal-50/60" : "border-stone-200 hover:border-stone-300"}`}
                    >
                      <input
                        type="radio"
                        name={`room-${s.id}`}
                        checked={room === rm.offerId}
                        onChange={() => {
                          setRoom(rm.offerId);
                          setDone(false);
                        }}
                        className="accent-teal-700"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{rm.name}</span>
                        <span className={`text-xs ${rm.refundable ? "text-green-800" : "text-stone-500"}`}>
                          {rm.refundable ? "Refundable" : "Non-refundable"}
                        </span>
                      </span>
                      <span className="text-sm font-semibold tabular-nums">{eur(rm.price_total)}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!room || done}
                  onClick={() => setDone(true)}
                  data-done={done}
                  className="flex w-full items-center justify-center rounded-full bg-teal-700 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:bg-stone-200 disabled:text-stone-400 data-[done=true]:bg-teal-700 data-[done=true]:text-white"
                >
                  {done ? (
                    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-label="Done">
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
