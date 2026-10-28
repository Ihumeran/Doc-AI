import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowLeft, ClipboardList, Pill, Stethoscope, Trash2, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import type { Triage } from "@/lib/doc-ai.functions";

export const Route = createFileRoute("/_authenticated/history")({
  head: () => ({
    meta: [
      { title: "Health History — Doc AI" },
      { name: "description", content: "Your daily vitals trends, alerts, past diagnoses and personal health records." },
      { property: "og:title", content: "Health History — Doc AI" },
      { property: "og:description", content: "Your daily vitals trends, alerts, past diagnoses and personal health records." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HistoryPage,
});

type Snap = { id: string; hr: number | null; sys: number | null; dia: number | null; spo2: number | null; temp: number | null; fall: boolean; sleep: string | null; anomaly: string | null; created_at: string };
type Log = { id: string; title: string; severity: string | null; messages: { role: string; content: string; data?: Triage }[]; created_at: string };
export type HealthRecord = { id: string; kind: string; title: string; details: string | null; severity: string | null; recorded_at: string };

const KINDS = [
  { id: "symptom", label: "Symptom", icon: Activity },
  { id: "consultation", label: "Consultation", icon: Stethoscope },
  { id: "medication", label: "Medication", icon: Pill },
] as const;

const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };

function HistoryPage() {
  const [snaps, setSnaps] = useState<Snap[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [recs, setRecs] = useState<HealthRecord[]>([]);
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState<string>("symptom");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [severity, setSeverity] = useState("");
  const [when, setWhen] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const [s, l, r] = await Promise.all([
      supabase.from("telemetry_snapshots").select("*").gte("created_at", since).order("created_at", { ascending: true }).limit(5000),
      supabase.from("triage_logs").select("id,title,severity,messages,created_at").order("created_at", { ascending: false }).limit(50),
      supabase.from("health_records").select("id,kind,title,details,severity,recorded_at").order("recorded_at", { ascending: false }).limit(200),
    ]);
    setSnaps((s.data ?? []) as Snap[]);
    setLogs((l.data ?? []) as unknown as Log[]);
    setRecs((r.data ?? []) as HealthRecord[]);
  }, [days]);
  useEffect(() => { load(); }, [load]);

  const daily = useMemo(() => {
    const g = new Map<string, Snap[]>();
    snaps.forEach((s) => { const d = s.created_at.slice(0, 10); g.set(d, [...(g.get(d) ?? []), s]); });
    return [...g.entries()].map(([day, xs]) => ({
      day, hr: avg(xs.map((x) => x.hr)), sys: avg(xs.map((x) => x.sys)), dia: avg(xs.map((x) => x.dia)),
      spo2: avg(xs.map((x) => x.spo2)), temp: avg(xs.map((x) => x.temp)),
      alerts: xs.filter((x) => x.anomaly).length, sleep: xs.at(-1)?.sleep ?? "—", n: xs.length,
    }));
  }, [snaps]);
  const alerts = snaps.filter((s) => s.anomaly).reverse().slice(0, 30);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await supabase.from("health_records").insert({ kind, title: title.trim(), details: details.trim() || null, severity: severity || null, recorded_at: when ? new Date(when).toISOString() : new Date().toISOString() });
    setTitle(""); setDetails(""); setSeverity(""); setWhen("");
    load();
  };
  const del = async (id: string) => { await supabase.from("health_records").delete().eq("id", id); load(); };

  return (
    <div className="min-h-screen">
      <header className="border-b border-border px-6 py-4 flex items-center justify-between">
        <h1 className="font-mono text-xl font-bold tracking-widest">HEALTH<span className="text-primary">·</span>HISTORY</h1>
        <Button asChild size="sm" variant="outline"><Link to="/dashboard"><ArrowLeft className="size-4" />Dashboard</Link></Button>
      </header>
      <main className="mx-auto max-w-7xl p-6 grid gap-6 lg:grid-cols-2">
        <section className="panel p-4 lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-mono text-xs tracking-wider text-muted-foreground">DAILY TRENDS (AVERAGES)</h2>
            <div className="flex gap-1">{[7, 30, 90].map((d) => <Button key={d} size="sm" variant={d === days ? "default" : "ghost"} onClick={() => setDays(d)}>{d}d</Button>)}</div>
          </div>
          {daily.length === 0 ? <p className="text-sm text-muted-foreground">No vitals saved in this period yet. Keep the dashboard open — vitals are saved every minute and on every alert.</p> : (
            <div className="grid gap-4 md:grid-cols-2">
              {([["hr", "Heart rate (bpm)"], ["spo2", "SpO₂ (%)"], ["sys", "Systolic BP (mmHg)"], ["temp", "Skin temp (°C)"]] as const).map(([k, label]) => (
                <div key={k}>
                  <p className="text-sm mb-1">{label}</p>
                  <div className="h-40"><ResponsiveContainer>
                    <LineChart data={daily}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                      <XAxis dataKey="day" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} />
                      <YAxis domain={["auto", "auto"]} width={36} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} />
                      <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)" }} />
                      <Line type="monotone" dataKey={k} stroke="var(--primary)" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer></div>
                </div>
              ))}
            </div>
          )}
          {daily.length > 0 && (
            <div className="overflow-x-auto mt-4"><table className="w-full font-mono text-xs">
              <thead className="text-muted-foreground"><tr className="text-left"><th>Day</th><th>HR</th><th>BP</th><th>SpO₂</th><th>Temp</th><th>Sleep</th><th>Alerts</th><th>Readings</th></tr></thead>
              <tbody>{[...daily].reverse().map((d) => (
                <tr key={d.day} className="border-t border-border"><td className="py-1">{d.day}</td><td>{d.hr}</td><td>{d.sys}/{d.dia}</td><td>{d.spo2}%</td><td>{d.temp}°C</td><td>{d.sleep}</td><td className={d.alerts ? "text-destructive" : ""}>{d.alerts}</td><td>{d.n}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </section>

        <section className="panel p-4">
          <h2 className="font-mono text-xs tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5"><ClipboardList className="size-3.5" />LOG A HEALTH RECORD</h2>
          <form onSubmit={add} className="space-y-2">
            <div className="flex gap-1">{KINDS.map((k) => <Button type="button" key={k.id} size="sm" variant={kind === k.id ? "default" : "outline"} onClick={() => setKind(k.id)}><k.icon className="size-4" />{k.label}</Button>)}</div>
            <Input placeholder={kind === "medication" ? "e.g. Adol 500mg, 2 tablets" : kind === "consultation" ? "e.g. Visit at Al Khoud health centre" : "e.g. Headache and mild fever"} value={title} onChange={(e) => setTitle(e.target.value)} />
            <Textarea placeholder="Notes (dose, doctor's advice, how you feel…)" value={details} onChange={(e) => setDetails(e.target.value)} />
            <div className="flex gap-2">
              <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                <option value="">Severity —</option><option value="mild">Mild</option><option value="moderate">Moderate</option><option value="severe">Severe</option>
              </select>
              <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </div>
            <Button type="submit" disabled={!title.trim()}>Save record</Button>
          </form>
          <ul className="mt-4 space-y-2">
            {recs.length === 0 && <li className="text-sm text-muted-foreground">No records yet.</li>}
            {recs.map((r) => (
              <li key={r.id} className="rounded border border-border p-2 text-sm flex justify-between gap-2">
                <div>
                  <p><span className="font-mono text-xs uppercase text-primary mr-2">{r.kind}</span>{r.title}{r.severity && <span className="text-muted-foreground"> · {r.severity}</span>}</p>
                  {r.details && <p className="text-muted-foreground whitespace-pre-wrap">{r.details}</p>}
                  <p className="font-mono text-xs text-muted-foreground">{new Date(r.recorded_at).toLocaleString()}</p>
                </div>
                <Button size="icon" variant="ghost" aria-label="Delete record" onClick={() => del(r.id)}><Trash2 className="size-4" /></Button>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-6">
          <div className="panel p-4">
            <h2 className="font-mono text-xs tracking-wider text-muted-foreground mb-3">PREVIOUS DIAGNOSES & TREATMENT PLANS</h2>
            {logs.length === 0 && <p className="text-sm text-muted-foreground">No AI consultations yet.</p>}
            <ul className="space-y-2">{logs.map((l) => {
              const plan = [...l.messages].reverse().find((m) => m.data?.kind === "plan")?.data;
              const symptoms = l.messages.filter((m) => m.role === "user").map((m) => m.content);
              return (
                <li key={l.id} className="rounded border border-border">
                  <button className="w-full text-left p-2 hover:bg-accent" onClick={() => setOpen(open === l.id ? null : l.id)}>
                    <p className="text-sm line-clamp-1">{l.title}</p>
                    <p className="font-mono text-xs text-muted-foreground">{new Date(l.created_at).toLocaleString()}{l.severity ? ` · ${l.severity}` : ""}</p>
                  </button>
                  {open === l.id && (
                    <div className="p-3 pt-0 text-sm space-y-2">
                      <p className="text-muted-foreground"><b>Symptoms reported:</b> {symptoms.join(" · ")}</p>
                      {plan ? <>
                        {plan.summary && <p>{plan.summary}</p>}
                        {(["diy", "ayurvedic", "homeopathic", "conventional"] as const).map((c) => {
                          const rs = plan.recommendations.filter((r) => r.category === c);
                          return rs.length ? <div key={c}><p className="font-mono text-xs uppercase text-primary">{c}</p><ul className="list-disc pl-5">{rs.map((r, i) => <li key={i}>{r.title}{r.price ? ` — ${r.price.omr.toFixed(3)} OMR` : ""}</li>)}</ul></div> : null;
                        })}
                      </> : <p className="text-muted-foreground">No treatment plan was reached in this chat.</p>}
                    </div>
                  )}
                </li>
              );
            })}</ul>
          </div>
          <div className="panel p-4">
            <h2 className="font-mono text-xs tracking-wider text-muted-foreground mb-3">FALL & ANOMALY ALERTS</h2>
            {alerts.length === 0 ? <p className="text-sm text-muted-foreground">No alerts in this period.</p> : (
              <ul className="space-y-1 font-mono text-xs">{alerts.map((a) => <li key={a.id} className="flex justify-between"><span className="text-muted-foreground">{new Date(a.created_at).toLocaleString()}</span><span className="text-destructive">{a.anomaly}</span></li>)}</ul>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
