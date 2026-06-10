# Rydd opp MatrixCore-sidemeny (40 → ~12 valg)

## What & Why
MatrixCore-huben (Start) har vokst til 40+ menyvalg fordelt på 8 seksjoner, mange av dem er nær-duplikater eller dyptliggende verktøy som ikke trenger fast plass i sidemenyen. Vi konsoliderer relaterte sider til én side med faner, og flytter rene drift-verktøy til en hurtigtilgang/popup. Mål: gjøre menyen til et arbeidsverktøy igjen, ikke en ordbok.

## Done looks like
- MatrixCore-sidemenyen viser ~12 menyvalg fordelt på 4–5 seksjoner i stedet for 40+ på 8.
- Brukeren ser én "Automatisering"-side med 3 faner (Automatiseringer / Bygger / Workflows) i stedet for 3 sidemeny-valg.
- Brukeren ser én "AI-senter"-side med faner (Assistent / Stemme / Policies / Prompts / MCP / Annonse-DNA) i stedet for 6 sidemeny-valg.
- Brukeren ser én "Rapporter"-side med kategorier (Bygger / Regnskap / Natt / Inntekts-prognose) i stedet for 4 sidemeny-valg.
- Brukeren ser én "Org-innstillinger"-side med faner (Profil / Domener / SSO/MFA / Team / Faktura) i stedet for 5 sidemeny-valg.
- Drift-verktøy (Cache, Backup, Jobber, Feature flags, Status, Audit, Tilgangs-logg, Butikk-importer, Innboks-makroer, Kunnskapsbase) er tilgjengelig fra en "Drift-meny" / hurtigtilgang (Cmd+K eller knapp i topplinje), ikke som faste menyvalg.
- Alle eksisterende ruter fungerer fortsatt (redirect fra gamle ruter til nye fane-ruter), så bokmerker og lenker brytes ikke.
- "Multi-Front"-seksjonen: "Funksjoner per front" + "Funksjoner (alle)" er én side med toggle.

## Out of scope
- Endringer i selve innholdet/funksjonaliteten på sidene som slås sammen — kun navigasjon og innpakning.
- Rydde i andre huber (Nettbutikk, Innhold, Marked, Koblinger) — egne oppgaver.
- Re-design av topplinje, breadcrumbs eller overordnet shell-layout.
- Slette gamle `/admin/p/*` legacy-ruter — bare fjerne dem fra sidemenyen og evt. redirecte.

## Steps
1. **Bygg fane-wrapper-komponent** — en gjenbrukbar komponent som tar en liste av faner (label + route + komponent) og rendrer dem som tabs i én side med deep-linkbar URL.
2. **Konsolider Automatisering** — slå sammen "Automatiseringer", "Automatiserings-bygger" og "Workflows" til én side med 3 faner. Behold gamle ruter som redirects.
3. **Konsolider AI-senter** — samle "AI-assistent", "AI-policies", "AI-prompts", "AI-stemme", "Annonse-DNA", "MCP-klienter" til én side med faner.
4. **Konsolider Rapporter** — samle "Rapport-bygger", "Regnskaps-rapporter", "Natt-rapporter", "Inntekts-prognose" til én side med kategori-tabs.
5. **Konsolider Org-innstillinger** — samle "Org-profil", "Domener & lokaler", "SSO & MFA", "Team & roller", "Faktura & abonnement" til én side med faner. Sikkerhets-seksjonen (Audit, GDPR, AI-policies som ikke flyttet til AI-senter) blir egen fane her eller egen seksjon.
6. **Konsolider Multi-Front** — slå "Funksjoner per front" + "Funksjoner (alle)" til én side med scope-toggle. La "Setup-wizard", "Fronter", "Temaer", "Designer-Oversikt", "Storefront-deploy", "Design-slot-innhold" stå igjen som egne valg (de er distinkte arbeidsflater).
7. **Bygg drift-meny / hurtigtilgang** — flytt Cache-statistikk, Backup, Jobber, Feature flags, Status & hendelser, Audit-logg, Tilgangs-logg, Butikk-importer, Innboks-makroer, Kunnskapsbase, GDPR-saker ut av sidemenyen og inn i en knapp/popup i topplinje (eller utvid eksisterende global-søk til kommandopalett som lister disse).
8. **Oppdater nav-config** — fjern de flyttede/konsoliderte valgene fra sidemeny-konfig, la kun de ~12 toppvalgene stå.
9. **Verifiser** — alle eksisterende lenker (inkludert dypelenker brukt i e-post-maler, varsler, dashboard-widgets) fungerer fortsatt enten direkte eller via redirect.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/navBridge.ts`
- `client/src/pages/admin/_shell/`
