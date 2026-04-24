# Status-pipeline for ordre

Dette dokumentet beskriver alle ordrestatuser, hva de betyr, hvordan de oppstår og hvordan de vises i UI.

---

## Statuser og UI-labels

| Intern verdi | UI-label | Badge-farge | Betydning |
|---|---|---|---|
| `pending` | **Mottatt** | grå | Bestillingen er nettopp opprettet, venter på Woo-sync |
| `fraud_held` | **Til vurdering** | gul | FraudEngine har stoppet ordren for manuell sjekk |
| `processing` | **Betalt** | blå | Woo har bekreftet betaling — pakkes/sendes |
| `completed` | **Levert** | grønn | Fullført levering |
| `cancelled` | **Kansellert** | rød | Bruker eller admin kansellerte |
| `failed` | **Mislyktes** | rød | Betaling mislyktes |
| `refunded` | **Refundert** | oransje | Penger er tilbakebetalt |

---

## Statusoverganger (state machine)

```
   ┌─────────┐
   │ pending │
   └────┬────┘
        │
        ├─→ fraud_held ─→ (manuell sjekk) ─→ processing | cancelled
        │
        ├─→ processing ─→ completed
        │             ─→ cancelled
        │             ─→ refunded
        │
        ├─→ cancelled  (terminal)
        │
        └─→ failed
              ↓
              (kan retries)
```

### Gyldige overganger

| Fra | Gyldige neste statuser |
|---|---|
| `pending` | `fraud_held`, `processing`, `cancelled`, `failed` |
| `fraud_held` | `processing`, `cancelled` |
| `processing` | `completed`, `cancelled`, `refunded` |
| `completed` | `refunded` |
| `cancelled` | (terminal) |
| `failed` | `pending` (ved retry) |
| `refunded` | (terminal) |

---

## Hvor statuser settes

| Status | Hvor i koden | Trigger |
|---|---|---|
| `pending` | `routes/orders.ts` POST /api/order/create | Nytt checkout-submit |
| `fraud_held` | `fraud-engine.ts` | Score over terskel |
| `processing` | `woo-webhook.ts` | Woo-status `processing` |
| `completed` | `woo-webhook.ts` | Woo-status `completed` |
| `cancelled` | `woo-webhook.ts` eller admin | Bruker/admin avbryter |
| `failed` | `woo-webhook.ts` | Woo-status `failed` |
| `refunded` | `woo-webhook.ts` | Woo-refusjon registrert |

---

## Konsekvenser av hver status

### `pending`
- Vises i ordrelisten
- **Telles ikke** som omsetning
- Ingen konvertering fires til Meta/Google
- Etter 5 min: markeres som "stranded" og varsel går ut

### `fraud_held`
- Vises i Salg → Svindel-fanen
- **Telles ikke** som omsetning
- Pending_conversion settes til `fraud_blocked`
- Kunde får melding om manuell sjekk

### `processing`
- Telles som **realisert omsetning**
- Pending_conversion fires → Meta CAPI + Google Enhanced
- Conversion-rad opprettes
- Krediteres partner hvis utmSource matcher

### `completed`
- Som processing, men levering er bekreftet
- Påvirker `customer.lastOrderAt`

### `cancelled`
- Trekkes ut av omsetning
- Hvis konvertering allerede er firet: ingen automatisk refusjons-event (kjent svakhet)
- Påvirker kanselleringsraten

### `failed`
- Trekkes ut av omsetning
- Påvirker kvalitetsscore for kanalen

### `refunded`
- Telles som omsetning (kontroversielt — bør sannsynligvis trekkes ut)
- **Forbedring:** Vis separat "netto omsetning etter refusjoner"

---

## Edge cases

### En ordre kommer aldri til Woo
- Background-jobben feiler → ordre blir stående som `pending`
- Stranded-detektor fanger opp etter 5 min
- Manuell handling: Sjekk `woo_sync_log`, kjør retry

### Webhook leveres ikke
- Ordre blir stående i `pending` selv om Woo viser `processing`
- Daglig sync (`customer-intelligence.ts`) fanger opp avvik
- Manuell: Søk på wooOrderId og oppdater

### Ordre blir cancelled etter konvertering er firet
- Pending_conversion er allerede `fired`
- Ingen refusjons-event sendes
- Konsekvens: Meta/Google tror salget skjedde
- **Forbedring planlagt:** Send `Refund` event til Meta CAPI

### Samme ordre dukker opp to ganger fra Woo
- `wooOrderId` UNIQUE-constraint stopper duplikat
- Eldre ordre (uten wooOrderId-constraint) kan ha duplikater — sjekkes i `customer-intelligence.ts`

---

## Anbefalinger til admin-bruker

- **Bruk "Mottatt"-listen** som arbeidskø — disse trenger oppfølging
- **Sjekk "Til vurdering"-listen daglig** — manuell godkjenning
- **Cancellation-rate over 10 %** for en kanal indikerer svindel eller dårlig matching
- **Refunderings-rate over 5 %** for en kampanje indikerer feilkommunikasjon i annonsen
