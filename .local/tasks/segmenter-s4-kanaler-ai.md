# Segmenter S-4: Kanal-utvidelse (Klaviyo, TikTok, Snap, Pinterest) og AI-løft

## What & Why
I dag synkes segmenter kun til Meta CAPI og Google Customer Match. UI viser allerede et Klaviyo-ikon uten implementasjon. TikTok/Snapchat/Pinterest mangler helt — store blindsoner for retargeting. Det mangler også kostnadsestimat før push, AI-foreslåtte segment-navn fra regler, AI-anomaly-detection på drift, og en "lookalike-anbefaler" som foreslår nye segmenter fra ML-feltene som allerede finnes (`visitor_cluster`, `conversion_probability`).

## Done looks like
- Klaviyo-adapter: oppretter liste, opploader hashede e-post/telefon, oppdaterer ved sync, viser status i `audience_sync_runs` på lik linje med Meta/Google.
- TikTok Custom Audiences-adapter, Snapchat Audience Match-adapter, Pinterest Customer List-adapter — samme mønster, hver med egne secrets via integrations-skill.
- Kostnadsestimat før push: per kanal, basert på (medlemmer × CPM), vises i sync-bekreftelses-modal.
- AI-naming: knapp i builder som foreslår navn + beskrivelse fra regler via Orb (eksisterende AI-stack).
- AI-anomaly: scheduler kjører anomaly-detection på `audience_segment_size_snapshots` og varsler i admin-inbox når et segment endrer seg drastisk (z-score over terskel).
- Segment-anbefaler: "Generer fra ML"-knapp på listesiden bruker `visitor_cluster` + `conversion_probability` for å foreslå nye segmenter med utkast til navn og regler.

## Out of scope
- Datamodell, recompute, audit (S-1).
- Builder-regler og listeside-løft (S-2).
- Drawer/trigger/CSV (S-3).

## Steps
1. **Kanal-adapter-pattern** — Ekstraher Meta/Google sin sync-logikk i `segment-service.ts` til et felles adapter-interface (`SegmentChannelAdapter`) med `createAudience`, `uploadMembers`, `getStatus`. Eksisterende Meta/Google blir to instanser.

2. **Klaviyo-adapter** — Implementer mot Klaviyo Lists/Profiles API. Bruk integrations-skill for å hente API-nøkkel; ikke håndter secret-strenger direkte i kode.

3. **TikTok / Snapchat / Pinterest-adaptere** — En adapter pr. plattform, samme interface. Hver med sitt sett secrets registrert via environment-secrets-skill.

4. **Plattform-velger i UI** — Utvid sync-knappene i `Malgrupper.tsx` og drawer slik at alle 6 plattformer kan velges, og status/feil pr. plattform vises konsistent.

5. **Kostnadsestimat** — Modal som vises før push: per valgt plattform, antall medlemmer × konfigurerbar CPM (lagres i `system_settings.audience_sync_cpm`), totalsum i NOK.

6. **AI-naming + segment-anbefaler** — To Orb-prompts: én tar rules-JSON og foreslår navn + beskrivelse, én tar `visitor_cluster`/`conversion_probability`-data og foreslår 3-5 segment-utkast. Begge eksponert som knapper.

7. **Anomaly-detection-jobb** — Scheduler kjører daglig på `audience_segment_size_snapshots`, beregner rullerende z-score, oppretter inbox-varsel når terskel brytes.

## Relevant files
- `client/src/pages/admin/_shell/Malgrupper.tsx`
- `client/src/pages/admin/_shell/MalgruppeSegmentDetaljDrawer.tsx`
- `server/services/segment-service.ts`
- `server/scheduler`
- `server/services/ai-prompts-store.ts`
