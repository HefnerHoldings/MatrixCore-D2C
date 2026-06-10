# Ordre-arkitektur T3: E-post-spor + angrerett

## What & Why
Bygger ut e-post-livssyklusen rundt en ordre og håndterer angrerett-flyten i tråd med Forbrukertilsynets krav. Dette er fase 5. Bygger på faktura/3PL fra T2 — sendings-bekreftelser sendes når 3PL melder shipped, faktura-PDF vedlegges automatisk når deliveryMethod=email.

Eksisterende e-post-infrastruktur (`server/email.ts`, `server/email-templates-defaults.ts`, `server/routes/email-templates.ts`, `server/routes/customer-portal.ts`) gjenbrukes — vi utvider, bygger ikke fra null.

## Done looks like
- Hver ordre-hendelse (opprettet, sendt, levert, faktura forfalt, angrerett påberopt, refundert) trigger riktig e-post fra mal-bibliotek
- E-poster bruker per-front avsender-profil (navn, fra-adresse, branding, footer)
- Sendings-bekreftelse inkluderer tracking-lenke + angrerettskjema-PDF (versjonert via `terms_versions`) + faktura-PDF når deliveryMethod=email
- `email_outbox` logger hver utsending med messageId fra Resend, status, recipient, malreferanse
- `customer_documents` lagrer hver PDF som er sendt til kunden, slik at Kunde-360 (T6) kan vise full dokument-historikk
- Kunde kan via kundeportal (`server/routes/customer-portal.ts` finnes) påberope seg angrerett — oppretter `withdrawal_requests`-rad og trigger bekreftelses-e-post
- Withdrawal-deadline (`orders.withdrawalDeadline = deliveredAt + 14 dager`, settes av tracking-poller i T2) vises som nedteller i kundeportalen
- Returbehandling-side i admin (Returbehandling.tsx finnes) viser åpne angrerett-saker

## Out of scope
- Påminnelses- og inkassovarsel-utsendinger (T6)
- Bok-import-matching (T6)
- Refusjonsbehandling via PSP (T5/T8 — sender bare bekreftelses-e-post her)
- Identitets-graf, SMS-verifisering (T4)
- Mal-redigerings-UI (eksisterer allerede via `EpostFlows.tsx` og `MalBibliotek.tsx` — vi legger bare til nye standardmaler)

## Steps
1. **Dokumentasjon før bygging** — Skriv `docs/architecture/03b-email-and-withdrawal.md` med oversikt over alle e-post-triggere, mal-arv (system → front-overstyring → språk-overstyring), `email_outbox`-skjema, withdrawal-flyt, og lov-referanser (Angrerettloven §20, dokumentasjonskrav).
2. **Datamodell** — `email_outbox` (recipient, templateId, kind, subject, body, status, messageId, relatedOrderId, sentAt, bouncedAt), `customer_documents` (kind, pdfUrl, emailMessageId, sentAt, recipientEmail, relatedOrderId/customerId), `withdrawal_requests` (orderId, requestedAt, reason, refundedAt, refundAmount, status). Alle tre med frontId.
3. **Mal-system med per-front-overstyring** — Utvid eksisterende mal-bibliotek så hver mal har globalt default + per-front-versjon. Mal velges via prioritet front → system. Variabel-substitusjon: `{{customer.firstName}}`, `{{order.id}}`, `{{invoice.kid}}`, `{{tracking.url}}`, etc.
4. **Standardmaler (Bokmål, ingen sjargong)** — Opprett: ordrebekreftelse, sendings-bekreftelse (med tracking + angrerett + faktura-vedlegg), faktura-utstedt (når deliveryMethod=email og ikke vedlegges sending), angrerett-bekreftelse, refusjon-kvittering. Hver mal har preview i admin.
5. **`EmailDispatcher.send()`-tjeneste** — Sentral inngang for all e-post. Tar `{ kind, orderId/customerId, frontId, attachments }`, slår opp mal, render, sender via Resend, skriver til `email_outbox`, lagrer attachments som `customer_documents`. Idempotent på `(orderId, kind)` for å unngå dupliserte utsendinger.
6. **Hooks fra T2** — `markShipped`-tjenesten i T2 kaller `EmailDispatcher.send({kind: 'shipping_confirmation', ...})` med tracking + angrerett-PDF + ev. faktura-PDF som vedlegg. `issueInvoice` kaller `EmailDispatcher.send({kind: 'invoice_issued', ...})` når deliveryMethod=email.
6b. **Engine-aware utsending (woo/hybrid-modus)** — `EmailDispatcher` sjekker `order.engine` og `system_settings.orderMode` før utsending. I woo-only og hybrid: Woo sender selv ordrebekreftelse, sendings-bekreftelse, faktura og betalings-bekreftelse — vi MÅ skip disse for å unngå duplikate e-poster til kunden. Per mal-type kan admin overstyre: "Send alltid", "Send aldri", "Send kun hvis Woo er av". Påminnelser og inkassovarsler sendes alltid fra oss (Woo håndterer ikke disse).
7. **Angrerettskjema-generator** — PDF-generator som tar ordre + valgt `terms_version` (kind='withdrawal') og produserer Forbrukertilsynets standardiserte skjema med ferdig utfylt kjøpsinfo og frist. Lagrer som `customer_documents` med kind=withdrawal_form.
8. **Withdrawal-endepunkter** — `POST /api/portal/withdrawals` (kunde påberoper, oppretter `withdrawal_request`, sender bekreftelse), `GET /api/portal/withdrawals/:id` (status + frist-nedteller). I admin: `PATCH /api/admin/withdrawals/:id` (godkjenn/avvis, sett refundedAt + refundAmount, trigger refusjon-kvittering).
9. **Withdrawal-deadline UI** — I kundeportalen: vis nedteller på hver ordre når status=delivered og withdrawalDeadline > now. I admin: returbehandling-side (Returbehandling.tsx finnes — utvides).
9b. **Kundeportal — ordre-status og sporing** — Utvid kundeportal-rute (eksisterer på `server/routes/customer-portal.ts`) med ordre-detalj-side som viser: status-tidslinje (opprettet, betalt, sendt, levert), tracking-nummer + lenke til fraktselskap, leveringsadresse, ordre-linjer, vedlagte dokumenter (lenker fra `customer_documents`), withdrawal-status hvis aktivert. Henter fra eksisterende ordre + `shipments` + `customer_documents`-tabeller.
10. **E-post-status-tracking** — Resend webhook-håndtering for delivered/bounced/complained — oppdaterer `email_outbox.status`. Gir grunnlag for å vise leveringsbevis i Kunde-360 (T6).
11. **Webhook-bouncedeteksjon** — Hvis ordrebekreftelse bouncer, flagg ordre i `nettbutikk/svindel` for sjekk (kunde oppga falsk e-post — sterk svindel-indikator).
12. **Dokumentasjons-oppdatering ved ferdig** — Oppdater `03b-email-and-withdrawal.md` med faktiske endepunkt-signaturer, mal-katalog, eksempel-payloads, webhook-håndtering, og hvordan en utvikler legger til ny mal eller ny per-front-overstyring uten å brekke eksisterende.

## Architectural constraints
- **Per-front avsender**: alle e-poster må sendes med riktig avsender-profil basert på `order.frontId`. Aldri hardkodet "matrixCORE".
- **Idempotens**: `EmailDispatcher.send` må være safe å kalle igjen — duplikater unngås via unik `(orderId, kind)`-constraint i `email_outbox`.
- **Vilkårsversjonering**: angrerettskjema må alltid referere til `terms_versions`-rad som var aktiv på ordre-tidspunkt — ikke siste versjon.
- **Bouncedeteksjon = svindel-signal**: koble til `fraud-engine.ts` slik at bouncede ordrebekreftelser bidrar til fraudScore.
- **Hub-plassering**: e-post-maler under `marked/mal` (eksisterer). Returbehandling under `nettbutikk/rma` (eksisterer som Returbehandling.tsx).

## Relevant files
- `server/email.ts`
- `server/email-templates-defaults.ts`
- `server/routes/email-templates.ts`
- `server/routes/customer-portal.ts`
- `server/fraud-engine.ts`
- `shared/schema/orders.ts`
- `shared/schema/system.ts`
- `client/src/pages/admin/_shell/Returbehandling.tsx`
- `client/src/pages/admin/_shell/EpostFlows.tsx`
- `client/src/pages/admin/_shell/MalBibliotek.tsx`
- `client/src/pages/admin/_shell/EpostForhaandsvisningModal.tsx`
