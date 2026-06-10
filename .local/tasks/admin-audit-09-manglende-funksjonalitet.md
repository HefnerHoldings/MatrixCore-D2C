# Bygg manglende kjernefunksjonalitet

## What & Why
Tre kritiske admin-funksjoner mangler helt eller har bare halvferdige UI-
elementer: bruker-invitasjons-flyt (knapp finnes i `TeamRoller`, men
ingen flow), e-post-mal-editor (maler kan listes men ikke redigeres
visuelt), og rabatt-kode-administrasjon (drawer er bygget men aldri
åpnet — `Rabatter` viser "(planlagt)" istedenfor tabell). Dette er ren
funksjonalitetsgjeld som hindrer at admin kan fullføre vanlige
operasjoner uten å gå via DB.

## Done looks like
**Bruker-invitasjon:**
- "+ Inviter medlem"-knappen i `TeamRoller` og `Innstillinger` åpner
  modal med e-post + rolle-felt
- Sender invitasjons-e-post via Resend med engangs-token (utløper 7 dager)
- Mottaker klikker lenke → registreringsside → konto opprettet med
  forhåndsbestemt rolle
- Pending invites vises i team-listen til de er akseptert

**E-post-mal-editor:**
- `MalBibliotek` har "Rediger"-knapp per mal som åpner editor
- Editor støtter HTML-redigering med live forhåndsvisning + variabel-
  innsetting ({{customer.name}}, {{order.total}})
- Maler lagres i `email_templates`-tabell og brukes av `EpostFlows`
  istedenfor hardkoda HTML

**Rabatt-kode-administrasjon:**
- `Rabatter` viser ekte tabell over rabatt-koder fra DB
- "Ny kode"-knapp åpner `RabattKodeDetaljDrawer`
- Drawer støtter: type (%/kr), verdi, gyldig fra/til, maks-bruk,
  begrensning per kunde, scope (alle/kategorier/produkter)
- Aktiver/deaktiver-toggle direkte i tabellen

## Out of scope
- Drag-and-drop visuell e-post-bygger (kun HTML + variabel-innsetting)
- Avansert rolle-rettighets-matrise (kun tre faste roller: admin,
  superadmin, viewer)
- Rabatt-koblinger til lojalitetsprogram (separat — i task #06)

## Steps
1. **Datamodell** — Drizzle-tabeller: `user_invites` (token, email,
   role, frontId, expiresAt, acceptedAt), `email_templates` (name,
   subject, htmlBody, variables[], frontId), `discount_codes` (code,
   type, value, validFrom, validTo, maxUses, usedCount, perCustomerLimit,
   scope, scopeIds[], active, frontId).
2. **Invitasjons-flyt** — POST `/api/admin/invites` (genererer token,
   sender e-post). GET `/api/auth/accept-invite/:token` (verifiser +
   redirect til registrering). Frontend: modal i `TeamRoller`.
3. **E-post-mal-editor** — CRUD-endepunkter `/api/admin/email-templates`.
   Frontend: ny side `EpostMalEditor.tsx` med Monaco-editor for HTML +
   iframe-preview + variabel-picker.
4. **Rabatt-kode-CRUD** — Endepunkter `/api/admin/discount-codes`.
   Bytt placeholder i `Rabatter.tsx` med `useQuery`-tabell. Wire opp
   `RabattKodeDetaljDrawer`.
5. **Kobl rabatt mot checkout** — Verifiser at eksisterende
   `/api/checkout/apply-discount` (hvis det finnes) støtter de nye
   feltene. Hvis ikke: bygg det.
6. **Aksept-test for hver flyt** — Manuell smoke-test: invitér en bruker,
   opprett en e-post-mal, opprett en rabatt-kode og bruk den i checkout.

## Relevant files
- `client/src/pages/admin/_shell/TeamRoller.tsx:102`
- `client/src/pages/admin/_shell/Innstillinger.tsx`
- `client/src/pages/admin/_shell/MalBibliotek.tsx`
- `client/src/pages/admin/_shell/EpostFlowBygger.tsx`
- `client/src/pages/admin/_shell/Rabatter.tsx`
- `client/src/pages/admin/_shell/RabattKodeDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/RabattSkaper.tsx`
- `shared/schema.ts`
- `server/storage.ts`
- `server/routes.ts`
- `server/replit_integrations/resend/`
