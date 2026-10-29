<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Doc AI server logic (AI triage + pharmacy search) lives in src/lib/doc-ai.functions.ts; AI replies are strict structured objects so the UI renders cards, never free text.
- BLE lifecycle and serialized UART writes live in use-watch; pure framing/validation lives in watch-protocol so hardware rules can be tested without a radio. Browser APIs run only in effects or user actions.
- use-telemetry combines fresh BLE HR/SpO2 and fall states with explicitly simulated BP/temperature; only actual BLE measurements are persisted by the dashboard, preventing synthetic trends from being mistaken for medical records. ESP32 firmware remains separate from the web build.
- App pages live under src/routes/_authenticated/ (client-only gate, redirects to /auth); all Doc AI server functions use requireSupabaseAuth so AI and Google Maps calls are never public.
- Google Places/Routes calls go through mapsFetch in doc-ai.functions.ts: the user's GOOGLE_API_KEY directly first, managed Maps connection as fallback; map rendering uses the managed browser key.
- User data (telemetry_snapshots, triage_logs, saved_pharmacies, profiles) is owner-only via RLS and read/written from the browser client.
- Medicine prices come only from public.medicines (imported from the Oman MOH approved price list PDF) via match_medicine(); the AI returns a product_query, never a price.
