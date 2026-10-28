import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { HealthRecord } from "./history";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";
import { Activity, AlertTriangle, Car, Droplets, HeartPulse, History, Leaf, LogOut, MapPin, Moon, Pill, Plus, Send, Sparkles, Star, Thermometer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PharmacyMap } from "@/components/doc/PharmacyMap";
import { beep, detectAnomaly, useTelemetry } from "@/hooks/use-telemetry";
import { findPharmacies, getRoute, triage, type Pharmacy, type Recommendation, type RouteInfo, type Triage } from "@/lib/doc-ai.functions";
import { priceLabel } from "@/lib/omr";
import { decodePolyline } from "@/lib/polyline";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Doc AI" },
      { name: "description", content: "Your live vitals, AI triage and saved pharmacies." },
      { property: "og:title", content: "Dashboard — Doc AI" },
      { property: "og:description", content: "Your live vitals, AI triage and saved pharmacies." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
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
type LogRow = { id: string; title: string; severity: string | null; messages: Msg[]; created_at: string };
type Saved = { id: string; place_id: string; name: string; address: string | null; lat: number | null; lng: number | null };
type Snap = { id: string; hr: number | null; spo2: number | null; temp: number | null; sys: number | null; dia: number | null; anomaly: string | null; created_at: string };
type LatLng = { lat: number; lng: number };

function Dashboard() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { history, latest, inject } = useTelemetry();
  const [alert, setAlert] = useState<string | null>(null);
  const lastAlert = useRef(0);
  const lastSave = useRef(0);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [logId, setLogIdState] = useState<string | null>(null);
  const logRef = useRef<string | null>(null);
  const setLogId = (id: string | null) => { logRef.current = id; setLogIdState(id); };
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [snaps, setSnaps] = useState<Snap[]>([]);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [med, setMed] = useState<Recommendation | null>(null);
  const [pharm, setPharm] = useState<Pharmacy[]>([]);
  const [pharmBusy, setPharmBusy] = useState(false);
  const [pharmErr, setPharmErr] = useState<string | null>(null);
  const [sel, setSel] = useState<string>();
  const [me, setMe] = useState<LatLng | null>(null);
  const [route, setRoute] = useState<(RouteInfo & { path: LatLng[]; to: string }) | null>(null);
  const [routeErr, setRouteErr] = useState<string | null>(null);
  const [name, setName] = useState<string>("");
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const runTriage = useServerFn(triage);
  const runPharm = useServerFn(findPharmacies);
  const runRoute = useServerFn(getRoute);
  const pharmRef = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    const [l, s, p, pr, hr] = await Promise.all([
      supabase.from("triage_logs").select("id,title,severity,messages,created_at").order("updated_at", { ascending: false }).limit(10),
      supabase.from("telemetry_snapshots").select("id,hr,spo2,temp,sys,dia,anomaly,created_at").order("created_at", { ascending: false }).limit(8),
      supabase.from("saved_pharmacies").select("id,place_id,name,address,lat,lng").order("created_at", { ascending: false }),
      supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
      supabase.from("health_records").select("id,kind,title,details,severity,recorded_at").order("recorded_at", { ascending: false }).limit(5),
    ]);
    setLogs((l.data ?? []) as unknown as LogRow[]);
    setSnaps((s.data ?? []) as Snap[]);
    setSaved((p.data ?? []) as Saved[]);
    setRecords((hr.data ?? []) as HealthRecord[]);
    setName(pr.data?.display_name ?? user.email ?? "");
  }, [user.id, user.email]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  // Alerts + save vitals: every 60s, and immediately on any anomaly.
  useEffect(() => {
    if (!latest) return;
    const a = detectAnomaly(latest);
    if (a && Date.now() - lastAlert.current > 15000) {
      lastAlert.current = Date.now();
      setAlert(a);
      beep();
    }
    if (a || Date.now() - lastSave.current > 60000) {
      lastSave.current = Date.now();
      supabase.from("telemetry_snapshots").insert({ hr: latest.hr, sys: latest.sys, dia: latest.dia, spo2: latest.spo2, temp: latest.temp, fall: latest.fall, sleep: latest.sleep, anomaly: a })
        .select("id,hr,spo2,temp,sys,dia,anomaly,created_at").single()
        .then(({ data }) => { if (data) setSnaps((s) => [data as Snap, ...s].slice(0, 8)); });
    }
  }, [latest]);

  const persist = async (all: Msg[], severity: string | null) => {
    const title = all[0]?.content.slice(0, 80) ?? "Consultation";
    if (logRef.current) {
      await supabase.from("triage_logs").update({ messages: all as never, severity, updated_at: new Date().toISOString() }).eq("id", logRef.current);
    } else {
      const id = crypto.randomUUID();
      setLogId(id);
      await supabase.from("triage_logs").insert({ id, title, messages: all as never, severity });
    }
    loadHistory();
  };

  const send = async (text: string) => {
    if (!text.trim() || busy || !latest) return;
    const next: Msg[] = [...msgs, { role: "user", content: text }];
    setMsgs(next); setInput(""); setBusy(true); setErr(null);
    try {
      const data = await runTriage({ data: { vitals: latest, messages: next.map((m) => ({ role: m.role, content: m.content })) } });
      const all: Msg[] = [...next, { role: "assistant", content: JSON.stringify(data), data }];
      setMsgs(all);
      persist(all, data.severity);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally { setBusy(false); }
  };

  const locate = () => new Promise<LatLng | null>((resolve) => {
    if (me) return resolve(me);
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => { const l = { lat: p.coords.latitude, lng: p.coords.longitude }; setMe(l); resolve(l); },
      () => resolve(null),
      { timeout: 8000 },
    );
  });

  const loadPharmacies = useCallback(async () => {
    setPharmErr(null); setPharmBusy(true);
    pharmRef.current?.scrollIntoView({ behavior: "smooth" });
    const loc = await locate();
    try { setPharm(await runPharm({ data: { lat: loc?.lat, lng: loc?.lng } })); }
    catch (e) { setPharmErr(e instanceof Error ? e.message : "Search failed"); }
    finally { setPharmBusy(false); }
  }, [runPharm, me]);

  const showRoute = async (to: { id: string; lat: number; lng: number }) => {
    setRouteErr(null);
    const from = await locate();
    if (!from) { setRouteErr("Allow location access to see the route from where you are."); return; }
    try {
      const r = await runRoute({ data: { from, to: { lat: to.lat, lng: to.lng } } });
      setRoute({ ...r, path: decodePolyline(r.polyline), to: to.id });
    } catch (e) { setRouteErr(e instanceof Error ? e.message : "Route failed"); }
  };

  const toggleSave = async (p: Pharmacy) => {
    const ex = saved.find((s) => s.place_id === p.id);
    if (ex) await supabase.from("saved_pharmacies").delete().eq("id", ex.id);
    else await supabase.from("saved_pharmacies").insert({ place_id: p.id, name: p.name, address: p.address, lat: p.lat, lng: p.lng });
    loadHistory();
  };

  const openLog = (l: LogRow) => { setMsgs(l.messages); setLogId(l.id); setErr(null); };
  const newChat = () => { setMsgs([]); setLogId(null); setErr(null); };

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  const v = latest;
  const listed: Pharmacy[] = pharm.length ? pharm : saved.filter((s) => s.lat != null).map((s) => ({ id: s.place_id, name: s.name, address: s.address ?? "", lat: s.lat!, lng: s.lng!, open: null, hours: [], rating: null, mapsUrl: "", phone: null }));

  return (
    <div className={`min-h-screen ${alert ? "ring-8 ring-inset ring-destructive animate-alarm" : ""}`}>
      <header className="border-b border-border px-6 py-4 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex items-center gap-3">
          <HeartPulse className="text-primary" />
          <h1 className="font-mono text-xl font-bold tracking-widest">DOC<span className="text-primary">·</span>AI</h1>
          <span className="font-mono text-xs text-muted-foreground border border-border rounded px-2 py-0.5">BAND: SIMULATED</span>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <Button size="sm" variant="outline" onClick={() => inject({ fall: true })}>Simulate fall</Button>
          <Button size="sm" variant="outline" onClick={() => inject({ temp: 39.8, hr: 118 })}>Simulate fever</Button>
          <Button size="sm" variant="outline" onClick={() => inject({ spo2: 86 })}>Simulate SpO₂ drop</Button>
          <Button asChild size="sm" variant="secondary"><Link to="/history"><History className="size-4" />Health history</Link></Button>
          <span className="text-sm text-muted-foreground ml-2">{name}</span>
          <Button size="sm" variant="ghost" onClick={signOut}><LogOut className="size-4" />Sign out</Button>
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
          <div className="panel p-4 col-span-2">
            <h3 className="font-mono text-xs tracking-wider text-muted-foreground mb-2">SAVED VITALS</h3>
            {snaps.length === 0 ? <p className="text-sm text-muted-foreground">Vitals are saved every minute and on every alert.</p> : (
              <ul className="space-y-1 font-mono text-xs">
                {snaps.map((s) => (
                  <li key={s.id} className="flex justify-between gap-2">
                    <span className="text-muted-foreground">{new Date(s.created_at).toLocaleString()}</span>
                    <span>♥{s.hr} · {s.sys}/{s.dia} · {s.spo2}% · {s.temp}°C</span>
                    {s.anomaly && <span className="text-destructive">{s.anomaly}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="panel p-4 col-span-2">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-mono text-xs tracking-wider text-muted-foreground">MY HEALTH RECORDS</h3>
              <Button asChild size="sm" variant="ghost"><Link to="/history"><Plus className="size-4" />Log / view all</Link></Button>
            </div>
            {records.length === 0 ? <p className="text-sm text-muted-foreground">Log symptoms, doctor visits and medications on the Health History page.</p> : (
              <ul className="space-y-1 text-sm">
                {records.map((r) => (
                  <li key={r.id} className="flex justify-between gap-2">
                    <span><span className="font-mono text-xs uppercase text-primary mr-2">{r.kind}</span>{r.title}</span>
                    <span className="font-mono text-xs text-muted-foreground">{new Date(r.recorded_at).toLocaleDateString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="panel p-4 col-span-2">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-mono text-xs tracking-wider text-muted-foreground flex items-center gap-1.5"><History className="size-3.5" />PAST CONSULTATIONS</h3>
              <Button size="sm" variant="ghost" onClick={newChat}><Plus className="size-4" />New</Button>
            </div>
            {logs.length === 0 ? <p className="text-sm text-muted-foreground">Your consultations will appear here.</p> : (
              <ul className="space-y-1">
                {logs.map((l) => (
                  <li key={l.id}>
                    <button onClick={() => openLog(l)} className={`w-full text-left text-sm rounded px-2 py-1.5 hover:bg-accent ${logId === l.id ? "bg-accent" : ""}`}>
                      <span className="line-clamp-1">{l.title}</span>
                      <span className="font-mono text-xs text-muted-foreground">{new Date(l.created_at).toLocaleDateString()} {l.severity ? `· ${l.severity}` : ""}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="panel flex flex-col h-[760px]">
          <div className="border-b border-border px-5 py-3 font-mono text-sm tracking-wider text-muted-foreground">AI TRIAGE CONSOLE</div>
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {msgs.length === 0 && <p className="text-muted-foreground text-sm">Describe your symptoms and how long you've had them. Doc AI will ask a few questions, then suggest a treatment plan with prices in OMR.</p>}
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
            <Button size="sm" onClick={loadPharmacies} disabled={pharmBusy}>{pharmBusy ? "Searching…" : "Find nearby"}</Button>
          </div>
          {pharmErr && <p className="text-sm text-destructive mb-3">{pharmErr}</p>}
          {routeErr && <p className="text-sm text-destructive mb-3">{routeErr}</p>}
          {route && <p className="text-sm mb-3 flex items-center gap-2"><Car className="size-4 text-primary" /><b>{route.distanceKm} km</b> · about <b>{route.durationMin} min</b> by car to {listed.find((p) => p.id === route.to)?.name}</p>}
          <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
            <PharmacyMap pharmacies={listed} selected={sel} onSelect={setSel} user={me} route={route?.path ?? null} />
            <ul className="space-y-2 max-h-96 overflow-y-auto">
              {listed.length === 0 && <li className="text-sm text-muted-foreground">Press "Find nearby" to list pharmacies around you.</li>}
              {!pharm.length && listed.length > 0 && <li className="font-mono text-xs text-muted-foreground">YOUR SAVED PHARMACIES</li>}
              {listed.map((p) => {
                const isSaved = saved.some((s) => s.place_id === p.id);
                return (
                  <li key={p.id} onClick={() => setSel(p.id)} className={`cursor-pointer rounded-md border p-3 text-sm ${sel === p.id ? "border-primary" : "border-border"}`}>
                    <div className="flex justify-between gap-2"><b>{p.name}</b>
                      <span className={`font-mono text-xs ${p.open ? "text-diy" : p.open === false ? "text-destructive" : "text-muted-foreground"}`}>{p.open == null ? "" : p.open ? "OPEN NOW" : "CLOSED"}</span></div>
                    <div className="text-muted-foreground text-xs mt-1">{p.address}</div>
                    {p.phone && <div className="text-xs mt-1">{p.phone}</div>}
                    {sel === p.id && (
                      <div className="mt-2 space-y-2">
                        {p.hours.length > 0 && <ul className="text-xs text-muted-foreground">{p.hours.map((h) => <li key={h}>{h}</li>)}</ul>}
                        <div className="flex gap-2 flex-wrap">
                          <Button size="sm" onClick={(e) => { e.stopPropagation(); showRoute(p); }}><Car className="size-4" />Route</Button>
                          <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); toggleSave(p); }}><Star className={`size-4 ${isSaved ? "fill-primary text-primary" : ""}`} />{isSaved ? "Saved" : "Save"}</Button>
                          {p.mapsUrl && <Button size="sm" variant="ghost" asChild><a href={p.mapsUrl} target="_blank" rel="noreferrer">Open in Google Maps</a></Button>}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="text-xs text-muted-foreground mt-3">Pharmacies don't publish stock levels — call ahead to confirm a medicine is available.</p>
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
            <Button variant="destructive" onClick={() => { const a = alert; setAlert(null); newChat(); send(`My wearable just reported: ${a}. Please help me triage.`); }}>Start triage</Button>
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
              <div>
                <div className="font-mono text-2xl font-bold text-primary">{priceLabel(med)}</div>
                {med.price && <div className="text-xs text-muted-foreground">{med.price.name} {med.price.pack} · Reg. {med.price.reg_no} · {med.price.source}</div>}
              </div>
              <p>{med.description}</p>
              <Field label="Dosage" v={med.dosage} />
              <Field label="Side effects" v={med.side_effects} />
              <Field label="Contraindications" v={med.contraindications} />
            </div>
            <Button onClick={() => { setMed(null); loadPharmacies(); }}><MapPin className="size-4" />Find in Muscat pharmacies</Button>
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
      <div className="mt-2 flex items-baseline justify-between gap-2"><span className="font-mono text-sm text-primary">{priceLabel(r)}</span>{r.price && <span className="text-[10px] font-mono text-muted-foreground">MOH PRICE · {r.price.pack}</span>}</div>
    </button>
  );
}
