# Full DNS-administrasjon fra MatrixCORE

## What & Why
I dag har vi en kobling per leverandør (Domeneshop/Cloudflare/GoDaddy) og front-wizarden kan kjøre en idempotent `apply-dns` for de records den selv trenger. Det vi mangler er en skikkelig DNS-administrasjons-side der admin kan se, legge til, endre og slette enhver DNS-post på et domene — og en ett-klikks «sett opp DNS for denne fronten»-knapp som genererer de riktige A/CNAME-, TXT-verifikasjons- og e-post-records (SPF/DKIM/DMARC) i én operasjon. Mål: admin skal kunne styre alt av domener og DNS for nettbutikkene/sidene vi publiserer uten å logge inn hos leverandøren.

## Done looks like
- Fra «Domeneleverandører» kan admin klikke på et domene og se en liste over alle DNS-records (host, type, data, TTL, prioritet) hos leverandøren, med leverandør-tag (Domeneshop/Cloudflare/GoDaddy).
- Admin kan legge til en ny record, redigere en eksisterende, eller slette en — endringene speiles umiddelbart hos leverandøren og listen oppdateres.
- Sletting krever bekreftelse og varsler tydelig hvis recorden ser ut til å være knyttet til en eksisterende front (samme host som en aktiv `fronts.domain` eller `host_aliases`).
- På hver front i admin finnes en «Sett opp DNS automatisk»-knapp som velger riktig kobling, foreslår nødvendige records (A/CNAME for storefronten, TXT-verifikasjon hvis kreves, og valgfritt SPF/DKIM/DMARC for sending-domene via Resend), viser en diff («opprettes/oppdateres/uendret») og kjører dem som én idempotent operasjon.
- Hele flyten respekterer tenant-scoping (kun egne koblinger), og superadmin kan jobbe på tvers som i dag.
- Feil fra leverandøren vises lesbart i UI (eks. «Domeneshop håndterer ikke DNS for dette domenet — aktiver DNS hos Domeneshop først»).
- Alle endringer (create/update/delete + auto-oppsett) logges i en enkel audit-tabell (hvem, når, hvilken record, hvilken leverandør, hvilket resultat) som vises nederst på domene-siden.

## Out of scope
- Kjøp/registrering av nye domener via Domeneshop API (egen oppgave senere).
- Automatisk fornyelse, overføring mellom leverandører, eller WHOIS-endringer.
- Endringer i den eksisterende partner-subdomene-provisjoneringen (`dns-provisioner.ts` for `*.partner.matrixcore.no`) — den fortsetter uendret med Cloudflare/Vercel via env. Migrering til det nye leverandør-systemet er egen oppgave.
- DNSSEC-styring.

## Steps
1. **Adapter-utvidelse**: Utvid `DomainProviderAdapter`-kontrakten med `listDnsRecords(zoneId|fqdn, creds)`, `createDnsRecord`, `updateDnsRecord` og `deleteDnsRecord`. Implementer for alle tre adaptere (Domeneshop først — bruk eksisterende `call()`-helper og DELETE/PUT/POST-endepunktene fra `api.domeneshop.no/v0`). Cloudflare/GoDaddy får tilsvarende — returner standardisert `DnsRecord`-form.

2. **Admin-API**: Legg til endepunkter under `/api/admin/domain-providers/connections/:id/`:
   - `GET /domains/:zoneRef/records` — list alle records på en sone.
   - `POST /domains/:zoneRef/records` — opprett én record.
   - `PUT /domains/:zoneRef/records/:recordId` — oppdater.
   - `DELETE /domains/:zoneRef/records/:recordId` — slett.
   - `POST /fronts/:frontId/auto-dns/preview` og `/auto-dns/apply` — beregn ønskede records for en front (storefront-mål + ev. e-post-records hvis brand sender e-post via Resend), vis diff, og kjør via valgt kobling.
   
   Tenant-scoping og auth-mønster identisk med eksisterende ruter.

3. **Audit-tabell**: Ny tabell `domain_dns_audit_log` i `shared/schema/domain-providers.ts` (tenantId, connectionId, zone, host, type, data før/etter, action `created|updated|deleted|unchanged`, actorUserId, providerResponseSummary, createdAt). Skriv en rad fra hver write-operasjon i admin-API-et. Indeks på `(tenantId, createdAt desc)`.

4. **DNS-administrasjons-side (UI)**: Utvid `Domeneleverandorer.tsx` (eller egen `DomenerOgDns.tsx` under samme nav-noden) til å vise per kobling: liste over domener, og når et domene velges — full records-tabell med inline rediger/slett og «Legg til record»-modal. Marker tydelig hvis en host kolliderer med en eksisterende `fronts.domain`/`host_aliases`. Vis audit-log nederst.

5. **Ett-klikks auto-oppsett i front-wizarden**: I `FrontProvisioningWizard.tsx`, der `apply-dns` allerede kjøres, legg til «Foreslå alle nødvendige records»-knapp som kaller `auto-dns/preview` og viser en sjekkbar diff før admin trykker «Kjør». Inkluder valgfri seksjon for e-post-records (SPF/DKIM/DMARC) når fronten har sending-domene konfigurert mot Resend — hent DKIM-verdier fra eksisterende Resend-integrasjon.

6. **Tester**: Enhetstester for adapter-CRUD (mock `fetch` likt som `dns-provisioner.test.ts`), route-tester for tenant-scoping og audit-logging, og en integration-style test for auto-dns-preview som verifiserer at riktige records foreslås for en typisk front.

## Relevant files
- `shared/schema/domain-providers.ts`
- `server/services/domain-providers/types.ts`
- `server/services/domain-providers/domeneshop-adapter.ts`
- `server/services/domain-providers/cloudflare-adapter.ts`
- `server/services/domain-providers/godaddy-adapter.ts`
- `server/services/domain-providers/registry.ts`
- `server/services/domeneshop.ts`
- `server/routes/admin-domain-providers.ts`
- `server/routes/admin-domeneshop.ts`
- `server/routes.ts:47-48,1552-1553`
- `client/src/pages/admin/_shell/Domeneleverandorer.tsx`
- `client/src/pages/admin/_shell/FrontProvisioningWizard.tsx:1130-1260`
- `server/services/dns-provisioner.ts`
- `shared/schema/fronts.ts`
- `docs/architecture/16-new-front-runbook.md`
