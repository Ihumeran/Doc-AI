import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";
import { Activity, AlertTriangle, Droplets, HeartPulse, Leaf, MapPin, Moon, Pill, Send, Sparkles, Thermometer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PharmacyMap } from "@/components/doc/PharmacyMap";
import { beep, detectAnomaly, useTelemetry } from "@/hooks/use-telemetry";
import { findPharmacies, triage, type Pharmacy, type Recommendation, type Triage } from "@/lib/doc-ai.functions";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Doc AI — Live Vitals & AI Triage" },
      { name: "description", content: "Wearable health monitoring with live vitals, emergency alerts, AI doctor triage and Muscat pharmacy finder." },
      { property: "og:title", content: "Doc AI — Live Vitals & AI Triage" },
      { property: "og:description", content: "Live vitals, emergency alerts, AI doctor triage and Muscat pharmacy finder." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

const CAT = {
  diy: { label: "DIY & Home Remedies", icon: Leaf, color: "var(--diy)", text: "text-diy" },
  ayurvedic: { label: "Ayurvedic", icon: Sparkles, color: "var(--ayur)", text: "text-ayur" },
  homeopathic: { label: "Homeopathic", icon: Droplets, color: "var(--homeo)", text: "text-homeo" },
  conventional: { label: "Conventional Medicine", icon: Pill, color: "var(--conv)", text: "text-conv" },
} as const;

type Msg = { role: "user"; content: string } | { role: "assistant"; content: string; data: Triage };

function Dashboard() {
  const { history, latest, inject } = useTelemetry();
  const [alert, setAlert] = useState<string | null>(null);
  const lastAlert = useRef(0);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [med, setMed] = useState<Recommendation | null>(null);
  const [pharm, setPharm] = useState<Pharmacy[]>([]);
  const [pharmErr, setPharmErr] = useState<string | null>(null);
  const [sel, setSel] = useState<string>();
  const runTriage = useServerFn(triage);
  const runPharm = useServerFn(findPharmacies);
  const pharmRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!latest) return;
    const a = detectAnomaly(latest);
    if (a && Date.now() - lastAlert.current > 15000) {
      lastAlert.current = Date.now();
      setAlert(a);
      beep();
    }
  }, [latest]);

  const send = async (text: string) => {
    if (!text.trim() || busy || !latest) return;
    const next: Msg[] = [...msgs, { role: "user", content: text }];
    setMsgs(next); setInput(""); setBusy(true); setErr(null);
    try {
      const data = await runTriage({ data: { vitals: latest, messages: next.map((m) => ({ role: m.role, content: m.content })) } });
      setMsgs([...next, { role: "assistant", content: JSON.stringify(data), data }]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally { setBusy(false); }
  };

  const loadPharmacies = useCallback(async (medicine?: string) => {
    setPharmErr(null);
    pharmRef.current?.scrollIntoView({ behavior: "smooth" });
    try { setPharm(await runPharm({ data: { medicine } })); } catch (e) { setPharmErr(e instanceof Error ? e.message : "Search failed"); }
  }, [runPharm]);

  const v = latest;
  return (
    <div className={`min-h-screen ${alert ? "ring-8 ring-inset ring-destructive animate-alarm" : ""}`}>
      <header className="border-b border-border px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <HeartPulse className="text-primary" />
          <h1 className="font-mono text-xl font-bold tracking-widest">DOC<span className="text-primary">·</span>AI</h1>
          <span className="font-mono text-xs text-muted-foreground border border-border rounded px-2 py-0.5">BAND: SIMULATED</span>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => inject({ fall: true })}>Simulate fall</Button>
          <Button size="sm" variant="outline" onClick={() => inject({ temp: 39.8, hr: 118 })}>Simulate fever</Button>
          <Button size="sm" variant="outline" onClick={() => inject({ spo2: 86 })}>Simulate SpO₂ drop</Button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-6 grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <section className="grid grid-cols-2 gap-4 content-start">
          <VitalTile icon={HeartPulse} label="Heart rate" value={v?.hr} unit="bpm" data={history} k="hr" />
          <VitalTile icon={Droplets} label="SpO₂" value={v?.spo2} unit="%" data={history} k="spo2" />
          <VitalTile icon={Activity} label="Blood pressure" value={v ? `${v.sys}/${v.dia}` : undefined} unit="mmHg" data={history} k="sys" />
          <VitalTile icon={Thermometer} label="Temperature" value={v?.temp} unit="°C" data={history} k="temp" />
          <div className="panel p-4 col-span-2 flex justify-between font-mono text-sm">
            <span className="flex items-center gap-2"><AlertTriangle className="size-4 text-muted-foreground" />Fall: {v?.fall ? <b className="text-destructive">DETECTED</b> : "none"}</span>
            <span className="flex items-center gap-2"><Moon className="size-4 text-muted-foreground" />Sleep: {v?.sleep ?? "—"}</span>
          </div>
        </section>

        <section className="panel flex flex-col h-[640px]">
          <div className="border-b border-border px-5 py-3 font-mono text-sm tracking-wider text-muted-foreground">AI TRIAGE CONSOLE</div>
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {msgs.length === 0 && <p className="text-muted-foreground text-sm">Describe your symptoms and how long you've had them. Doc AI will ask a few questions, then suggest a treatment plan.</p>}
            {msgs.map((m, i) => m.role === "user"
              ? <div key={i} className="ml-auto max-w-[80%] rounded-lg bg-secondary px-4 py-2 text-sm">{m.content}</div>
              : <AssistantBlock key={i} d={m.data} vitals={v} last={i === msgs.length - 1} onChip={send} onMed={setMed} />)}
            {busy && <p className="font-mono text-xs text-primary animate-pulse">Doc AI is thinking…</p>}
            {err && <p className="text-sm text-destructive">{err}</p>}
          </div>
          <form className="border-t border-border p-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. Sore throat and mild fever for 2 days" />
            <Button type="submit" disabled={busy}><Send className="size-4" /></Button>
          </form>
        </section>

        <section ref={pharmRef} className="panel p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-mono tracking-wider flex items-center gap-2"><MapPin className="size-4 text-primary" />PHARMACIES · MUSCAT</h2>
            <Button size="sm" onClick={() => loadPharmacies()}>Find nearby</Button>
          </div>
          {pharmErr && <p className="text-sm text-destructive mb-3">{pharmErr}</p>}
          <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
            <PharmacyMap pharmacies={pharm} selected={sel} onSelect={setSel} />
            <ul className="space-y-2 max-h-80 overflow-y-auto">
              {pharm.length === 0 && <li className="text-sm text-muted-foreground">Press "Find nearby" to list pharmacies.</li>}
              {pharm.map((p) => (
                <li key={p.id}>
                  <button onClick={() => setSel(p.id)} className={`w-full text-left rounded-md border p-3 text-sm ${sel === p.id ? "border-primary" : "border-border"}`}>
                    <div className="flex justify-between gap-2"><b>{p.name}</b>
                      <span className={`font-mono text-xs ${p.open ? "text-diy" : "text-muted-foreground"}`}>{p.open == null ? "hours n/a" : p.open ? "OPEN" : "CLOSED"}</span></div>
                    <div className="text-muted-foreground text-xs mt-1">{p.address}</div>
                    {sel === p.id && p.mapsUrl && <a className="text-primary text-xs underline" href={p.mapsUrl} target="_blank" rel="noreferrer">Directions</a>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-muted-foreground mt-3">Stock levels aren't published by pharmacies — call ahead to confirm availability.</p>
        </section>
      </main>

      <Dialog open={!!alert} onOpenChange={(o) => !o && setAlert(null)}>
        <DialogContent className="border-destructive glow-priority [--glow:var(--destructive)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive"><AlertTriangle className="animate-alarm" />EMERGENCY ALERT</DialogTitle>
            <DialogDescription className="text-foreground text-lg">{alert}</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">If this is serious, call 9999 (Oman emergency) now.</p>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => setAlert(null)}>Dismiss</Button>
            <Button variant="destructive" onClick={() => { const a = alert; setAlert(null); send(`My wearable just reported: ${a}. Please help me triage.`); }}>Start triage</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!med} onOpenChange={(o) => !o && setMed(null)}>
        <DialogContent>
          {med && <>
            <DialogHeader>
              <DialogTitle className={CAT[med.category].text}>{med.title}</DialogTitle>
              <DialogDescription>{CAT[med.category].label}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              <p>{med.description}</p>
              <Field label="Dosage" v={med.dosage} />
              <Field label="Side effects" v={med.side_effects} />
              <Field label="Contraindications" v={med.contraindications} />
            </div>
            {med.category === "conventional" && <Button onClick={() => { const t = med.title; setMed(null); loadPharmacies(t); }}><MapPin className="size-4" />Find in Muscat pharmacies</Button>}
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({ label, v }: { label: string; v: string }) {
  return <div><div className="font-mono text-xs text-muted-foreground uppercase">{label}</div><div>{v}</div></div>;
}

function VitalTile({ icon: Icon, label, value, unit, data, k }: { icon: typeof HeartPulse; label: string; value: number | string | undefined; unit: string; data: any[]; k: string }) {
  return (
    <div className="panel p-4">
      <div className="flex items-center gap-2 text-xs font-mono uppercase text-muted-foreground"><Icon className="size-4 text-primary" />{label}</div>
      <div className="mt-2 font-mono text-3xl font-bold">{value ?? "—"}<span className="text-sm text-muted-foreground ml-1">{unit}</span></div>
      <div className="h-14 mt-2">
        <ResponsiveContainer><LineChart data={data}><YAxis hide domain={["auto", "auto"]} /><Line dataKey={k} stroke="var(--primary)" dot={false} strokeWidth={2} isAnimationActive={false} /></LineChart></ResponsiveContainer>
      </div>
    </div>
  );
}

function AssistantBlock({ d, vitals, last, onChip, onMed }: { d: Triage; vitals: { hr: number; spo2: number; temp: number } | undefined; last: boolean; onChip: (s: string) => void; onMed: (r: Recommendation) => void }) {
  if (d.kind === "question") {
    return (
      <div className="rounded-lg border border-border bg-card p-4 space-y-3">
        <div className="font-mono text-xs text-primary">DOCTOR QUESTION</div>
        <p className="font-semibold">{d.question}</p>
        {vitals && <span className="inline-block font-mono text-xs rounded bg-muted px-2 py-1 text-muted-foreground">♥ {vitals.hr} · SpO₂ {vitals.spo2}% · {vitals.temp}°C</span>}
        {last && <div className="flex flex-wrap gap-2">{d.chips.map((c) => <Button key={c} size="sm" variant="secondary" onClick={() => onChip(c)}>{c}</Button>)}</div>}
      </div>
    );
  }
  const sevColor = d.severity === "severe" ? "text-destructive" : d.severity === "moderate" ? "text-warn" : "text-diy";
  const [top, ...rest] = d.recommendations;
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-border bg-card p-4">
        <div className={`font-mono text-xs uppercase ${sevColor}`}>Severity: {d.severity}</div>
        <p className="mt-1">{d.summary}</p>
        {d.warnings.length > 0 && <ul className="mt-2 space-y-1 text-sm text-warn">{d.warnings.map((w) => <li key={w} className="flex gap-2"><AlertTriangle className="size-4 shrink-0 mt-0.5" />{w}</li>)}</ul>}
      </div>
      {top && <RecCard r={top} featured onClick={() => onMed(top)} />}
      <div className="grid sm:grid-cols-2 gap-3">{rest.map((r, i) => <RecCard key={i} r={r} onClick={() => onMed(r)} />)}</div>
    </div>
  );
}

function RecCard({ r, featured, onClick }: { r: Recommendation; featured?: boolean; onClick: () => void }) {
  const c = CAT[r.category];
  return (
    <button onClick={onClick} style={{ ["--glow" as string]: c.color }} className={`recommendation-card w-full text-left rounded-lg border border-border bg-card p-4 transition hover:border-primary ${featured ? "glow-priority" : ""}`}>
      <div className="flex items-center justify-between">
        <span className={`flex items-center gap-1.5 font-mono text-xs uppercase ${c.text}`}><c.icon className="size-3.5" />{c.label}</span>
        {featured && <span className="font-mono text-[10px] rounded bg-primary text-primary-foreground px-1.5 py-0.5">PRIORITY #1</span>}
      </div>
      <div className="font-semibold mt-2">{r.title}</div>
      <div className="text-sm text-muted-foreground line-clamp-2">{r.description}</div>
    </button>
  );
}
