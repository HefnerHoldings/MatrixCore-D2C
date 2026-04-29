# Kunde-360 + review-kø + saksmappe — arkitektur

Task #227 (T6). Bygger den siste kunde-vendte synligheten oppå T1–T5:
identitetsgraf, dokument-historikk, vilkårs-snapshot, fingerprint-sammen-
likning, sporings-tidslinje og reskontro per kunde — alt i Kunde-360-
drawer'en. I tillegg en review-kø for ordre med `trackingGateStatus =
'pending_review'` og en saksmappe-eksport som pakker bevisbyrden i en zip
for tvist-håndtering.

## Hub-plassering

| Side | URL | Komponent |
| ---- | --- | --------- |
| Review-kø | `/admin/nettbutikk/review` | `ReviewKo.tsx` |
| Bank-import-matching | `/admin/nettbutikk/regnskap-import` | `BankImportMatching.tsx` |
| Inkasso-oversikt | `/admin/nettbutikk/inkasso` | `InkassoOversikt.tsx` |

Kunde-360 åpnes som drawer fra Kunde-Verkstedet (`/admin/nettbutikk/kunder`)
eller fra Ordre-listen / Review-kø.

## Kunde-360 — fanene

`client/src/pages/admin/_shell/Kunde360Drawer.tsx` har sju faner:

| Fane | Datakilde | Innhold |
| ---- | --------- | ------- |
| Detaljer (T1) | `customers` | KPI, ordrer, adresser, interaksjoner |
| Aktivitet (T1) | klient-cache | Notater, kommentarer, endringer |
| **Dokumenter** | `customer_documents` | PDFer gruppert etter type, filtrer på dato |
| **Vilkår** | `customer_consents` + `terms_versions` | Hver akseptert versjon, IP, UA, metode |
| **Fingerprint** | `order_fingerprints` (per ordre) | IP, geolokasjon, UA, skjerm, canvas/audio-hash, varians-flag |
| **Sporing** | `shipments.events` | Tidslinje av alle 3PL-events, withdrawal-deadline-nedteller |
| **Reskontro** | `invoices` + `invoice_ledger` | Åpne fakturaer, alder, sum, mini aldersfordeling |

Identitets-grafen vises i Detaljer-fanen som en SVG-node-graf:

- Hver `identity_node` (phone/email/address/name) er en sirkel.
- Hver `identity_edge` mellom to noder er en linje.
- Klikk på en node → drawer åpner liste over andre kunder som deler den.
- Noder med `is_flagged = true` rendres rød.
- Noder med `identity_mutation_log` på samme kunde får en gul ring.

## Saksmappe (case-file) — zip-eksport

Knapp i Kunde-360 (top-right, ved "Lukk") og i Review-kø-raden. Endepunkt:

```
GET /api/admin/customers/:customerId/case-file
GET /api/admin/orders/:orderId/case-file
```

Returnerer `application/zip` med:

| Sti i zip | Innhold |
| --------- | ------- |
| `manifest.json` | Liste over alle vedlegg + sha256-hash + opprettelses-tid |
| `dokumenter/*.pdf` | Alle `customer_documents.pdfPath` (faktura, kreditt, angrerett) — hentes fra arkiv, regenereres aldri |
| `fingerprint/{orderId}.json` | `order_fingerprints`-rad serialisert |
| `vilkar/{kind}-{version}.txt` | `terms_versions.body` for hver versjon kunden har samtykket til |
| `sporing/{orderId}.json` | `shipments.events` per ordre |
| `epost-headers/{messageId}.txt` | DKIM/SPF-resultat fra Resend (hentes via `/messages/:id` API) |
| `graf-snapshot.json` | Identitetsgraf-snapshot (noder + kanter + mutasjoner) |

Filnavn på zip: `kunde-{customerId}-saksmappe-{YYYYMMDD}.zip` eller
`ordre-{orderId}-saksmappe-{YYYYMMDD}.zip`.

Saksmappe genereres aldri ved å re-rendre — alle PDFer og dokumenter er
allerede arkivert immutabelt fra T2/T3 og hentes som-de-er. Manifestet har
sha256 av hver fil så mottakeren kan verifisere.

## Review-kø

`ReviewKo.tsx` lister ordre med `orders.trackingGateStatus = 'pending_review'`
sortert etter `createdAt` ASC (eldste først). Per rad vises:

- Ordre-id, kunde-navn, beløp, alder
- Fraud-score + fargekodet bånd (61–80 = gul, 81–90 = oransje)
- `fraud_flags` som chips
- Mini graf-snapshot (telefon-node + relaterte noder)
- Knapper: **Godkjenn** (grønn), **Avvis** (rød), **Saksmappe** (nedlasting)

### Godkjenn-flyt

```
POST /api/admin/review/orders/:orderId/approve
```

1. `orders.trackingGateStatus = 'approved'`
2. `orders.trackingApprovedBy = <admin-username>`
3. `orders.fraudReviewed = true`, `fraudReviewedAt = NOW()`
4. `tracking-flush-tick` (T4) plukker opp ved neste sykel og fyrer events
   fra `pending_tracking_queue`.

### Avvis-flyt

```
POST /api/admin/review/orders/:orderId/reject  { reason }
```

1. `orders.trackingGateStatus = 'rejected'`
2. `orders.status = 'cancelled'`
3. `orders.fraudReviewed = true`, `fraudReviewedAt = NOW()`
4. `pending_tracking_queue` for ordren → `discarded_tracking_log`
   (gjøres av T4-disposer ved neste tick).
5. Frivillig: e-post til kunde via T3 mal `order_rejected` (krever consent).

### Audit

`orders.fraudReviewedBy` + `fraudReviewedAt` lagres permanent. Endring av
`trackingGateStatus` skrives til `audit_log` (samme som andre admin-endringer).

## Identitets-graf-eksport

`GET /api/admin/customers/:customerId/identity-graph` returnerer:

```json
{
  "nodes": [
    { "id": "uuid", "kind": "phone", "value": "+4798765432", "flagged": false, "occurrences": 12 }
  ],
  "edges": [
    { "from": "uuid-a", "to": "uuid-b", "weight": 5, "lastSeenAt": "..." }
  ],
  "mutations": [
    { "kind": "phone_new_address", "scoreDelta": 35, "createdAt": "..." }
  ]
}
```

Render-laget i `IdentitetsGraf.tsx` posisjonerer nodene med en enkel
sirkel-layout (ingen ekstern fysikk-sim — vi har < 20 noder per kunde
i 99 % av tilfellene).

## Hvordan legge til en ny Kunde-360-fane

1. Definer `data-tab-{slug}` i `Kunde360Drawer.tsx` sin `aktivFane`-union.
2. Legg til en knapp i tab-baren med `data-testid="tab-kunde-{slug}"`.
3. Skriv en seksjon-komponent som tar `record` (kunde) + henter sin egen
   data via `useQuery`. Hold seksjonen filtrert til drawer-bredden (640px).
4. Hvis fanen trenger backend-data: legg endepunkt under
   `/api/admin/customers/:id/<navn>` med `requireAdmin`.
5. Hvis fanen er sensitiv: dokumenter i denne filen + skriv `audit_log`-event
   ved åpning.

## Hvordan legge til ny inkasso-partner

Se `docs/architecture/06-accounting.md` § "Inkasso-pipeline" for partner-
abstraksjonen (`CollectionsPartner`-interface) og hvordan en ny partner
kan plugges inn i `server/services/billing/collections-handoff.ts`.

## Endepunkter (faktisk implementert i T6)

Alle krever `requireAdmin`:

| Method | URL | Returns |
| ------ | --- | ------- |
| GET | `/api/admin/customers/:id/identity-graph` | `{ nodes, edges, mutations }` |
| GET | `/api/admin/customers/:id/documents` | `{ documents: CustomerDocument[] }` |
| GET | `/api/admin/customers/:id/consents` | `{ consents: [{ ...consent, terms }] }` |
| GET | `/api/admin/customers/:id/fingerprints` | `{ fingerprints: OrderFingerprint[] }` |
| GET | `/api/admin/customers/:id/shipments` | `{ shipments: Shipment[] }` |
| GET | `/api/admin/customers/:id/reskontro` | `{ rows: RestkontrollRow[], totals }` |
| GET | `/api/admin/customers/:id/case-file` | `application/zip` (saksmappe) |
| GET | `/api/admin/orders/:id/case-file` | `application/zip` (saksmappe per ordre) |
| GET | `/api/admin/review/queue` | `{ orders: ReviewOrder[] }` |
| POST | `/api/admin/review/orders/:id/approve` | `{ ok, status }` |
| POST | `/api/admin/review/orders/:id/reject` | `{ ok, status }` |

## Audit-spor (read-only-graf, lov-pålagt)

- Identitetsgraf-visning er read-only fra UI. Kanter genereres bare av
  faktiske ordre i T4-pipelinen og kan ikke redigeres manuelt.
- Saksmappe må kunne reproduseres bit-for-bit. Vi henter aldri, vi
  regenererer aldri.
- Review-kø-godkjenning: `trackingApprovedBy` + tidspunkt + ordre-snapshot
  lagres permanent i `audit_log`.
