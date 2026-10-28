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
- Live vitals come from src/hooks/use-telemetry.ts (simulated until a WebSocket URL is passed); ESP32 firmware lives in /firmware and is not part of the web build.
