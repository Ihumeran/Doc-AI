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
  product_query: z.string(),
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
export type PriceInfo = { omr: number; name: string; pack: string; reg_no: string; source: string };
export type Recommendation = z.infer<typeof recSchema> & { price: PriceInfo | null };
export type Triage = Omit<z.infer<typeof triageSchema>, "recommendations"> & { recommendations: Recommendation[] };

const INSTRUCTIONS = `You are Doc AI, a careful doctor-like triage assistant for users in Muscat, Oman.
Ask ONE targeted clinical follow-up question at a time (pain character, onset, duration, history, secondary symptoms) with 2-5 short quick-reply chips. Ask 2-4 questions in total before concluding.
When you have enough information, return kind "plan" with severity, a short summary, warnings, and 4-8 recommendations ORDERED BY PRIORITY:
- mild: DIY/home remedies first, then ayurvedic/homeopathic, conventional last.
- moderate: balance home remedies with ayurvedic/homeopathic, conventional available.
- severe or communicable: conventional medicines first, plus public-health tips and emergency warnings (call 9999 in Oman).
OMANI CLINICAL CONTEXT (follow Oman Ministry of Health practice):
- Only suggest over-the-counter medicines a pharmacist in Oman can sell without prescription (MOH Ministerial Decision 198/2023 OTC list): paracetamol, ibuprofen, antihistamines, ORS, antacids/H2 blockers, loperamide (12+), topical antifungals/antibiotics, simple cough syrups.
- Antibiotics (e.g. Augmentin, Amoxil), and anything for severe/chronic disease need a doctor's prescription: say "prescription only — see a doctor at your local health centre" in the dosage field.
- Common local issues to consider: heat exhaustion/heat stroke and dehydration (summer temps above 45°C), dust/sand allergies and asthma flare-ups, sinusitis, gastroenteritis, dengue (Muscat outbreaks), MERS-CoV with camel contact, sickle cell disease and G6PD deficiency (prevalent in Oman — avoid oxidant drugs for G6PD), diabetes and hypertension.
- Ramadan fasting: adjust dosing advice when relevant.
- Severe signs → call 9999 or go to Royal Hospital / Khoula Hospital / Sultan Qaboos University Hospital emergency.
product_query: for medicines, the exact Omani trade name and strength as registered in Oman, preferring these brands which are on the MOH price list: ADOL TABLETS 500MG, ADOL SYRUP, ADOL COLD CAPLETS, ADOL SINUS CAPLETS, PANADOL EXTRA TABLETS, PANADOL NIGHT CAPLETS, PANADOL SINUS CAPLETS, FEVADOL TABLETS 500MG, BRUFEN TABLETS 400MG, PROFINAL XP CAPLETS, ZYRTEC TABLETS 10MG, ZYRTEC SYRUP, CLARITINE TABLETS 10MG, TELFAST-D TABLETS, ACTIFED SYRUP, FENISTIL DROPS, ORS-NEW SACHET, IMODIUM CAPSULES 2MG, ZANTAC TABLETS 150MG, NEXIUM TABLETS 20MG, FUCIDIN CREAM, DAKTARIN CREAM, CANESTEN CREAM, VOLTAREN EMULGEL, AMOXIL CAPSULES 500MG, AUGMENTIN. For home remedies use "". Do not write any price — prices come from the official MOH database.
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
  .handler(async ({ data, context }): Promise<Triage> => {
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
    let out: z.infer<typeof triageSchema>;
    try {
      out = await result.output;
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) throw new Error("The doctor's reply could not be read. Please try again.");
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("402")) throw new Error("AI credits are used up. Please add credits to continue.");
      if (msg.includes("429")) throw new Error("Too many requests right now. Please wait a moment.");
      throw new Error(msg);
    }
    const recommendations = await Promise.all(out.recommendations.map(async (r): Promise<Recommendation> => {
      if (!r.product_query.trim()) return { ...r, price: null };
      const { data: m } = await context.supabase.rpc("match_medicine", { q: r.product_query });
      const row = m?.[0];
      return { ...r, price: row ? { omr: Number(row.price_omr), name: row.name, pack: row.pack, reg_no: row.reg_no, source: row.source } : null };
    }));
    return { ...out, recommendations };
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
