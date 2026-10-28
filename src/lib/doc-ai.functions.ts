import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type Vitals = { hr: number; sys: number; dia: number; spo2: number; temp: number; fall: boolean; sleep: string };

const recSchema = z.object({
  category: z.enum(["diy", "ayurvedic", "homeopathic", "conventional"]),
  title: z.string(),
  description: z.string(),
  dosage: z.string(),
  side_effects: z.string(),
  contraindications: z.string(),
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
Use medicine names commonly sold in Oman. Fill dosage, side_effects and contraindications for every item (use "N/A" for remedies without them).
If kind is "question", set severity and summary to null and recommendations to [].
Always remind that this is not a substitute for a licensed doctor in warnings when giving a plan.`;

export const triage = createServerFn({ method: "POST" })
  .inputValidator((input: { messages: { role: "user" | "assistant"; content: string }[]; vitals: Vitals }) => {
    if (!Array.isArray(input.messages) || input.messages.length > 30) throw new Error("Invalid conversation");
    return {
      vitals: input.vitals,
      messages: input.messages.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content).slice(0, 2000) }) as const),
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

export type Pharmacy = { id: string; name: string; address: string; lat: number; lng: number; open: boolean | null; hours: string[]; rating: number | null; mapsUrl: string };

const cache = new Map<string, Pharmacy[]>();

export const findPharmacies = createServerFn({ method: "POST" })
  .inputValidator((input: { medicine?: string | undefined }) => ({ medicine: String(input.medicine ?? "").slice(0, 80) }))
  .handler(async ({ data }): Promise<Pharmacy[]> => {
    const key = data.medicine.toLowerCase();
    if (cache.has(key)) return cache.get(key)!;
    const lovable = process.env["LOVABLE_API_KEY"];
    const maps = process.env["GOOGLE_MAPS_API_KEY"];
    if (!lovable || !maps) throw new Error("Pharmacy search is not configured");
    const res = await fetch("https://connector-gateway.lovable.dev/google_maps/places/v1/places:searchText", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lovable}`,
        "X-Connection-Api-Key": maps,
        "Content-Type": "application/json",
        "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location,places.currentOpeningHours,places.rating,places.googleMapsUri",
      },
      body: JSON.stringify({
        textQuery: "pharmacy in Muscat Oman",
        includedType: "pharmacy",
        pageSize: 12,
        locationBias: { circle: { center: { latitude: 23.588, longitude: 58.3829 }, radius: 30000 } },
      }),
    });
    if (!res.ok) throw new Error(`Pharmacy search failed [${res.status}]: ${await res.text()}`);
    const json = (await res.json()) as { places?: any[] };
    const list: Pharmacy[] = (json.places ?? []).map((p) => ({
      id: p.id,
      name: p.displayName?.text ?? "Pharmacy",
      address: p.formattedAddress ?? "",
      lat: p.location?.latitude,
      lng: p.location?.longitude,
      open: p.currentOpeningHours?.openNow ?? null,
      hours: p.currentOpeningHours?.weekdayDescriptions ?? [],
      rating: p.rating ?? null,
      mapsUrl: p.googleMapsUri ?? "",
    }));
    cache.set(key, list);
    return list;
  });
