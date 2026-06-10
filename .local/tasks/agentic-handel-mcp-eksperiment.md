# Agentic-handel: la ChatGPT/Copilot handle direkte via MCP-eksperiment

## What & Why
Shopify lanserte i april 2026 "Agentic Plan" — merkevarer kan eksistere kun i ChatGPT/Gemini/Copilot uten egen nettside. Universal Commerce Protocol blir kanal-standard. Tidlig posisjon her gir reell konkurranse-fordel.

Vi har allerede `engine-api` med `/v1/check`, `/v1/feedback`, `/v1/tenant/me` — grunnlaget for tenant-isolert ekstern API finnes. Dette er et eksperiment, ikke en strategisk hovedkanal — men billig å sette opp og potensielt verdifullt å være tidlig på.

## Done looks like
- Én utvalgt front i matrixCORE eksponerer produktkatalog, lager-status og kasse-funksjon mot en MCP-endepunkt (Model Context Protocol).
- En ChatGPT-bruker kan via egen MCP-koblet klient: søke i katalogen, få produkt-detaljer, legge til i kurv, fullføre kjøp (med wallet-betaling — Vipps/Apple Pay/Stripe Express).
- Tenant-isolasjon er hard: hver tilkoblet AI-klient har sin egen API-nøkkel og kan kun se / handle innen sin front.
- Logging: hver MCP-handling loggføres med klient-id, handling, parameter, resultat — gjør det mulig å se hva eksterne agenter faktisk gjør.
- Dokumentasjon: en kort "slik kobler du ChatGPT til [front]"-side i admin.

## Out of scope
- Bygge vår egen AI-klient — vi eksponerer bare protokollen.
- Multi-tenant agentic-fakturering (kommer hvis eksperimentet lykkes).
- Vipps-recurring via agent — spar til etter Vipps→Kustom-migrasjon.

## Steps
1. **MCP-server-skall** — Implementer Model Context Protocol-server (HTTP-basert) som eksponerer "verktøy": søk-katalog, hent-produkt, legg-i-kurv, hent-kurv, fullfør-kjøp.
2. **Tenant-autentisering** — API-nøkkel per ekstern klient, samme isolasjons-mønster som engine-API-et bruker i dag.
3. **Kobling mot eksisterende katalog og kasse** — MCP-verktøy-handlerne kaller eksisterende interne tjenester, returnerer i MCP-format.
4. **Express-betaling i agent-flyt** — Fullfør-kjøp returnerer en betalings-URL kunden åpner i mobil for å autentisere via Vipps/Apple Pay. Ingen kort-input i selve agent-samtalen.
5. **Audit + dokumentasjon** — Logg-side i admin som viser ekstern agent-aktivitet. Kort "kom i gang"-guide.

## Relevant files
- `server/routes/engine-api.ts` (mønster for tenant-isolert API)
- `server/routes/checkout.ts`
- `server/routes/customer-portal.ts`
- `shared/schema/` (vurder ny tabell for MCP-API-nøkler hvis ikke gjenbrukbar fra engine-api)
