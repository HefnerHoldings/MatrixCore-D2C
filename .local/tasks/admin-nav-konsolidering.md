# Admin nav-konsolidering: 13 → 6 seksjoner

## What & Why
Admin-panelet har 13 sidebar-punkter fordelt på 4 grupper. Mange av disse er naturlige utvidelser av hverandre (Innhold + Produksjon, Ytelse + Analyse, Markedsføring + Kampanjer + Nyhetsbrev, Drift + Innstillinger). Resultatet er unødvendig navigasjonsstøy som tvinger brukeren til å hoppe mellom nærliggende seksjoner. Målet er å slå disse sammen til 6 toppnivå-punkter med sub-tabs per seksjon, uten å miste noen eksisterende funksjonalitet.

## Done looks like
Sidebaren viser 6 punkter i stedet for 13:
- **Dashboard** — uendret
- **Salg** — (var: Ordre) med sub-tabs: Oversikt, Ordreliste, Kunder, UTM, Svindel
- **Innhold** — med sub-tabs: Bibliotek, Kalender, Produksjon, SEO, Sider
- **Markedsføring** — med sub-tabs: Oversikt, Annonsestudio, Kampanjer, Nyhetsbrev, AB-Testing, Målgrupper
- **Analyse** — med sub-tabs: Trafikk, Innholdsytelse, Besøkere, Sporing, Anmeldelser
- **System** — med sub-tabs: Drift, Innstillinger, Brukere, Aktivitetslogg

Alle eksisterende components gjenbrukes uendret. Ingen backend-endringer. Alle eksisterende URL-ruter og `handleNavigate`-mappings beholdes eller forlenges.

## Out of scope
- Redesign av noen enkelt-seksjon (f.eks. ny DashboardTab eller nytt SEO-panel)
- Mobilmeny-logikk utover det som følger naturlig av nav-endringene
- Slette eller forenkle noen av de eksisterende komponentene

## Tasks

1. **Oppdater `ActiveTab`-type og `menuGroups` i `admin/index.tsx`** — Reduser `ActiveTab` til 6 verdier (`dashboard`, `salg`, `innhold`, `markedsforing`, `analyse`, `system`). Bytt ut de 13 sidebar-elementene med 6. Oppdater `handleNavigate`-mappingen slik at alle eksisterende navigasjons-aliaser (ordre, kunder, svindel, utm, produksjon, seo, ytelse, ytelse, besokere, sporing, avansert, anmeldelser, drift, innstillinger, brukere, osv.) fortsatt rutes korrekt til riktig ny seksjon + subseksjon.

2. **Bygg ny `SalgTab`** — Wrapper rundt eksisterende `OrdreTab` som eksponerer sub-tabs: Oversikt, Ordreliste, Kunder, UTM & Attribusjon, Svindel. Bruker `SubNav` og videresender `initialSection` fra parent.

3. **Bygg ny `InnholdSeksjon`** — Kombinerer `InnholdTab` (Bibliotek/Kalender/Sider), `ContentWorkspace` (Produksjon) og `SEOAuditTab` (SEO) under én sub-nav. Sub-tabs: Bibliotek, Kalender, Produksjon, SEO, Sider. Innhold-relatert routing (articles, calendar, pages, pipeline, generate, seo) peker hit.

4. **Bygg ny `MarkedsforingSeksjon`** — Kombinerer `MarketingTab` (Oversikt), `KampanjerTab` (Kampanjer + Annonsestudio + AB-Testing + Målgrupper) og `NewsletterTab` (Nyhetsbrev) under én sub-nav. Sub-tabs: Oversikt, Kampanjer, Annonsestudio, AB-Testing, Målgrupper, Nyhetsbrev. Eksisterende expanded-views i KampanjerTab beholdes internt.

5. **Bygg ny `AnalyseSeksjon`** — Kombinerer `AnalyseTab` (Trafikk + Besøkere + Sporing), `InnholdsytelseTab` (Innholdsytelse) og `ReviewsTab` (Anmeldelser) under én sub-nav. Sub-tabs: Trafikk, Innholdsytelse, Besøkere, Sporing, Anmeldelser.

6. **Bygg ny `SystemSeksjon`** — Kombinerer `DriftTab` (Drift) og `InnstillingerTab` (Innstillinger med sine sub-tabs) under én sub-nav. Sub-tabs: Drift, Innstillinger. Innstillinger-tabens egne under-seksjoner (Media, Redirects, Integrasjoner, Brukere, Aktivitetslogg) beholdes internt slik de er i dag.

7. **Oppdater URL-ruter og `VALID_TABS` i `App.tsx`** — Legg til nye ruter (`/admin/salg`, `/admin/system`) og behold gamle som aliaser der de brukes direkte (f.eks. `/admin/ordre` → redirect eller mapping til `salg`). Oppdater `App.tsx` sin liste over admin-ruter.

## Relevant files
- `client/src/pages/admin/index.tsx`
- `client/src/App.tsx`
- `client/src/components/admin/OrdreTab.tsx`
- `client/src/components/admin/InnholdTab.tsx`
- `client/src/components/admin/ContentWorkspace.tsx`
- `client/src/components/admin/SEOAuditTab.tsx`
- `client/src/components/admin/MarketingTab.tsx`
- `client/src/components/admin/KampanjerTab.tsx`
- `client/src/components/admin/NewsletterTab.tsx`
- `client/src/components/admin/AnalyseTab.tsx`
- `client/src/components/admin/InnholdsytelseTab.tsx`
- `client/src/components/admin/ReviewsTab.tsx`
- `client/src/components/admin/DriftTab.tsx`
- `client/src/components/admin/InnstillingerTab.tsx`
- `client/src/components/admin/shared/SubNav.tsx`
