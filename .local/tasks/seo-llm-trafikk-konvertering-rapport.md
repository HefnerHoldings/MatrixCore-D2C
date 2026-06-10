# SEO & LLM Trafikk-til-Konvertering-rapport

## What & Why
Bygg én samlet admin-rapport som svarer på spørsmålet: «Hvilken SEO- og LLM-trafikk skaper faktisk salg?». I dag er datapunktene spredt: SeoRadar viser keyword-posisjoner, Attribusjon viser kanal-baner, og `traffic-classifier.ts` tagger allerede AI-referrere (ChatGPT, Perplexity, Claude, Gemini, Copilot). Men ingen vy kobler disse sammen til en flywheel-måling som viser **inntekt pr. SEO-artikkel og pr. LLM-plattform**.

Inspirasjonen er Soro-pipeline'en (keyword → artikkel → publisering → trafikk), men målt fra resultatsiden: en rapport som viser om SEO-/LLM-investeringen faktisk konverterer, slik at du vet hvilke klynger og artikler som er verdt å doble ned på — og hvilke AI-plattformer som faktisk sender kunder.

## Done looks like
En ny admin-side `Trafikk & Konvertering` (under Markedsføring/SEO) med fire seksjoner:

1. **Toppstripe** — for valgt periode (7d/30d/90d) viser: total organisk SEO-trafikk, total LLM-trafikk, konverteringer + omsetning fra hver, og delta vs. forrige periode.
2. **Kanal-split** — sammenligningstabell på rad-nivå: Google Organic, ChatGPT, Perplexity, Claude, Gemini, Copilot, Bing, andre AI. Kolonner: økter, konverteringer, konverteringsrate, omsetning, AOV.
3. **Topp landingssider/artikler** — sortert på omsetning, viser side-URL, hovedkilde (SEO vs LLM), keyword(s) som drev trafikken (fra GSC-join), antall konverteringer og omsetning. Klikkbare for å åpne siden.
4. **LLM-platform deep-dive** — for hver AI-plattform: hvilke landingssider/produkter den sender til, hvilke spørsmål-mønstre (basert på referrer-fragmenter der tilgjengelig), og konverteringsraten sammenlignet med organisk SEO.

Brukeren skal kunne svare: «Skal jeg skrive flere artikler om X?», «Sender ChatGPT meg kjøpere eller bare browsing?», «Hvilken klynge i SEO-radar genererer faktisk omsetning?».

## Out of scope
- Auto-publisering av nye artikler (Soro-style content-generation) — Task #1138 dekker allerede content-autofill.
- Endringer i `traffic-classifier.ts` sin AI-deteksjon — den dekker allerede de viktigste plattformene.
- Quiz-funnel / personalisert anbefaler fra det andre vedlegget — det er en separat strategi-leveranse.
- Forecasting / prediksjon av framtidig SEO-trafikk.
- Innstillinger for å re-publisere eller redigere artikler fra rapporten.

## Steps
1. **Backend-aggregering** — Lag ett nytt service-lag som joiner `sessions` (med `traffic_type`, `referrer_domain`, `landing_page`, `utm_*`) mot `orders`/`conversions` for valgt periode, gruppert på (a) kanal, (b) landingsside, (c) AI-plattform. Gjenbruk `classifyTraffic` og `identifyAIPlatform` slik at SEO-radar og denne rapporten alltid er enige om kanal-definisjoner.
2. **API-endepunkt** — Eksponer aggregeringen som ett admin-endepunkt med periode-parameter; returnér de fire seksjonenes data i én respons så fronten ikke trenger fire roundtrips.
3. **Hook + side** — Ny admin-side under shell-routing, ny `useTrafficConversion`-hook, gjenbruk eksisterende `KpiCard`/`StateNote`/tabell-komponenter fra `_shell.tsx`. Norsk bokmål, samme designspråk som SeoRadar/Attribusjon.
4. **GSC-keyword-join på topp-sider** — For hver topp-landingsside, join mot `gsc_metrics` for å vise hvilke 1–3 søkeord som drev mest klikk dit i samme periode. Hvis siden er LLM-drevet (ingen GSC-treff), skjul keyword-kolonnen for den raden.
5. **Navigasjons-inngang** — Legg til lenken i sidebar under Markedsføring eller SEO-seksjonen, og en kryss-lenke fra `SeoRadar.tsx` («Se hvilke keywords faktisk konverterer →») og fra `Attribusjon.tsx` («Filtrer på SEO + LLM →»).
6. **Tester** — Vitest for service-laget med fixturer som dekker: ren SEO-økt, ren LLM-økt (ChatGPT-referrer), miks med UTM-overstyring, og økt uten konvertering. Verifiser at totals = sum av rader pr. kanal.

## Relevant files
- `server/traffic-classifier.ts`
- `server/services/analytics-service.ts`
- `server/routes/dashboard-pulse.ts`
- `client/src/pages/admin/_shell/SeoRadar.tsx`
- `client/src/pages/admin/_shell/Attribusjon.tsx`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/hooks/useAdminApi.ts`
- `shared/schema.ts`
