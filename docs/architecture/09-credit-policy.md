# Kreditt-policy (Task #225)

Når en kunde velger faktura må vi vurdere om vi tør å gi kreditt. Dette
gjøres live (ikke fra cache) mot vår egen reskontro.

## Datamodell

* `credit_policies` — regler per scope (`global`/`market`/`segment`).
  Mest spesifikk vinner; ellers global gjelder.
* `credit_check_log` — snapshot per beslutning (audit / klage-bevis).

## Felter på `credit_policies`

| Felt                    | Beskrivelse                                         |
| ----------------------- | --------------------------------------------------- |
| `appliesTo`             | `global` / `market` / `segment`                     |
| `marketCode`            | settes når `appliesTo='market'`                     |
| `segmentKey`            | settes når `appliesTo='segment'` (RFM-segment)      |
| `maxOutstandingAmount`  | maksimal sum åpne fakturaer (NOK *100)              |
| `maxOutstandingCount`   | maks antall åpne fakturaer                          |
| `maxOverdueCount`       | maks antall forfalte fakturaer                      |
| `historicInkassoBlock`  | true = inkasso noensinne = blokk                    |
| `maxSinglePurchase`     | maks beløp per ordre på faktura                     |
| `allowFallback`         | tillat PSP-fallback når blokk?                      |
| `fallbackProviders`     | hvilke (`stripe`, `vipps`, `klarna`)                |

## CreditPolicyService.evaluate()

```ts
evaluate({
  customerId, frontId, marketCode, orderAmount, segmentKey,
}) → { allowed, blocked, blockReason, snapshot, fallbackProviders }
```

Algoritme:

1. Hent alle aktive policies. Velg mest spesifikk (segment > market > global).
2. Hent live tall fra `invoice_ledger` (eller stub når T2-ledger ikke
   er fullt installert): `outstandingAmount`, `outstandingCount`,
   `overdueCount`, `hasInkassoHistory`.
3. Sjekk regler i rekkefølge:
   - `maxSinglePurchase < orderAmount` → blokk (`single_purchase_too_high`)
   - `maxOutstandingCount` overskredet → blokk (`max_outstanding_count`)
   - `maxOutstandingAmount` overskredet → blokk (`max_outstanding_amount`)
   - `maxOverdueCount` overskredet → blokk (`max_overdue_count`)
   - `historicInkassoBlock && hasInkassoHistory` → blokk (`historic_inkasso`)
4. Hvis blokk og policy.allowFallback → returner `{ blocked: true, fallback: true, providers }`
5. Logg snapshot til `credit_check_log` (alltid, både allowed og blocked)

## Whitelist / blacklist per kunde

`customers.creditStatus`:

| Status        | Effekt                                                 |
| ------------- | ------------------------------------------------------ |
| `whitelisted` | bypass alle policies, alltid `allowed`                 |
| `blacklisted` | alltid `blocked`, ingen fallback                       |
| `blocked`     | siste eval var blokk; fortsatt subjekt for ny eval     |
| `watch`       | log-only flagging fra risiko-team                      |
| `ok`          | normal vurdering                                       |

## Live ledger-spørring (stubbet)

`server/services/credit-ledger.ts` eksponerer
`getInvoiceSummary(customerId)` som returnerer counts/amounts. T2 fyller
ut faktiske aggregater; her returnerer den `{0,0,0,false}` for
ukjente kunder — så vi ikke blokkerer noen feilaktig før reskontroen
er live. Dette er en bevisst trygg fallback.

## Faktura-fallback-flyt

```
checkout-pipeline → credit blocked + allowFallback=true
  → response { ok:false, code:'credit_blocked_with_fallback', requirePsp:true, providers:['stripe'] }
    → klient viser PSP-knapper (Stripe / Vipps / Klarna)
      → bruker velger PSP → POST /api/checkout/submit { paymentMethod:'stripe', ... }
        → credit-check skips (paymentMethod != invoice)
          → ordre opprettes, redirect til PSP (T5/T8)
```
