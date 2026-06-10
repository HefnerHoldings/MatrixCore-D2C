# Analyse: Nye funksjoner, forbedringer og et helhetlig bryter-system

Dato: mai 2026
Forfatter: Replit-agenten, på oppdrag fra matrixCORE / Ditt Produkt
Språk og tone: norsk Bokmål, plain language, ingen tekniske krumspring

---

## Del 1 — Hva vi har i dag (kort, ærlig kartlegging)

### 1.1 Admin
- Ca. 179 admin-sider fordelt på ulike "hubs" (Matrix Core, E-com Kommandosentral, Drift, Marketing, Innhold, Lojalitet, Abonnement, Kundesupport, AI Copilot osv.).
- Sentrale ting som faktisk er ferdig og virker mot ekte data:
  - Ordreflyt med faktura, refusjon, sporing, retur.
  - Abonnement: opprette, pause, hoppe over, bytte plan (med pro-rata), avslutte (#747).
  - Lojalitetspoeng: opptjening + atomisk innløsning, kun trekk på engangskjøp (#749).
  - Etter-kjøp: bekreftelse med personlig referal-CTA, anmeldelses-incentiv 100/500 kr, win-back-flyt 7/21/45 dager (#748).
  - AI-copilot i admin med whitelistede "utfør"-knapper og full audit (#751).
  - Kustom-checkout-migrasjon (parallell med Vipps), valgbart per front (#753).
  - Storefront-konvertering: exit-intent, synlige bundles, segment-personalisering (#750).
  - MCP-eksperiment så ChatGPT/Copilot kan handle direkte mot riktig front (#752).
- Sentrale ting som **fortsatt er stub eller mockup** (vist tydelig i `admin-audit-*` taskene som ligger åpne):
  - Flere "drift"-paneler og enkelte rapporter er fortsatt simulerte tall.
  - 30+ åpne follow-up-tasker rundt opprydning, manglende test-dekning og PII-sikkerhet.

### 1.2 Storefront-funksjoner (per front)
Det finnes allerede en moden katalog over 15 funksjoner som kan skrus av/på per butikk:

| Nøkkel | Hva styrer den |
|---|---|
| `subscriptions` | Abonnement-API |
| `loyalty` | Poeng og belønninger |
| `reviews` | Anmeldelser |
| `customer_portal` | /min-side |
| `partner_portal` | Affiliate-dashbord |
| `self_service_refunds` | Selvbetjent refusjon |
| `ai_recommendations` | Personlige anbefalinger |
| `exit_intent_chat` | Chat-bot ved utgang |
| `csat` | Tilfredshetsskjema etter kjøp |
| `return_portal` | Selvbetjent retur |
| `cookie_banner` | Samtykke |
| `tracking_pixels` | Server-side sporing |
| `bundles` | Krysssalg / "kjøpes ofte sammen" |
| `exit_intent` | Rabatt-popup ved utgang |
| `segment_personalization` | Hero-varianter per segment |

### 1.3 Bryter-infrastruktur som **allerede er bygget**
Dette er viktig: vi trenger ikke å starte fra null.
- Tabell `front_feature_flags` med per-front overstyringer + valgfri `disabledMessage` til kunden.
- Tabell `front_feature_flag_events` med full audit-historikk (hvem skrudde av/på når).
- Endepunkt `GET /api/storefront/v1/capabilities` som merger katalog-default med overstyringer.
- Middleware `requireFrontFeature` som svarer `404 feature_disabled` på alle gated ruter.
- Admin-side `FunksjonerPerFront.tsx` med dekningsgrad på tvers av fronter, bulk-utrulling og "Aktiver-veiviser" som leser de siste 5 endringene.
- Plattform-modus i `system_settings`: `woo_only`, `hybrid`, `standalone` — endrer hele systemets oppførsel globalt.
- `fronts.checkoutProvider` styrer Vipps vs Kustom per front.
- `market_policies` + `product_checkout_overrides` styrer faktura/Vipps/Apple Pay per produkt.

---

## Del 2 — Hva mangler i bryter-systemet (gap-analyse)

Selv om storefront-bryterne er gode, finnes flere blindsoner:

1. **Admin-bryter** finnes **ikke**. En operatør kan i dag ikke skru av en hel hub eller en enkelt admin-side per kunde, uten å rote i kode eller rolle-rettigheter. Når du har 179 sider er dette en reell smerte.
2. **Bryterne er bare på/av**. Vi mangler "rullende" utrulling (5 % av besøkende, kun mobil, kun spesifikke kunde-segmenter) som er bransje-standard i 2026.
3. **Ingen "krever oppsett"-grade**. En operatør kan skru på `loyalty` uten at det er konfigurert et lojalitetsprogram, og kunden får da en halvvirkende side.
4. **Ingen estimat** for hva en bryter vil bety i kroner ("hvis du skrur av exit-intent vil du sannsynligvis miste 1.2 % av sesjons-konvertering"). Vi har data til å estimere dette.
5. **Ingen "preset" eller pakke**. Når Ditt Produkt onboarder en ny merkevare må noen huske på hvilke 8-10 brytere som skal stå riktig. Disse burde leveres som ferdige profiler ("DTC abo-merke", "B2B-faktura", "Single-product brand", "Ren oppskriftblogg-shop").
6. **Ingen "Test-modus"**. En bryter er enten på i produksjon eller ikke. En operatør burde kunne aktivere noe "kun for meg selv" eller "kun for en navngitt testkunde" i 2 dager før full rollout.
7. **Ingen kontekst-følsom skjul i admin-meny**. Når `loyalty=off` for ALLE fronter, vises fortsatt hele "Lojalitet"-hub-en i venstre-menyen.

---

## Del 3 — Forslag til nytt enhetlig bryter-system ("Funksjons-bryter 2.0")

### 3.1 Modellen

Én tabell `feature_toggles` som dekker både admin og storefront:
- `scope` — `platform | front | admin_module | admin_page`
- `key` — fri tekst (matcher katalog).
- `target_id` — front-id, hub-id eller side-id (avhengig av scope).
- `mode` — `on | off | rollout | test`
- `rollout_percent` — 0-100 (kun ved `mode=rollout`).
- `target_segments` — liste over segmenter (f.eks. `["mobile","subscriber"]`).
- `test_user_ids` / `test_customer_ids` — synlig kun for disse (kun ved `mode=test`).
- `requires_setup_keys` — liste over admin-konfig-nøkler som må være satt før bryteren godtar `on` (f.eks. lojalitet krever `loyalty_program.id`).
- `disabled_message` — det som vises til kunden eller admin når den er av.
- `updated_by` / `updated_at` — for audit (kobles til eksisterende `*_events`-tabell).

### 3.2 Tre kataloger
- `STOREFRONT_FEATURE_CATALOG` — finnes (15 nøkler).
- **Ny:** `ADMIN_MODULE_CATALOG` — én oppføring per hub (`hub:lojalitet`, `hub:matrix-core`, `hub:partner` osv). Default `on` for superadmin, `off`-able per kunde.
- **Ny:** `ADMIN_PAGE_CATALOG` — én oppføring per "tunge" admin-side som ikke alle trenger (eksempler: `page:bestilling-prognose`, `page:mcp-klienter`, `page:agentic-handel-eksperiment`, `page:ai-copilot`, `page:checkout-migrasjon`, `page:designer`).
  - Side-bryterne er kjekke for å rydde menyen for den ikke-tekniske brukeren — du slår av det du ikke skal røre.

### 3.3 UI: "Funksjoner per front" → "Funksjoner & Profiler"
Utvid eksisterende side med tre faner:
1. **Storefront** — det vi har i dag (15 brytere).
2. **Admin** — to lister: "Hubs" og "Sider", med samme bulk-/audit-mønster.
3. **Profiler** — én-knapps presets:
   - "Ditt Produkt standard" — abo + lojalitet + faktura-flyt.
   - "Ren engangs-DTC" — uten abo, uten lojalitet, kun express checkout.
   - "B2B-faktura" — kun faktura, uten Vipps Express, uten exit-intent.
   - "Pilot/test-merke" — alt på, men i `mode=test` mot superadmin-bruker.
   - "Vedlikeholds-modus" — alt utenom drift+økonomi midlertidig av.
   Hver profil er en JSON-liste med (`scope, key, target, mode`)-rader som settes atomisk og logges i én batch.

### 3.4 Hva som krever ny kode
Lite. Reuse av eksisterende infrastruktur:
- `requireFrontFeature` utvides med `mode`-håndtering (rollout-prosent og test-modus).
- Nytt admin-side-shell: `client/src/pages/admin/_shell/Funksjoner.tsx` (omdøp fra `FunksjonerPerFront.tsx` og legg til 2 nye faner).
- Nytt admin-meny-filter som leser `ADMIN_MODULE_CATALOG`/`ADMIN_PAGE_CATALOG` og skjuler venstremeny-elementer som er av.
- Frontend-API-helper `useFeatureMode("loyalty")` som returnerer `on | off | test` for innlogget bruker.

### 3.5 Hvorfor dette er trygt
- Beholder eksisterende katalog og tabell (ingen migrasjon for storefront-flagg).
- Audit-tabellen utvides med tre kolonner; gamle rader er fortsatt gyldige.
- Default-oppførsel er identisk med i dag (`mode=on/off` er bakoverkompatibelt).

---

## Del 4 — Nye funksjoner som vil løfte løsningen

Sortert etter forventet effekt vs implementerings-kostnad. Ingen hardcoded estimater, men begrunnelser fra bransjedata.

### Tier 1 — Stort utbytte, kort vei

**4.1 Quiz-til-produkt (subscription onboarding)**
Bygg en 3-7-spørsmåls quiz som ender i et anbefalt abo eller produktpakke. Bransjedata viser at quiz-funneler gir 30-50 % høyere AOV og 2-3x ny-kunde-konvertering for DTC-merker som lever av "hvilken passer for meg"-spørsmålet — og det er nettopp Ditt Produkt. Lagre svar på kunden så samme svar kan brukes til senere personalisering, retargeting og produktforslag.

**4.2 AR / virtuell prøving (lett variant)**
Vi har 90 %+ av forbrukere som er åpne for AR; 43 % forventer det i kosmetikk. For Ditt Produkt trenger vi ikke full 3D — start med "før og etter"-overlay der kunden laster opp et bilde og ser fargen. Krever ett endepunkt, en Generative-AI-kall og en lett klient-komponent.

**4.3 Forhåndsutfylt re-bestilling fra e-post / SMS**
"Det er 28 dager siden du kjøpte X, trykk her for å bestille på nytt med ett klikk". Lenken inneholder en signert nonce som forhåndsfyller hele kassen. Senker friksjonen for engangskjøps-kunder som ikke vil ha abo. Bygges på eksisterende ordre + fakturaflyt.

**4.4 In-app referal-deling med bilde-card**
Når en kunde fullfører en ordre, generer en personlig delbar bilde-kortet med koden + 100 kr verdi til venn. Vi har allerede `referral-service` og kreditt-ledger fra #748 — dette er bare en bilde-generator + delings-knapper.

**4.5 "Smart inbox" på toppen av e-com kommandosentralen**
Vi har Issues Inbox fra #746. Utvid med AI som grupperer og prioriterer:
- "3 abonnement vil bli kansellert i morgen — vil du tilby pause?"
- "Lager på X går tom om 4 dager basert på fart — bestill nå?"
- "23 kunder gikk ut av kassen i dag uten å handle — vil du sende rabatt?"
Hver linje skal ha en "utfør"-knapp som bruker AI-copilot-mekanismen fra #751.

### Tier 2 — Reell effekt, krever mer arbeid

**4.6 Live-shopping / shoppable-stream (innebygd i butikken)**
TikTok Shop USA vokste 120 % i 2025. For Ditt Produkt: en månedlig planlagt "live demo" med kjøp i sanntid. Krever en strømme-server, sanntids-cart-sync, og chat. Tungt, men ingen ny PSP-integrasjon trengs (Vipps + Kustom funker).

**4.7 Replenishment-prediksjon på kunde-nivå**
Bruk faktiske bestillings-intervaller per kunde til å forutsi neste tomgang. Vis i admin: "Disse 47 kundene er sannsynligvis tomme i neste uke — automatisk SMS?". For abo-kunder: justering av neste-fornyelse for å matche faktisk bruk (kunder som hopper over hver annen gang vil egentlig ha 60-dagers intervall, ikke 30 + skip).

**4.8 Multi-currency + multi-language pr front**
Vi har 179 admin-sider men svært lite på i18n. Hvis det er internasjonale planer for matrixCORE, må dette inn tidlig. Krever en valuta-ledger og en oversettelses-tabell knyttet til product/marketing-rader.

**4.9 BNPL — Klarna eller Walley**
Vipps Avtalegiro dekker repeterende, men engangskjøp på beløp > 1500 kr har lavere konvertering uten "betal om 30 dager". Ny PSP-adapter samme mønster som Kustom.

**4.10 Inntekts-forecast + budsjett-tracker i admin**
Sammenlign abo-fornyelses-pipeline + estimert engangskjøp + reklame-spend mot budsjett. Bygges på `customer_credits`, `subscriptions`, `orders` og evt. ad-spend fra Meta/Google.

### Tier 3 — Differensiator-nivå

**4.11 Headless agentic-storefront**
Bygger på #752 (MCP). La eksterne AI-agenter ikke bare handle, men også gjøre rådgivning på vegne av kunden ("hva er best for tørr hud i Norge i mai?"). Trenger katalogsøk + politikk-veggen for hva agenten kan og ikke kan tilby.

**4.12 White-label admin for partnere**
Hvis matrixCORE skal selges som plattform til andre merker: gi partnerne sitt eget logo, sin egen URL, sin egen profil av brytere fra 3.4. Bygger direkte på multi-tenant-modellen og bryter-systemet.

**4.13 Reell experimentation-platform**
Som Statsig/LaunchDarkly, men innebygd. Når en operatør lager et `mode=rollout` på 10 %, log konvertering + AOV + churn på begge grupper og vis statistisk signifikans. Lar Ditt Produkt (og fremtidige kunder) ta data-drevne beslutninger uten ekstern verktøy-kostnad.

**4.14 Egen mobil-app for kunder (push, ordre-status, lojalitets-kort)**
Push har 10x høyere åpningsrate enn e-post. Bygges som tynt skall over eksisterende portal-API.

---

## Del 5 — Konkrete forbedringer av admin (uten å legge til ny funksjonalitet)

1. **Hjem-skjerm per rolle** — i dag ser alle samme MatrixCorePanel. Hver rolle (eier, kundeservice, lager, regnskap) bør ha sin egen "i dag-side" med kun de KPIer og handlinger som gjelder dem.
2. **Søk overalt** — ett globalt søk øverst (`/ for å åpne) som finner ordre, kunde, produkt, side, innstilling. Med 179 sider er navigasjon vår største friksjon.
3. **Kommando-palett** — som i Linear/Notion. `cmd+k` → "Pause abonnement #123", "Refunder ordre #456". Krever ingen ny backend.
4. **Bulk-handlinger overalt** — i lister bør det være avkrysningsbokser + "Gjør dette med alle". I dag er det meste enkeltrad-handlinger.
5. **Inline-redigering** — klikk på pris-feltet, endre, lagre. I stedet for "rediger" → modal → lagre.
6. **Stillehets-perioder** — la admin sette "ikke send fakturaer 24-26. desember" eller "ikke send win-back i ferieuker". Sparer kundeklager.
7. **Bedre mobilstøtte i admin** — eier ser ofte tall på mobilen. I dag er admin-tabellene utfordrende på smal skjerm.
8. **Varsel-sentralen rydder** — i dag er det fragmentert (drift-konsoll, varsler, alerts). Slå sammen til ett.
9. **Endrings-historikk på alt** — "hvem endret prisen sist" på hvert felt. Vi har allerede et audit-mønster, bruk det overalt.
10. **Embedded help-tekster** — ved hver innstilling, en lite spørsmålstegn med 1-setnings forklaring. Senker terskel for ikke-teknisk bruker (som er kjernebrukeren).

---

## Del 6 — Anbefalt rekkefølge (hvis du skal velge noe)

For å bygge på det vi nettopp har levert (#746-#753), foreslår jeg denne rekkefølgen:

| Steg | Hva | Hvorfor først |
|---|---|---|
| 1 | Funksjons-bryter 2.0 (Del 3) | Lavt-hengende frukt; rydder opp; gjør resten enklere å rulle ut. |
| 2 | Quiz-til-produkt (4.1) | Hjelper både konvertering og personalisering — føder Tier-2-features. |
| 3 | Forhåndsutfylt re-bestilling (4.3) | Liten, bygger på eksisterende infra. |
| 4 | Smart inbox-AI (4.5) | Bygger på #751 og #746, gir umiddelbar verdi for eieren. |
| 5 | Replenishment-prediksjon (4.7) | Gjør abo + retention bedre. |
| 6 | AR / virtuell prøving (4.2) | Klar differensiator for Ditt Produkt. |
| 7 | Hjemskjerm per rolle + global søk + kommando-palett (Del 5) | Rydder admin etter at bryter-systemet er på plass. |
| 8 | Reell experimentation-plattform (4.13) | Etter at vi har nok flagg-trafikk til å gjøre det målbart. |

---

## Del 7 — Hva jeg foreslår å lage som tasker nå

Når du sier "sett opp", kan jeg foreslå disse 4 prosjekt-taskene som første pulje:

- **A. Funksjons-bryter 2.0** — bygger Del 3 fra dette dokumentet.
- **B. Hjemskjerm per rolle + global søk + kommando-palett** — Del 5 punkt 1-3.
- **C. Quiz-til-produkt + lagring av svar** — 4.1.
- **D. Forhåndsutfylt re-bestilling fra e-post/SMS** — 4.3.

Si fra hva du synes, eller hvilke andre punkter du vil at jeg skal lage tasker for. Jeg er fortsatt i Build-modus, men for å lage prosjekt-tasker må vi være i Plan-modus.
