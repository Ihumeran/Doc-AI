import { useEffect, useRef, useState } from "react";
import type { Vitals } from "@/lib/doc-ai.functions";

export type Sample = Vitals & { t: number };

export function detectAnomaly(v: Vitals): string | null {
  if (v.fall) return "Fall detected";
  if (v.spo2 < 90) return `Critical SpO₂ drop (${v.spo2}%)`;
  if (v.hr > 140) return `Severe heart rate spike (${v.hr} bpm)`;
  if (v.temp >= 39.5) return `High fever (${v.temp}°C)`;
  return null;
}

const jitter = (b: number, r: number) => b + (Math.random() - 0.5) * r;

/** Simulated wearable stream. Swap for a WebSocket when the band is ready (set wsUrl). */
export function useTelemetry(wsUrl?: string) {
  const [history, setHistory] = useState<Sample[]>([]);
  const forced = useRef<Partial<Vitals> | null>(null);

  useEffect(() => {
    const push = (v: Vitals) => setHistory((h) => [...h.slice(-59), { ...v, t: Date.now() }]);
    if (wsUrl) {
      const ws = new WebSocket(wsUrl);
      ws.onmessage = (e) => {
        const d = JSON.parse(e.data);
        push({ hr: d.heart_rate, sys: d.bp?.[0] ?? d.sys, dia: d.bp?.[1] ?? d.dia, spo2: d.spo2, temp: d.temperature, fall: !!d.fall_detected, sleep: d.sleep_state ?? "awake" });
      };
      return () => ws.close();
    }
    const id = setInterval(() => {
      const base: Vitals = {
        hr: Math.round(jitter(76, 8)),
        sys: Math.round(jitter(118, 6)),
        dia: Math.round(jitter(78, 4)),
        spo2: Math.round(jitter(97.5, 2)),
        temp: +jitter(36.8, 0.3).toFixed(1),
        fall: false,
        sleep: "awake",
      };
      push({ ...base, ...(forced.current ?? {}) });
      forced.current = null;
    }, 1500);
    return () => clearInterval(id);
  }, [wsUrl]);

  return { history, latest: history[history.length - 1], inject: (v: Partial<Vitals>) => (forced.current = v) };
}

export function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.35, 0.7].forEach((d) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "square";
      o.frequency.value = 1800;
      g.gain.value = 0.15;
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + d);
      o.stop(ctx.currentTime + d + 0.2);
    });
  } catch {
    /* audio blocked */
  }
}
