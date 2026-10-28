import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type Vitals = { hr: number; sys: number; dia: number; spo2: number; temp: number; fall: boolean; sleep: string };

const recSchema = z.object({
  category: z.enum(["diy", "ayurvedic", "homeopathic", "conventional"]),
  title: z.string(),
  description: z.string(),
  dosage: z.string(),
  side_effects: z.string(),
  contraindications: z.string(),
  price_omr: z.number(),
});

const triageSchema = z.object({
  kind: z.enum(["question", "plan"]),
  question: z.string().nullable(),
  chips: z.array(z.string()),
  severity: z.enum(["mild", "moderate", "severe"]).nullable(),
  summary: z.string().nullable(),
  warnings: z.array(z.string()),
  recommendations: z.array(recSchema),
});
export type Triage = z.infer<typeof triageSchema>;
export type Recommendation = z.infer<typeof recSchema>;

const INSTRUCTIONS = `You are Doc AI, a careful doctor-like triage assistant for users in Muscat, Oman.
Ask ONE targeted clinical follow-up question at a time (pain character, onset, duration, history, secondary symptoms) with 2-5 short quick-reply chips. Ask 2-4 questions in total before concluding.
When you have enough information, return kind "plan" with severity, a short summary, warnings, and 4-8 recommendations ORDERED BY PRIORITY:
- mild: DIY/home remedies first, then ayurvedic/homeopathic, conventional last.
- moderate: balance home remedies with ayurvedic/homeopathic, conventional available.
- severe or communicable: conventional medicines first, plus public-health tips and emergency warnings (call 9999 in Oman).
Use medicine brand names commonly sold in Omani pharmacies (e.g. Panadol, Adol, Brufen, Strepsils, Zyrtec, ORS sachets).
price_omr: the typical retail price of ONE standard pack in Omani pharmacies, in Omani Rials (OMR) with 3 decimals — e.g. Panadol 24 tabs ≈ 0.900, Brufen 400mg 30 tabs ≈ 1.400. NEVER use USD or any other currency. Use 0 for home remedies that cost nothing; estimate grocery cost in OMR for remedies needing ingredients.
Fill dosage, side_effects and contraindications for every item (use "N/A" for remedies without them).
If kind is "question", set severity and summary to null and recommendations to [].
Always remind that this is not a substitute for a licensed doctor in warnings when giving a plan.`;

export const triage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { messages: { role: "user" | "assistant"; content: string }[]; vitals: Vitals }) => {
    if (!Array.isArray(input.messages) || input.messages.length > 30) throw new Error("Invalid conversation");
    return {
      vitals: input.vitals,
      messages: input.messages.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content).slice(0, 4000) }) as const),
    };
  })
  .handler(async ({ data }): Promise<Triage> => {
    const apiKey = process.env["LOVABLE_API_KEY"];
    if (!apiKey) throw new Error("AI is not configured");
    const { createOpenAI } = await import("@ai-sdk/openai");
    const { streamText, Output, NoObjectGeneratedError } = await import("ai");
    const provider = createOpenAI({
      baseURL: "https://ai.gateway.lovable.dev/v1",
      apiKey,
      headers: { "Lovable-API-Key": apiKey, "X-Lovable-AIG-SDK": "vercel-ai-sdk" },
    });
    const v = data.vitals;
    const result = streamText({
      model: provider.responses("openai/gpt-6-astra"),
      instructions: `${INSTRUCTIONS}\nLive wearable vitals: HR ${v.hr} bpm, BP ${v.sys}/${v.dia}, SpO2 ${v.spo2}%, temp ${v.temp}°C, fall ${v.fall}, sleep ${v.sleep}.`,
      messages: data.messages,
      output: Output.object({ schema: triageSchema }),
      providerOptions: {
        openai: { forceReasoning: true, reasoningEffort: "low", reasoningSummary: "auto", store: false, include: ["reasoning.encrypted_content"] },
      },
    });
    try {
      return (await result.output) as Triage;
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) throw new Error("The doctor's reply could not be read. Please try again.");
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("402")) throw new Error("AI credits are used up. Please add credits to continue.");
      if (msg.includes("429")) throw new Error("Too many requests right now. Please wait a moment.");
      throw new Error(msg);
    }
  });

/* ---------------- Google Maps (Places + Routes) ---------------- */

export type Pharmacy = { id: string; name: string; address: string; lat: number; lng: number; open: boolean | null; hours: string[]; rating: number | null; mapsUrl: string; phone: string | null };

const HOSTS: Record<string, string> = { places: "https://places.googleapis.com", routes: "https://routes.googleapis.com" };

/** Uses the user's own Google key (GOOGLE_API_KEY) directly; falls back to the managed Maps connection. */
async function mapsFetch(api: "places" | "routes", path: string, body: unknown, fieldMask: string) {
  const own = process.env["GOOGLE_API_KEY"];
  const headers = { "Content-Type": "application/json", "X-Goog-FieldMask": fieldMask };
  let ownError = "";
  if (own) {
    const r = await fetch(`${HOSTS[api]}${path}`, { method: "POST", headers: { ...headers, "X-Goog-Api-Key": own }, body: JSON.stringify(body) });
    if (r.ok) return r.json();
    ownError = `[${r.status}] ${await r.text()}`;
    console.error("Own Google key failed, trying managed connection:", ownError);
  }
  const lovable = process.env["LOVABLE_API_KEY"];
  const maps = process.env["GOOGLE_MAPS_API_KEY"];
  if (!lovable || !maps) throw new Error(`Google Maps request failed ${ownError}`);
  const r = await fetch(`https://connector-gateway.lovable.dev/google_maps/${api}${path}`, {
    method: "POST",
    headers: { ...headers, Authorization: `Bearer ${lovable}`, "X-Connection-Api-Key": maps },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Google Maps request failed [${r.status}]: ${await r.text()}`);
  return r.json();
}

const MUSCAT = { latitude: 23.588, longitude: 58.3829 };
const QUERIES = ["Muscat Pharmacy", "Lulu Pharmacy", "Capital Pharmacy", "pharmacy"];

export const findPharmacies = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { lat?: number | undefined; lng?: number | undefined }) => {
    const lat = Number(input.lat), lng = Number(input.lng);
    // Only bias to the user when they are in/near Oman; otherwise centre on Muscat.
    const inOman = Number.isFinite(lat) && Number.isFinite(lng) && lat > 16 && lat < 27 && lng > 51 && lng < 60;
    return inOman ? { latitude: lat, longitude: lng } : MUSCAT;
  })
  .handler(async ({ data }): Promise<Pharmacy[]> => {
    const mask = "places.id,places.displayName,places.formattedAddress,places.location,places.currentOpeningHours,places.rating,places.googleMapsUri,places.nationalPhoneNumber";
    const results = await Promise.all(
      QUERIES.map((q) =>
        mapsFetch("places", "/v1/places:searchText", {
          textQuery: `${q} in Muscat, Oman`,
          includedType: "pharmacy",
          pageSize: 6,
          locationBias: { circle: { center: data, radius: 25000 } },
        }, mask).catch((e) => { console.error(e); return { places: [] }; }),
      ),
    );
    const seen = new Map<string, Pharmacy>();
    for (const res of results) for (const p of (res as { places?: any[] }).places ?? []) {
      if (seen.has(p.id) || !p.location) continue;
      seen.set(p.id, {
        id: p.id,
        name: p.displayName?.text ?? "Pharmacy",
        address: p.formattedAddress ?? "",
        lat: p.location.latitude,
        lng: p.location.longitude,
        open: p.currentOpeningHours?.openNow ?? null,
        hours: p.currentOpeningHours?.weekdayDescriptions ?? [],
        rating: p.rating ?? null,
        mapsUrl: p.googleMapsUri ?? "",
        phone: p.nationalPhoneNumber ?? null,
      });
    }
    if (seen.size === 0) throw new Error("No pharmacies found. The Google Maps key may not have the Places API enabled.");
    return [...seen.values()].slice(0, 20);
  });

export type RouteInfo = { distanceKm: number; durationMin: number; polyline: string };

export const getRoute = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { from: { lat: number; lng: number }; to: { lat: number; lng: number } }) => {
    const ok = (p: { lat: number; lng: number }) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);
    if (!ok(i.from) || !ok(i.to)) throw new Error("Invalid locations");
    return i;
  })
  .handler(async ({ data }): Promise<RouteInfo> => {
    const wp = (p: { lat: number; lng: number }) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
    const json = (await mapsFetch("routes", "/directions/v2:computeRoutes", {
      origin: wp(data.from),
      destination: wp(data.to),
      travelMode: "DRIVE",
    }, "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline")) as { routes?: any[] };
    const r = json.routes?.[0];
    if (!r?.polyline?.encodedPolyline) throw new Error("No driving route found");
    return {
      distanceKm: +((r.distanceMeters ?? 0) / 1000).toFixed(1),
      durationMin: Math.round(parseFloat(String(r.duration ?? "0s")) / 60),
      polyline: r.polyline.encodedPolyline,
    };
  });
