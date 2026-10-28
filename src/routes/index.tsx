import { createFileRoute, Link } from "@tanstack/react-router";
import { Activity, HeartPulse, MapPin, Stethoscope } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Doc AI — Live Vitals & AI Triage in Oman" },
      { name: "description", content: "Wearable health monitoring with live vitals, emergency alerts, AI doctor triage with OMR prices, and Muscat pharmacy finder." },
      { property: "og:title", content: "Doc AI — Live Vitals & AI Triage in Oman" },
      { property: "og:description", content: "Live vitals, emergency alerts, AI doctor triage and Muscat pharmacy finder." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

function Landing() {
  const items = [
    { icon: Activity, t: "Live vitals", d: "Heart rate, SpO₂, blood pressure and temperature from your band, with instant fall and fever alerts." },
    { icon: Stethoscope, t: "AI doctor triage", d: "Answers a few questions, then a prioritised treatment plan with prices in OMR." },
    { icon: MapPin, t: "Muscat pharmacies", d: "Open now, addresses and driving routes from where you are." },
  ];
  return (
    <div className="min-h-screen flex flex-col">
      <header className="px-6 py-4 flex items-center justify-between border-b border-border">
        <div className="flex items-center gap-2"><HeartPulse className="text-primary" /><span className="font-mono text-xl font-bold tracking-widest">DOC<span className="text-primary">·</span>AI</span></div>
        <Button asChild variant="outline" size="sm"><Link to="/auth">Sign in</Link></Button>
      </header>
      <main className="flex-1 mx-auto max-w-5xl px-6 py-20">
        <p className="font-mono text-xs tracking-widest text-primary">HEALTH MONITORING · MUSCAT, OMAN</p>
        <h1 className="mt-4 text-5xl font-bold max-w-2xl leading-tight">Your wearable, an AI doctor, and the nearest pharmacy — in one place.</h1>
        <Button asChild size="lg" className="mt-8"><Link to="/auth">Get started</Link></Button>
        <div className="mt-16 grid gap-4 md:grid-cols-3">
          {items.map((i) => (
            <div key={i.t} className="panel p-5">
              <i.icon className="text-primary" />
              <h3 className="mt-3 font-semibold">{i.t}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{i.d}</p>
            </div>
          ))}
        </div>
        <p className="mt-12 text-xs text-muted-foreground">Doc AI is not a substitute for a licensed doctor. In an emergency call 9999.</p>
      </main>
    </div>
  );
}
