# Lexi voice-orb — komplett funksjons-roadmap

## What & Why
Lexi har i dag fundamentet på plass: stemme inn (Whisper), stemme ut (TTS), proaktive varsler via SSE, navigasjons-intent, highlight og en mock `execute-skill`. Denne planen tar Lexi fra "snakkende navigasjon" til en fullverdig stemme-styrt drifts-partner som kan handle på admin-data, varsle proaktivt på tvers av kilder, generere innhold, forstå multi-front og lære av bruks-mønstre. Alle åtte fasene er beskrevet under; hver fase er selvstendig leverbar slik at vi kan rulle ut trinnvis uten å miste verdi.

## Done looks like
- Lexi kan utføre minst 7 reelle drifts-handlinger med stemme (refunder ordre, pause abonnement, send sporings-SMS på nytt, marker VIP, pause kampanje, godkjenn anmeldelse, lag innkjøps-ordre) — hver med tydelig bekreftelses-flyt før utførelse.
- Lexi kjenner objektet operatøren ser på (ordre/kunde/artikkel/kampanje) og svarer kontekst-presist uten at brukeren må nevne det.
- Proaktive varsler kommer fra minst seks sanntids-kilder (lager-terskel, fraud-flag, ROAS-fall, webhook-feil, bounce-rate, ny lav-stjerne-anmeldelse) og kan dempes per kategori.
- Lexi kan starte alle eksisterende AI-pipelines (Autopilot artikkel, ad-creative, brandbook, innholds-plan-uke) via stemme og levere utkast.
- Operatøren kan bytte aktiv front med stemme; alle påfølgende svar og handlinger er filtrert per front. Sammenligninger på tvers av fronter fungerer.
- Nye operatører kan be Lexi om opplæring; Lexi guider med stemme + highlight gjennom konkrete oppgaver.
- Lexi foreslår mønstre fra historikk (gjentatte handlinger, tilbakevendende avslag, kampanje-anbefalinger) etter at vi har samlet nok telemetri.
- Stemme-opplevelsen støtter avbryt-mens-snakker (barge-in), korttids-minne på tvers av sesjoner, valg av stemme/tempo per admin-bruker og en alltid-på "lytte-modus".

## Out of scope
- Egen mobil-app for Lexi. Lexi lever i admin-shellet.
- Ekstern kunde-vendt stemme-bot (kunde-portalen). Kun intern admin.
- Erstatte Orb AI-assistenten i kunde-chat — det er en annen flate.
- Multi-språk utover norsk og engelsk i denne omgang.
- Selvlærende fine-tuning av modeller; vi bruker prompt-engineering og RAG mot eksisterende admin-data.

## Steps

Hver fase er nummerert i den anbefalte rekkefølgen (avhengigheter står i parentes). Tall i parentes etter fase-tittelen er grov estimat (utvikler-dager).

### 1. Skill-katalog: erstatt mock med reelle handlinger (5–7 dager)
Bygg et skill-register på server-siden med pluggbare ferdigheter. Hver ferdighet har: schema for parametre (Zod), bekreftelses-mal på norsk, faktisk handlings-funksjon mot eksisterende admin-API, audit-logg. Første batch: refund-ordre, pause/gjenoppta abonnement, send-tracking-på-nytt, marker-kunde-VIP, pause/gjenoppta annonse-kampanje, godkjenn/avvis anmeldelse, lag innkjøps-ordre. Ferdighetene må kreve bekreftelse via stemme før mutasjon ("Si 'bekreft' for å refundere 199 kroner til André"). All utførelse logges til ny tabell `lexi_skill_invocations` med før/etter-tilstand.

### 2. Kontekst-bevisst chat: send objekt-data inn i prompt (3–4 dager) [avhenger av 1]
Utvid `elementsContext` så Lexi får hele objektet operatøren ser på (ordre-detalj, kunde-kort, artikkel, kampanje, abonnement) — ikke bare side-route. Bygg en "context-resolver" på klient som plukker opp data fra route-parametere + React Query-cache og pakker det trygt (PII-maskering for telefon/e-post i prompt-loggen). Lexi-prompt-systemet skal kunne svare presist på "hvorfor ble denne ordren flagget?", "skriv en personlig oppfølgings-e-post til henne", "foreslå tre SEO-forbedringer på denne artikkelen" — uten at brukeren må gjenta hva "denne" er.

### 3. Proaktiv hub: koble flere event-kilder til lexiAlertBus (4–5 dager)
Lag en publish-API på server-siden som de eksisterende skannerne (LowStockReport, SourceHealthCheck, TrackingHealthWatch, Fraud Engine, Webhook-retry-kø, Resend bounce-watcher, ad-platform CPA-watcher, ny-anmeldelse) kan kalle for å sende et strukturert varsel inn til Lexi. Hvert varsel har kategori, alvorlighet, foreslått handling og kontekst-payload. Klient-siden får kategori-mute (operatøren kan dempe "lager-varsler" alene) og en "stemme-oppsummering nå"-kommando som leser hele køen i prioritert rekkefølge. Tabell: utvid `lexi_proactive_alerts` med `category`, `suggested_action_skill`, `suggested_action_params`. Samme kategori dedupliseres innen 10 minutter.

### 4. Skapende Lexi: bro til AI Creative Suite (4–6 dager) [avhenger av 1]
Legg til ferdigheter som kaller eksisterende AI-pipelines som handlinger Lexi kan utløse: "skriv en artikkel om X og publiser som utkast" (Autopilot), "lag tre annonse-varianter for vinkel Y" (ad-creative-studio), "foreslå brandbook-eksempel for ny front Z" (brandbook-generator), "les opp ukens innholds-plan og foreslå én forbedring per artikkel" (Autopilot dashboard). Resultater leveres som lenker til utkast i admin pluss en kort talt oppsummering. Krever at vi mapper hver pipeline til skill-katalog-formatet fra fase 1.

### 5. Multi-front-bevissthet (3–4 dager)
Legg til `frontId` i Lexi-sesjons-state (server) og en stemme-kommando "bytt til Ditt Selskap" som setter aktiv front i sesjonen. Alle ferdigheter, dataoppslag og proaktive varsler filtreres per front. Lag en sammenlignings-ferdighet "sammenlign konvertering mellom Ditt Produkt og Ditt Selskap siste uke" som henter fra eksisterende analytics-endepunkter på tvers av fronter. "Dupliser denne kampanjen til alle aktive fronter" som batch-handling med bekreftelse per front.

### 6. Onboarding & innebygd opplæring (3–4 dager) [avhenger av 1]
Lag en "guide-ferdighet" som tar over musen via highlight-systemet og leder operatøren gjennom konkrete oppgaver med stemme: "lag din første kampanje", "publiser din første artikkel", "konfigurer fraktkost per region". Bygg en kort kunnskaps-base over `docs/architecture/`-mappen som Lexi kan slå opp i (RAG: embed dokumentene, lagre vektorer i Postgres med pgvector eller in-memory FAISS). Brukeren kan spørre "hva betyr KID?" og få svar fra docs.

### 7. Operasjonell intelligens — mønster-deteksjon (5–7 dager) [avhenger av 1, 3]
Når `lexi_skill_invocations` og `lexi_proactive_alerts` har samlet to ukers data, kjør en daglig batch som finner mønstre: gjentatte refund-årsaker, tidspunkter med høy refund-rate, ferdigheter operatøren konsekvent avslår (foreslå auto-mute), kategorier av kampanjer som konsistent gir bedre ROAS. Resultatene leveres som ukentlige proaktive forslag fra Lexi: "du har sagt nei til 'send retur-skjema' fem ganger på rad — skal jeg slå av det varselet?" og "tre lignende bundles har gitt 31% høyere konvertering — vil du teste en?". Bruk eksisterende ml-kmeans og scheduler-infrastruktur.

### 8. Stemme-løft: barge-in, minne, personlig stemme (4–5 dager)
Implementer barge-in: operatøren kan avbryte Lexi mens hun snakker ved å begynne å snakke selv (krever VAD — voice activity detection — på klient, og at TTS-streamen kan avbrytes). Korttids-minne på tvers av sesjoner: lagre siste 20 chat-meldinger per bruker i `lexi_chat_history` så Lexi husker "den ordren vi snakket om i går". Per-bruker-preferanser: stemme-id (kvinne/mann/nøytral), tempo, "lytte-modus alltid på i 60 sekunder uten knapp", "hviske-modus" når mikrofon-volum er lavt. Lagres i ny tabell `lexi_user_preferences`.

### 9. Sikkerhet, observability og rate-limiting (2–3 dager) [avhenger av 1]
Felles fundament som må være på plass før vi går i produksjon med ferdighets-mutasjoner: per-bruker rate-limit på destruktive ferdigheter (max 10 refund/time uten ekstra MFA), audit-feed i admin som viser alle Lexi-handlinger med who/what/when/before/after, kostnads-måler for OpenAI-kall (Whisper + TTS + chat) per bruker per dag, og kill-switch i `system_settings` som kan deaktivere alle ferdigheter umiddelbart hvis noe går galt.

### 10. Tester, dokumentasjon og rulle-ut-plan (2 dager) [avhenger av alle]
End-to-end-tester med Playwright for hver ferdighet (mocket TTS/Whisper for hastighet), enhets-tester for skill-katalog-validering og context-resolver, oppdater `replit.md` med Lexi-konvensjoner (skill-katalog som sannhetskilde, proaktiv-buss-kontrakt), og en kort intern guide for hvordan utviklere legger til nye ferdigheter. Trinnvis utrulling: aktiver fase 1 for én operatør i en uke, deretter alle, deretter neste fase.

## Relevant files
- `client/src/components/core-orb/CoreOrbContainer.tsx`
- `client/src/components/core-orb/CoreChatPanel.tsx`
- `client/src/components/core-orb/CoreOrbCanvas.tsx`
- `client/src/components/core-orb/LexiWorkspace.tsx`
- `client/src/components/core-orb/useCoreActions.ts`
- `client/src/components/core-orb/useCoreVoice.ts`
- `client/src/components/core-orb/useProactiveAlerts.ts`
- `client/src/components/core-orb/useCoreElementRegistry.ts`
- `client/src/components/core-orb/CoreHighlight.tsx`
- `client/src/features/lexi-orb/LexiOrb.tsx`
- `client/src/features/lexi-orb/LexiOrbPage.tsx`
- `client/src/hooks/useNavigationContext.ts`
- `client/src/hooks/useAuth.ts`
- `client/src/components/ThemeProvider.tsx`
- `server/routes/core-orb.ts`
- `server/routes/lexiOrbRoutes.ts`
- `server/services/lexi-orb/lexiOrbService.ts`
- `server/services/lexi-orb/seed.ts`
- `server/services/aiOrchestratorService.ts`
- `server/replitAuth.ts`
- `shared/schema/lexi-orb.ts`
- `shared/lexi-orb/types.ts`
- `server/scheduler`
- `server/routes/orders.ts`
- `server/routes/inventory-v2.ts`
- `server/routes/analytics.ts`
- `server/routes/intelligence.ts`
- `docs/architecture/`
- `replit.md`
