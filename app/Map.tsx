"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect } from "react";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import type { Result } from "@/lib/types";

const LISBON: [number, number] = [38.72, -9.25];

function FitBounds({ results }: { results: Result[] }) {
  const map = useMap();
  useEffect(() => {
    if (!results.length) return;
    map.fitBounds(L.latLngBounds(results.map((r) => [r.lat, r.lng])), { padding: [40, 40], maxZoom: 14 });
  }, [results, map]);
  return null;
}

function FlyToSelected({ result }: { result?: Result }) {
  const map = useMap();
  useEffect(() => {
    if (result) map.panTo([result.lat, result.lng], { animate: true });
  }, [result, map]);
  return null;
}

export default function Map({
  results,
  selected,
  onSelect,
}: {
  results: Result[];
  selected: number;
  onSelect: (i: number) => void;
}) {
  return (
    <MapContainer center={LISBON} zoom={11} className="h-full w-full" zoomControl={false}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitBounds results={results} />
      <FlyToSelected result={results[selected]} />
      {results.map((r, i) => (
        <Marker
          key={r.id}
          position={[r.lat, r.lng]}
          zIndexOffset={i === selected ? 1000 : -i}
          eventHandlers={{ click: () => onSelect(i) }}
          icon={L.divIcon({
            className: "pin-wrap",
            iconSize: [0, 0],
            html: `<div class="pin${i === 0 ? " top" : ""}${i === selected ? " active" : ""}">€${r.price_per_night}</div>`,
          })}
        />
      ))}
    </MapContainer>
  );
}
