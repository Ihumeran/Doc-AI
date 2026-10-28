import { useEffect, useRef, useState } from "react";
import type { Pharmacy } from "@/lib/doc-ai.functions";

declare global {
  interface Window { __docAiMapInit?: () => void; gm_authFailure?: () => void; google?: any }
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

type LatLng = { lat: number; lng: number };

export function PharmacyMap({ pharmacies, selected, onSelect, user, route }: {
  pharmacies: Pharmacy[];
  selected: string | undefined;
  onSelect: (id: string) => void;
  user: LatLng | null;
  route: LatLng[] | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const markers = useRef<any[]>([]);
  const userMarker = useRef<any>(null);
  const line = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    window.gm_authFailure = () => setFailed(true);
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
    markers.current = pharmacies.map((p) => {
      const m = new window.google.maps.Marker({ position: { lat: p.lat, lng: p.lng }, map: map.current, title: p.name });
      m.addListener("click", () => onSelect(p.id));
      return m;
    });
    if (pharmacies.length) {
      const b = new window.google.maps.LatLngBounds();
      pharmacies.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }));
      if (user) b.extend(user);
      map.current.fitBounds(b, 40);
    }
  }, [ready, pharmacies, onSelect, user]);

  useEffect(() => {
    if (!ready) return;
    userMarker.current?.setMap(null);
    if (user) {
      userMarker.current = new window.google.maps.Marker({
        position: user, map: map.current, title: "You",
        icon: { path: window.google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: "#f5b942", fillOpacity: 1, strokeColor: "#15181d", strokeWeight: 3 },
      });
    }
  }, [ready, user]);

  useEffect(() => {
    if (!ready) return;
    line.current?.setMap(null);
    if (route?.length) {
      line.current = new window.google.maps.Polyline({ path: route, map: map.current, strokeColor: "#f5b942", strokeWeight: 5, strokeOpacity: 0.9 });
      const b = new window.google.maps.LatLngBounds();
      route.forEach((p) => b.extend(p));
      map.current.fitBounds(b, 40);
    }
  }, [ready, route]);

  useEffect(() => {
    const p = pharmacies.find((x) => x.id === selected);
    if (p && map.current && !route) { map.current.panTo({ lat: p.lat, lng: p.lng }); map.current.setZoom(14); }
  }, [selected, pharmacies, route]);

  return (
    <div className="relative">
      <div ref={el} className="h-96 w-full rounded-lg bg-muted" />
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-card p-6 text-center text-sm text-muted-foreground">
          The map couldn't load on this web address. It works on the Lovable preview and your published site; the pharmacy list and routes still work.
        </div>
      )}
    </div>
  );
}
