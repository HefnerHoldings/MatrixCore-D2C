# Konsolider admin til 6 seksjoner

## What & Why
Admin-sidebaren har i dag 10 toppnivå-seksjoner med betydelig overlapp og inkonsistent navngivning. Brukerne må ofte gjette hvor en funksjon ligger ("Analyse", "Ytelsesanalyse" eller "Intelligence"?), og duplikate oppføringer som URL Builder finnes tre steder. Konsolider til 6 logiske seksjoner uten å fjerne funksjonalitet — alle eksisterende komponenter beholdes, men grupperes om og får visuelle skillelinjer i undermenyene.

## Done looks like
- Admin-sidebaren viser 6 toppnivå-seksjoner: Dashboard, Salg, Innhold, Markedsføring, Innsikt, System
- Hver seksjon har visuelle gruppe-headere i undermenyen (f.eks. Markedsføring: "Kampanjer · Kreativ · Partnere & Annonser")
- URL Builder finnes kun ett sted (System → Verktøy)
- "Autopilot Review" og "Anmeldelser" er flyttet til Innhold
- "Ytelsesanalyse" og "Analyse" er slått sammen til "Innsikt" med grupperte underseksjoner
- "Kreativ Intelligens" og "Ads & Partners" er slått inn under Markedsføring
- "Autopilot" er slått inn under Innhold som gruppe
- Alle gamle URL-aliaser fortsatt fungerer (`/admin/autopilot`, `/admin/ytelsesanalyse` osv. ruter til riktig ny plassering)
- `Cmd+K`-søket viser alle subsections, ikke bare innhold
- Begreper-fanen og BegreperTab fortsatt tilgjengelig under System

## Out of scope
- Endring av komponenter inni hver seksjon (kun reorganisering av navigasjon og gruppering)
- Sletting av noen eksisterende funksjonalitet
- Ny funksjonalitet utover navigasjons-restrukturering
- Endringer i routing-logikk for dypere ruter (artikkel/kampanje-detaljsider)

## Steps
1. **Definer ny gruppestruktur i sidebar** — Innfør gruppe-headers som visuelt skillemerke i SECTION_SUB_ITEMS, organiser undermenyen for hver av de 6 seksjonene. Bevar alle eksisterende SubItem-oppføringer.
2. **Oppdater ActiveTab-typen og navigasjonsmappinger** — Reduser ActiveTab til de 6 seksjonene, oppdater legacyMap i resolveInitialTab, resolveSubSection, og handleNavigate slik at alle gamle aliaser fortsatt ruter riktig.
3. **Re-grupper komponenter under nye seksjoner** — InnholdSeksjon utvides til å rute til AutopilotSeksjon-faner og Anmeldelser. MarkedsforingSeksjon utvides til å rute til KreativIntelligensTab, AdsPartnersSeksjon og PerformanceAnalyticsTab. Ny "Innsikt"-seksjon ruter til AnalyseSeksjon-faner.
4. **Konsolider URL Builder** — Fjern duplikater fra Markedsføring og Kreativ Intelligens-undermenyer. Behold AdminUrlBuilder-komponenten på ett sted (System → Verktøy) med dyplenker fra konteksten der det trengs.
5. **Utvid GlobalSearch (Cmd+K)** — Indekser alle subsections på tvers av de 6 seksjonene slik at brukere kan hoppe rett til hvilken som helst undermeny.
6. **Oppdater dokumentasjon** — Oppdater `docs/admin/00-oversikt.md` og `docs/admin/01-begreper.md` slik at de reflekterer den nye 6-seksjons-strukturen.

## Relevant files
- `client/src/pages/admin/index.tsx:109-565`
- `client/src/components/admin/SystemSeksjon.tsx`
- `client/src/components/admin/InnholdSeksjon.tsx`
- `client/src/components/admin/MarkedsforingSeksjon.tsx`
- `client/src/components/admin/AnalyseSeksjon.tsx`
- `client/src/components/admin/AutopilotSeksjon.tsx`
- `client/src/components/admin/AdsPartnersSeksjon.tsx`
- `client/src/components/admin/KreativIntelligensTab.tsx`
- `client/src/components/admin/PerformanceAnalyticsTab.tsx`
- `client/src/components/admin/AdminUrlBuilder.tsx`
- `client/src/components/admin/GlobalSearch.tsx`
- `client/src/App.tsx`
- `docs/admin/00-oversikt.md`
- `docs/admin/01-begreper.md`
