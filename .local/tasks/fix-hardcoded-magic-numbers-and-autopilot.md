# Hardkoding-rydding + Autopilot ekte LLM

## What & Why
Flere magiske tall og hardkodede valg ligger spredt i prod-kode der de heller bør være konfigurerbare via `system_settings` eller env. I tillegg er Autopilot sin tekst-generering (`generateTextVariant`) regelbasert templates med random-faktor i kvalitets-scoring (`scoreTextQuality`) — den ser ut som AI i UI-en, men er det ikke. Denne tasken rydder begge deler i én bevegelse fordi de overlapper i scope.

## Done looks like
- Fraud-terskel er konfigurerbar via `system_settings.fraud_score_threshold` (default 31, range 0–100). Endring tar effekt uten restart.
- Default fraktvekt (i dag 500 g) leses fra `system_settings.shipping_default_weight_grams` (allerede env-variabel `SHIPPING_DEFAULT_WEIGHT_GRAMS`; må kobles inn der den brukes hardkodet).
- Klaviyo API-versjon er env-styrt (`KLAVIYO_API_VERSION`, default `2024-10-15`). Lett å bumpe når Klaviyo deprecierer.
- Autopilot tekst-generering bruker ekte LLM (OpenAI / Anthropic via `ai-provider.ts`) med prompt fra `ai-prompts-store`. Templates beholdes som "stil-hint" inn i prompten, ikke som ferdig tekst.
- Autopilot kvalitets-score erstattes av en LLM-kritikker (samme provider) som vurderer (clarity, hook, brand-voice, length, CTA) og returnerer numerisk score + årsak. Random-faktor fjernes.
- Admin-UI for "Auto-tuning"-policyen får felt for fraud-terskel og default vekt.
- Alle endrede magiske tall dokumenteres i `replit.md` Gotchas under en ny "Konfigurerbare terskler"-bolk.

## Out of scope
- Full refaktor av Autopilot-orkestrering — kun tekst-generering og scoring byttes
- Auto-bumping av API-versjon hos andre integrasjoner (kun Klaviyo i denne tasken)

## Steps
1. **Fraud-terskel konfigurerbar** — Legg `SYSTEM_SETTING_KEYS.FRAUD_SCORE_THRESHOLD` i `shared/schema/fronts.ts`. Les i `server/fraud-engine.ts:30` med fallback til 31. Admin-UI i `Auto-tuning`-siden eller fraud-policy-siden.
2. **Default fraktvekt** — `server/services/shipping/index.ts:56` leser `system_settings.shipping_default_weight_grams` (eller env) i stedet for hardkodet 500. Verdier under 1 g rejectes.
3. **Klaviyo API-versjon env** — `server/services/cdp/destinations/klaviyo.ts` leser `process.env.KLAVIYO_API_VERSION ?? "2024-10-15"`. Dokumenter i `replit.md`.
4. **Autopilot LLM-tekst** — Refaktor `generateTextVariant` i `server/engines/autopilot-engine.ts:400` til å kalle `ai-provider.ts` med en prompt-template fra `ai-prompts-store` (ny prompt-key `autopilot_text_variant`). Template-typene (social_proof, education, …) blir prompt-input, ikke ferdig tekst.
5. **Autopilot LLM-scoring** — Erstatt `scoreTextQuality:460` med LLM-kritikker via ny prompt `autopilot_text_critique`. Returnerer JSON `{ score: 0-100, clarity, hook, brandVoice, length, cta, reasoning }`. Random-faktor fjernes.
6. **Cost-control** — LLM-kall har retry + timeout + budsjett-vakt (samme mønster som andre AI-features). Ved budget-tap fall tilbake til regelbasert score med tydelig flagg "fallback_score".
7. **Tester** — Snapshot-tester for at variant-generering kaller LLM med riktig prompt-input. Mock LLM-respons for scoring.
8. **Dokumentasjon** — `replit.md` Gotchas-bolk "Konfigurerbare terskler" lister alle magic-tall som er flyttet til settings/env. AI-prompts-doc oppdateres med de to nye prompt-templatene.

## Relevant files
- `server/fraud-engine.ts:25-40`
- `server/services/shipping/index.ts:50-70`
- `server/services/cdp/destinations/klaviyo.ts`
- `server/engines/autopilot-engine.ts:395-470`
- `server/services/ai-prompts-store.ts`
- `server/ai-provider.ts`
- `shared/schema/fronts.ts`
- `client/src/pages/admin/_shell/`
- `replit.md`
