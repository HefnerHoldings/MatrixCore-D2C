# E-post-spor + angrerett

Task #224 (T3). Bygger ut e-post-livssyklusen rundt en ordre og håndterer
angrerett-flyten i tråd med Forbrukertilsynets krav. Bygger på
`06-email-pipeline.md` (T1-fundamentet i `email_outbox`) og T2-flyten i
`04-invoice-lifecycle.md` / `05-3pl-integration.md`.

## Lov-grunnlag

- **Angrerettloven §20** — næringsdrivende skal opplyse om angrerett og
  vedlegge standardisert angrerettskjema når avtale inngås. Skjemaet skal
  være tilgjengelig som varig medium (PDF i e-post oppfyller kravet).
- **Angrerettloven §21** — angrefristen er 14 dager fra varen er mottatt
  (ved kjøp av varer). Vi setter `orders.withdrawalDeadline = deliveredAt
  + 14 dager` ved tracking-event `delivered` (T2-poller).
- **Angrerettloven §25** — kunden bærer returkostnaden hvis det er opplyst
  om dette på forhånd; vi gjør dette eksplisitt i angrerettskjemaet.
- **Forbrukertilsynets standardiserte angrerettskjema** — skjemaets ord-
  lyd og felter er fastlagt. Vi gjenbruker den ved å snapshotte aktiv
  `terms_versions`-rad (`kind='withdrawal'`) ved ordre-tidspunkt.
- **Personopplysningsloven** — `email_outbox` lagrer full body. Retention
  styres av samme rutine som `customer_documents` (per default 5 år, kan
  overstyres per front).

## Datamodell

Tre nye tabeller i `shared/schema/billing.ts` (`email_outbox` ble lagt
til allerede i T1 i `shared/schema/fronts.ts` og utvides her med felt for
T3-bruk):

### `email_outbox` — utvidelser
T1-skjemaet ga oss `frontId`, `emailSenderProfileId`, `toEmail`,
`subject`, `bodyHtml`, `status`, `templateKey`, `metadata`. T3 legger til:

| Felt | Type | Forklaring |
| --- | --- | --- |
| `kind` | text | Mal-type (alias for `templateKey`, men brukes som primær id i dispatcher-API). |
| `relatedOrderId` | uuid | FK til ordre. Brukes med `kind` for idempotens. |
| `relatedCustomerId` | uuid | Om epost ikke knyttet til en ordre. |
| `messageId` | text | Resend-side message-id (returneres ved send). |
| `bouncedAt` | timestamp | Settes av Resend-webhook ved bounce. |
| `complainedAt` | timestamp | Settes av Resend-webhook ved klage. |
| `deliveredAt` | timestamp | Settes av Resend-webhook ved levering. |
| `attachmentRefs` | text[] | IDer i `customer_documents` som lå som vedlegg. |

`UNIQUE INDEX email_outbox_order_kind_uq ON (related_order_id, kind)
WHERE related_order_id IS NOT NULL` — dette er idempotens-nøkkelen.
`EmailDispatcher.send({ kind, orderId })` blokkeres mot duplikat ved
denne constrainten; tjenesten fanger feilen og returnerer eksisterende
rad.

### `customer_documents`
Hver PDF eller dokument-asset som er sendt til kunden. Brukes av Kunde-
360 (T6) til å vise full historikk.

| Felt | Type | Forklaring |
| --- | --- | --- |
| `id` | uuid | PK |
| `frontId` | uuid | front |
| `customerId` | uuid | nullable (kun ved customer-bound dokument) |
| `relatedOrderId` | uuid | nullable |
| `kind` | text | `invoice` / `withdrawal_form` / `credit_note` / `shipping_label` / `other` |
| `pdfPath` | text | Object-storage-path (privat) |
| `pdfHash` | text | sha256 |
| `byteLength` | int | størrelse |
| `recipientEmail` | text | hvem den faktisk ble sendt til |
| `emailMessageId` | text | kobler til `email_outbox.messageId` |
| `sentAt` | timestamp | når den ble sendt |
| `metadata` | jsonb | f.eks. `invoiceNumber`, `withdrawalDeadline` |
| `createdAt` | timestamp | |

Indekser: `customerId`, `relatedOrderId`, `kind`, `frontId`.

### `withdrawal_requests`
Angrerett-saker. Én rad per ordre-linje-bunt kunden påberoper.

| Felt | Type | Forklaring |
| --- | --- | --- |
| `id` | uuid | PK |
| `orderId` | uuid | FK orders |
| `frontId` | uuid | front |
| `customerId` | uuid | hvem som meldte |
| `requestedAt` | timestamp | når kunden trykte |
| `reason` | text | fritekst (frivillig per loven) |
| `status` | text | `pending` / `approved` / `rejected` / `refunded` |
| `refundedAt` | timestamp | satt når admin markerer refundert |
| `refundAmount` | int | refundert beløp i øre |
| `refundReference` | text | PSP-referanse fra T5/T8 (bare lagring her) |
| `adminNote` | text | intern notat |
| `termsVersionId` | uuid | hvilken versjon av angrerett-vilkårene som var aktiv |
| `withdrawalFormDocumentId` | uuid | FK `customer_documents` (snapshottet skjema) |

Indekser: `orderId`, `frontId`, `status`, `customerId`.

### `email_template_overrides`
Per-front-overstyring av en mal. Mal velges via prioritet:
**front-overstyring → språk-overstyring → system-default**.

| Felt | Type | Forklaring |
| --- | --- | --- |
| `id` | uuid | |
| `frontId` | uuid | FK fronts (krever ikke null — alltid satt) |
| `templateType` | text | matcher `email_templates.type` (`order_confirmation` osv.) |
| `subject` | text | overstyring av subject |
| `htmlContent` | text | overstyring av body |
| `language` | text | `nb-NO` (default) — fremtidig multi-språk |
| `engineMode` | text | `always` / `never` / `if_woo_off` — engine-aware-policy |
| `isActive` | bool | |

Unik på `(frontId, templateType, language)`.

## Mal-arv

Lese-rekkefølge for `EmailDispatcher.resolveTemplate(kind, frontId)`:

1. `email_template_overrides` med (`frontId`, `templateType=kind`,
   `language=nb-NO`, `isActive=true`) → bruk subject + html herfra.
2. `email_templates` med (`type=kind`, `isActive=true`) → bruk admin-
   redigert global versjon.
3. `DEFAULT_TEMPLATES` i `email-templates-defaults.ts` → fallback til
   kompilert default.

`isActive=false` på et hvilket som helst nivå over default = "send ikke
denne malen for denne fronten" (admin har eksplisitt slått av).

## Engine-aware utsending

`order.engine` + `system_settings.platform_mode` + per-mal `engineMode`
på override-raden styrer om vi sender:

| `engineMode` | Atferd |
| --- | --- |
| `always` (default) | Vi sender uansett. Brukes for maler Woo ikke håndterer (angrerett-bekreftelse, refusjon-kvittering, påminnelser). |
| `never` | Vi sender aldri. Brukes for maler kunden får dobbelt fra Woo (typisk i woo_only-modus). |
| `if_woo_off` | Vi sender kun hvis ordren har `engine='internal'`. I woo og hybrid hopper vi over fordi Woo selv sender. |

Innebygd default for de fem nye T3-malene:

| Kind | Innebygd default |
| --- | --- |
| `order_confirmation` | `if_woo_off` |
| `shipping_confirmation` | `if_woo_off` |
| `invoice_issued` | `if_woo_off` |
| `withdrawal_received` | `always` (Woo håndterer ikke angrerett-livssyklus) |
| `withdrawal_approved` | `always` |
| `refund_receipt` | `always` |

Admin overstyrer disse i `email_template_overrides.engineMode` per front.

## `EmailDispatcher.send()`

`server/services/email/dispatcher.ts`:

```ts
sendOrderEmail({
  kind: 'shipping_confirmation',
  orderId: 'uuid',
  attachments?: Array<{ kind: string; pdfPath: string; filename: string }>,
  variables?: Record<string, string>,
}): Promise<EmailDispatchResult>
```

Algoritme:

1. Last ordre. Avled `frontId`, `customerId`, `email`.
2. Sjekk engine-policy. Hvis `skip` → returner `{ skipped: true, reason }`.
3. Resolver mal (override → admin → default).
4. Render variabler (interpolering + escape av kunde-input).
5. Sjekk idempotens — hvis allerede sendt for `(orderId, kind)`, returner
   eksisterende `email_outbox`-rad.
6. INSERT `email_outbox` med `status='sending'`, `(orderId, kind)` —
   conflict-do-nothing returnerer null hvis duplikat (race), da les rad og
   returner.
7. Hent attachments-PDF fra object-storage (signed-url ikke nødvendig her;
   vi laster bytes inn i Resend-payload).
8. Send via Resend; sett `messageId`, `status='sent'`, `sentAt`.
9. For hver attachment: opprett `customer_documents`-rad og lenk via
   `email_outbox.attachmentRefs`.
10. Skriv også `communicationLog` for backward-kompatibilitet med Kunde-
    360-sider som leser den tabellen.

Feilhåndtering: hvis Resend-kallet feiler, sett `status='failed'` med
`lastError`, øk `attemptCount`. Idempotens-constraint forblir = retry
plukker opp samme rad neste gang.

## Hooks fra T2

I `server/services/threepl/shipment-service.ts`:

- `markShipped()` etter status-oppdatering kaller
  `sendOrderEmail({ kind: 'shipping_confirmation', orderId, attachments: [
    angrerettSkjema, fakturaPdf? ] })`.
- Faktura-attachment kun når `deliveryMethod='email'` (samme betingelse
  som triggerer `issueInvoice` her).
- Withdrawal-PDF genereres on-demand via
  `server/services/email/withdrawal-pdf.ts` og lastes opp til object-
  storage med `customer_documents.kind='withdrawal_form'`.

I `server/services/billing/invoice-service.ts`:

- `issueInvoice()` på slutten kaller
  `sendOrderEmail({ kind: 'invoice_issued', orderId, attachments: [
    fakturaPdf ] })` kun når `deliveryMethod='email'`. (Ved
  `'in_package'` legger 3PL fysisk PDF i pakken, så vi sender ikke.)

## Withdrawal-flyt

1. Kunden logger inn på portalen, åpner ordre-detalj. Side viser nedteller
   hvis `status='delivered'` og `withdrawalDeadline > now`.
2. `POST /api/customer-portal/orders/:orderId/withdrawal` med valgfri
   `reason`.
3. Backend:
   - Slår opp aktiv `terms_versions`-rad (`kind='withdrawal'`,
     `frontId=order.frontId`, `effectiveAt <= order.createdAt`).
   - Genererer angrerettskjema-PDF med snapshot av termsVersion + ordre-
     felt + frist-dato.
   - Lagrer PDF som `customer_documents.kind='withdrawal_form'`.
   - INSERT `withdrawal_requests` med `status='pending'`.
   - Trigger `sendOrderEmail({ kind: 'withdrawal_received', orderId,
     attachments: [withdrawalForm] })` til kunden + en intern admin-mail.
4. Admin åpner Returbehandling-siden, ser åpen sak.
5. `PATCH /api/admin/withdrawals/:id` med `status: 'approved'`,
   `refundAmount`. Backend:
   - Oppdaterer raden.
   - Trigger `sendOrderEmail({ kind: 'withdrawal_approved', orderId })`.
   - Senere når PSP-refusjon er gjennomført (T5/T8 setter `refundedAt`),
     trigges `refund_receipt`-mailen.

## Resend-webhook

`POST /api/webhooks/resend` mottar `email.delivered`, `email.bounced`,
`email.complained`. Hver event matches mot `email_outbox.messageId` og
oppdaterer korresponderende felt:

- `delivered` → `deliveredAt`, `status='sent'` (forblir).
- `bounced` → `bouncedAt`, `status='bounced'`. Hvis `kind='order_confirmation'`,
  ring `fraud-engine.recordBounceSignal(orderId)` som flagger ordren som
  potensielt svindel-tilfelle (kunde oppga falsk e-post).
- `complained` → `complainedAt`. Logges, ikke status-endring.

Webhook-signering: Resend signerer med `Svix-Signature`-headeren. Vi
verifiserer mot `RESEND_WEBHOOK_SECRET`. Ingen secret konfigurert =
endepunktet aksepterer alt (utviklings-modus); i produksjon må secret
settes for at webhooks skal aksepteres.

## Endepunkter (faktiske)

| Metode + path | Hvem | Hva |
| --- | --- | --- |
| `POST /api/customer-portal/orders/:orderId/withdrawal` | innlogget kunde | Påberop angrerett |
| `GET /api/customer-portal/orders/:orderId` | innlogget kunde | Ordre-detalj inkl. tracking, dokumenter, withdrawal-status |
| `GET /api/customer-portal/orders/:orderId/documents` | innlogget kunde | Liste av dokument-lenker |
| `GET /api/customer-portal/withdrawals/:id` | innlogget kunde | Status + nedteller |
| `GET /api/admin/withdrawals` | admin | Liste over åpne saker |
| `PATCH /api/admin/withdrawals/:id` | admin | Godkjenn/avvis/sett refund |
| `POST /api/webhooks/resend` | Resend | Status-events fra Resend |

## Hvordan legge til en ny mal

1. Legg til `DefaultTemplate` i `server/email-templates-defaults.ts` med
   `type`, `name`, `subject`, `htmlContent`, `variables`. Bruk `wrap()` for
   header/footer.
2. Hvis kallet kommer fra eksisterende kode, bruk `EmailDispatcher.send`
   med `kind` lik `type`. Da får man automatisk per-front-overstyring,
   idempotens, attachments og webhook-tracking.
3. Hvis malen bruker andre variabler enn ordre-felt, legg variabel-
   resolveren til i `dispatcher.collectOrderVariables()`.
4. Standard engine-policy er `always`. Hvis Woo håndterer den i woo-only
   modus, sett `engineMode: 'if_woo_off'` i `DEFAULT_ENGINE_POLICIES`-
   mappet i `dispatcher.ts`.

## Hvordan legge til per-front-overstyring uten å brekke noe

1. INSERT i `email_template_overrides` med `(frontId, templateType,
   subject, htmlContent, language, engineMode, isActive)`.
2. Cache i `EmailDispatcher` er request-scope; neste utsending leser
   raden direkte fra DB.
3. Sett `isActive=false` for å midlertidig deaktivere overstyringen og
   falle tilbake på admin-redigert eller default.
