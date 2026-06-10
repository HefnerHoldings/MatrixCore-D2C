# Research og Arkitektur-rapport for Behavioral Fraud & Pattern Engine

## What & Why
Vi har allerede et stort fundament i matrixCORE: frontend-tracking (sessions, page_views, touchpoints, fingerprint, visitor-id), en regelbasert fraud-engine med 14+ signaler, identity graph på tvers av kanaler, dropout-analyzer, RFM, customer-intelligence og en TensorFlow-konverteringsmodell. Det som mangler er en **lærende, sammenbundet og portabel motor** som:

- samler all atferd (besøkende, adferd, kjøp, kjøpsmønstre) i ett koherent profil-lag,
- aktivt finner mønstre som skiller svindlere fra trygge kunder,
- berikes over tid når admin merker nye saker som svindel/trygg,
- kobler anonyme besøkende på tvers av enheter før de identifiserer seg,
- bygger **tunge datastyrte profiler med klare gjenkjennelsestegn** (signatur-bundles) som kan brukes utenfor matrixCORE — inn i Invoyo, andre checkout-løsninger og høykonverteringssider — for å holde **target-data hos Meta/Google/TikTok ren** (svindlere skal ikke optimaliseres mot).

Motoren skal være designet som en selvstendig komponent fra dag én: dataeier-uavhengig kjerne, klare API-kontrakter inn (signal-events) og ut (sjekk- og scoring-svar), og en delbar profil-format. matrixCORE er første konsument; Invoyo og andre eiendommer er neste.

Dette steget leverer ÉN ting: en gjennomarbeidet arkitektur- og implementeringsrapport som binder fundamentet vi har til en helhetlig, portabel motor, basert på hvordan industrien (Stripe Radar, Sift, Forter, Riskified, Adyen RevenueProtect, SEON) faktisk bygger dette. Rapporten styrer alle påfølgende implementerings-tasks.

Ingen kodeendringer i denne oppgaven — kun research, design og planlegging.

## Done looks like
Én markdown-rapport på `docs/architecture/13-behavioral-fraud-and-pattern-engine.md` som inneholder:

1. **Nåtilstand-kartlegging** — Konkret oversikt over alle eksisterende komponenter (tabeller, services, scheduler-jobber, modeller, dashboards) med filsteder og linjenumre. Tydelig "vi har / vi mangler"-oppsummering.
2. **Industri-research** — Hvordan store PSP-er og fraud-leverandører bygger slike motorer: signal-typer, modell-valg (regelbasert vs. supervised vs. unsupervised), feedback-loop-design, drift-overvåkning, hvordan profilene gjøres delbare. Kilder oppgitt.
3. **Portabilitets-prinsipper** — Tydelig skille mellom motor-kjerne (uavhengig av matrixCORE-skjema) og matrixCORE-adapteren. Hvordan motoren kan kjøres som intern modul i dag og som ekstern tjeneste senere uten omskriving. Bruk av stabile event-kontrakter (JSON-skjema), versjonerte API-er, og tenant-id på all data.
4. **Arkitektur-design** — Lagdelt forslag: (a) sporings-berikning og signal-inntak, (b) behavioral profile / feature store, (c) pattern-discovery / scoring, (d) admin-innsikt og lærings-loop, (e) ekstern API-fasade for sjekk-løsninger i Invoyo og andre checkouts. For hvert lag: hva nytt vs. hva som gjenbrukes.
5. **Datamodell-tillegg** — Konkrete nye tabeller (eks. `behavioral_session_metrics`, `behavioral_profiles`, `behavioral_signatures`, `pattern_definitions`, `analyst_labels`, `model_runs`, `signature_lookups`, `tenant_registry`) med kolonner og hvilken tabell de relaterer til. Eksisterende tabeller som må utvides (særlig med `tenant_id` der portabilitet krever det).
6. **Sporings-tillegg** — Hvilke nye atferdssignaler frontend bør samle (skrivetempo, paste-events, friksjon, navigasjons-hastighet, mus/touch-rytme, ml-vennlige signaler) og hvordan de pipes inn uten å spise båndbredde. Hvordan samme JS-snippet kan droppes inn på Invoyo og andre eiendommer.
7. **Cross-device og cross-property stitching** — Konkret algoritme for å koble to anonyme `visitor_id` basert på IP-overlapp + fingerprint-overlapp + tidsmønster, før de identifiserer seg. Hvordan stitching også fungerer på tvers av tenants (med samtykke og tydelige personvern-grenser).
8. **Modell-valg** — Anbefaling om vi bør (a) utvide regelbasert engine med vektede behavioral-signaler, (b) trene en supervised fraud-classifier (xgboost/TF) på historisk merket data, (c) bruke unsupervised anomaly detection (isolation forest) for nye mønstre, eller en kombinasjon. Begrunnelse fra industri-praksis og vår datamengde. Hvordan modellen håndterer at trygge mønstre er overrepresentert.
9. **Treningsdata og labeling** — Hvordan vi henter ut ground truth (refunded, chargeback, cancelled+blocked, manuelt flagget = svindel; completed+ingen-retur+repeat-purchase = trygg). Hvordan admin kan berike via en labeling-UI. Hvordan eksterne tenants kan bidra med labels uten å eksponere PII.
10. **Signatur-format og delbarhet** — Definer det faktiske "gjenkjennelsestegn"-formatet: hvilke felter en `behavioral_signature` består av, hvordan den hashes for delbarhet, hvilke felter som kan eksporteres til Invoyo som rene flagg vs. hvilke som forblir interne. Versjonering.
11. **Ekstern sjekk-API (for Invoyo og andre checkouts)** — Konkret API-design: `POST /v1/check` som tar inn et minimalistisk signal-bundle (visitor_id, fingerprint, IP, kontaktinfo-hashes, atferdsmetrikker) og returnerer et sjekk-svar (`risk_band`, `should_hold`, `signature_matches`, `recommended_payment_methods`). Auth-modell, rate-limiting, SLA. Hvordan webhook-callbacks fra Invoyo (kjøp gjennomført / refundert) berikker motoren tilbake.
12. **Lærings-loop og drift** — Hvor ofte re-trening, hvordan score-distribusjons-skift oppdages, hvordan motoren vet at en regel/feature er svekket. Hvordan nye signatur-mønstre løftes fra "lavt observert" til "blokker".
13. **Integrasjonspunkter internt** — Hvor i `checkout-pipeline.ts` og `fraud-engine.ts` motoren plugges inn slik at den blir EN signal-leverandør, ikke en parallell silo. Hvordan eksisterende tracking firewall (Task #224) drar nytte og hvordan den utvides til å være tenant-aware.
14. **Personvern, GDPR og samtykke** — Hva vi har lov til å lagre per visitor_id vs. per customer, hvor lenge, hva som må anonymiseres, hvordan saksmappe-eksport (case-file.ts) utvides. Spesifikt for kryssing av tenant-grenser: hvilke felter må hashes, hvilke krever eksplisitt samtykke i den opprinnelige sjekkflyten, hvordan «retten til å bli glemt» håndteres når en signatur er brukt på tvers.
15. **Roadmap** — Konkret forslag til 3–5 oppfølgings-tasks som dekker hver sin fase, med estimater, dependencies og acceptance-kriterier per task. Disse tasks skal kunne opprettes nesten ordrett etter at rapporten er godkjent. Anbefal hvilke som kan kjøres i parallell vs. sekvensielt.

## Out of scope (for denne tasken)
- All implementering — ingen nye tabeller, ingen ny kode, ingen scheduler-endringer, ingen nye admin-sider.
- Migrering av eksisterende data.
- Innkjøp av tredjeparts fraud-tjenester (rapporten kan vurdere dem som referanse, men anbefaler primært en egenbygget løsning som passer dagens stack og som vi kan deploye inn i andre eiendommer).
- ML-trening eller model-eksperimenter (rapporten anbefaler tilnærming, faktisk trening kommer i oppfølgings-task).
- Faktisk integrering i Invoyo eller andre eksterne eiendommer (rapporten beskriver API-kontrakten og deploy-modellen, faktisk innbygging er en senere task som krever Invoyo-tilgang).

## Steps
1. **Re-bekreft nåtilstand** — Verifiser kartleggingen i denne planen mot kodebasen (tabeller, jobber, services, dashboards). Skriv ned filsteder og linjer for hver komponent som rapporten skal bygge på.
2. **Ekstern research** — Les opp på hvordan Stripe Radar, Sift, Forter, Riskified, Adyen RevenueProtect og SEON strukturerer signal-laget, modell-laget og feedback-loopen. Notér hvilke signaler de regner som mest prediktive (industri-konsensus). Sammenlign med vårt nåværende signal-sett. Notér hvordan disse leverandørene gjør motoren delbar på tvers av kunder/eiendommer (multi-tenant-design, signatur-formater, callback-protokoller).
3. **Designnotat for hvert arkitektur-lag** — For hvert av de fem lagene (sporing, profile, scoring, admin/loop, ekstern API): kort beskrivelse, tabeller/services involvert, dataflyt, viktige avveininger, åpne spørsmål.
4. **Datamodell-utkast** — Skriv ut foreslåtte tabeller med kolonner i samme stil som eksisterende `shared/schema/`-filer. Inkluder `tenant_id` (eller property_id) der portabilitet krever det. Ikke implementer dem, men gjør dem klare nok til at neste task kan kopiere dem inn.
5. **Signatur-format spec** — Definer den eksakte JSON-formen til en `behavioral_signature`, hvilke felter som er `internal_only` vs. `shareable`, hvordan versjonering fungerer, hvordan to signaturer matches mot hverandre (eksakt, fuzzy, vektet). Inkluder eksempler.
6. **Ekstern API-spec** — Skriv et utkast til OpenAPI-style spec for `POST /v1/check`, `POST /v1/feedback` (Invoyo melder utfall tilbake), `GET /v1/signature/:id` (oppslag). Auth-modell (per-tenant API-nøkkel), rate-limiting, feilkoder. Skiss av JS-snippet som Invoyo dropper inn.
7. **Modell- og lærings-strategi** — Skriv anbefaling med begrunnelse, og inkluder en enkel "hva trener vi på først" baseline (typisk: XGBoost på håndlagde features fra eksisterende tabeller, evaluert mot historiske ordre-utfall). Hvordan modellen oppdateres uten å resette signatur-historikken.
8. **Personvern-vurdering** — Gjennomgå hva vi har lov til (norsk personopplysningslov + GDPR), hva som krever samtykke, og hvordan saksmappe-eksport utvides. Spesielt: hvordan en signatur kan deles på tvers uten å lekke PII; hvordan «retten til å bli glemt» propageres.
9. **Roadmap og oppfølgings-tasks** — Skriv konkrete forslag til 3–5 oppfølgings-tasks (titler, hva-og-hvorfor, done-looks-like, out-of-scope, relevante filer). Disse skal kunne opprettes nesten ordrett. Marker tydelig hvilke som er forutsetning for ekstern bruk i Invoyo.
10. **Lever rapporten** — Skriv hele dokumentet til `docs/architecture/13-behavioral-fraud-and-pattern-engine.md`. Hold språket konkret, ingen markedsføring, ingen vage begreper. Bruk filsteder med linjenumre der det refereres til kode. Bruker er bokmål-orientert; rapporten skrives på norsk bokmål.

## Relevant files
- `server/fraud-engine.ts`
- `server/services/identity-graph.ts`
- `server/services/checkout-pipeline.ts`
- `server/services/tracking-dispatcher.ts`
- `server/customer-intelligence.ts`
- `server/dropout-analyzer.ts`
- `server/prediction-engine.ts`
- `server/rfm-engine.ts`
- `server/routes/tracking.ts`
- `server/scheduler/ecommerce-jobs.ts`
- `client/src/hooks/useAnalytics.ts`
- `client/src/hooks/useUtmCapture.ts`
- `client/src/lib/visitor.ts`
- `client/src/lib/fbTracking.ts`
- `shared/schema/checkout.ts`
- `shared/schema/intelligence.ts`
- `shared/schema/orders.ts`
- `docs/architecture/`
