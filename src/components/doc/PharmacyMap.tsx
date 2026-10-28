import { useEffect, useRef, useState } from "react";
import type { Pharmacy } from "@/lib/doc-ai.functions";

declare global {
  interface Window { __docAiMapInit?: () => void; google?: any }
}

let loader: Promise<void> | null = null;
function loadMaps() {
  if (loader) return loader;
  loader = new Promise((resolve) => {
    if (window.google?.maps) return resolve();
    window.__docAiMapInit = () => resolve();
    const env = import.meta.env as Record<string, string>;
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${env["VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_BROWSER_KEY"]}&loading=async&callback=__docAiMapInit&channel=${env["VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_TRACKING_ID"]}`;
    s.async = true;
    document.head.appendChild(s);
  });
  return loader;
}

export function PharmacyMap({ pharmacies, selected, onSelect }: { pharmacies: Pharmacy[]; selected: string | undefined; onSelect: (id: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const markers = useRef<any[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadMaps().then(() => {
      if (!el.current || map.current) return;
      map.current = new window.google.maps.Map(el.current, {
        center: { lat: 23.588, lng: 58.3829 },
        zoom: 11,
        clickableIcons: false,
        disableDefaultUI: true,
        zoomControl: true,
        styles: [
          { elementType: "geometry", stylers: [{ color: "#1d2128" }] },
          { elementType: "labels.text.fill", stylers: [{ color: "#9aa3ad" }] },
          { elementType: "labels.text.stroke", stylers: [{ color: "#15181d" }] },
          { featureType: "road", elementType: "geometry", stylers: [{ color: "#2c323b" }] },
          { featureType: "water", stylers: [{ color: "#0f1b26" }] },
          { featureType: "poi", stylers: [{ visibility: "off" }] },
        ],
      });
      setReady(true);
    });
  }, []);

  useEffect(() => {
    if (!ready) return;
    markers.current.forEach((m) => m.setMap(null));
    markers.current = pharmacies.filter((p) => p.lat).map((p) => {
      const m = new window.google.maps.Marker({ position: { lat: p.lat, lng: p.lng }, map: map.current, title: p.name });
      m.addListener("click", () => onSelect(p.id));
      return m;
    });
  }, [ready, pharmacies, onSelect]);

  useEffect(() => {
    const p = pharmacies.find((x) => x.id === selected);
    if (p && map.current) { map.current.panTo({ lat: p.lat, lng: p.lng }); map.current.setZoom(14); }
  }, [selected, pharmacies]);

  return <div ref={el} className="h-80 w-full rounded-lg bg-muted" />;
}
