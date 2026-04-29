# Tracking-firewall (Task #225)

> **Critical**: Tracking-firewall ER hele svindel-vernet. Hver svindel-
> mistenkt ordre som fyrer Meta/Google/TikTok-events forurenser
> ad-budsjett-optimaliseringen. Alle conversion-events MÅ gå via
> `TrackingDispatcher.fire()`. Direkte kall til `sendFacebookEvent`,
> `fbq`, `dataLayer.push('purchase')`, GA4 measurement protocol osv. er
> en regression og skal fanges av code-review.

## Tre states

`orders.trackingGateStatus`:

| Status            | Effekt                                                                  |
| ----------------- | ----------------------------------------------------------------------- |
| `approved`        | Events fyres umiddelbart, både CAPI og browser-pixel                    |
| `pending_review`  | Events skrives til `pending_tracking_queue`. Browser poller `/api/order/:id/tracking-state`. Manuell godkjenning fyrer alle events med original event_time. |
| `rejected`        | Events skrives til `discarded_tracking_log`. Browser-guard fyrer aldri. |

## Score → status

```
score 0–60   → approved
score 61–90  → pending_review
score 91+    → rejected
```

Settes ved `CheckoutPipeline.create()` rett før ordre-skriv.

## TrackingDispatcher.fire()

Sentral guard. Alle Meta CAPI / Google Enhanced Conversions / TikTok /
GA4-server-side-events går via denne. Algoritme:

```
read order.trackingGateStatus
  approved        → call provider, set order.trackingFiredAt
  pending_review  → insert pending_tracking_queue { orderId, eventKind, payload, originalEventTime }
  rejected        → insert discarded_tracking_log { orderId, eventKind, payload, reason }
```

Eksisterende kall i `delayed-conversion.ts` og `order-background-processor.ts`
rutes om til `TrackingDispatcher.fire()`. De gamle funksjonene
(`sendAndLogFacebookEvent`, `uploadEnhancedConversion`) blir lavnivå-
implementasjoner som dispatcher kaller — de må ikke kalles direkte fra
checkout-pipelinen lenger.

## Browser-side guard (`client/src/lib/trackingGuard.ts`)

```ts
fireOrPoll({
  orderId,
  trackingGateStatus,
  fire: () => { fbq('track', 'Purchase', { ... }); dataLayer.push({ ... }); },
});
```

* `approved`  → fire() umiddelbart
* `pending_review` → poll `/api/order/:id/tracking-state` hver 5. sek
   (max 30 forsøk = 2,5 min). Når status = `approved`, kall fire()
* `rejected`  → no-op, ingen fyring noensinne

## tracking-flush-tick (cron)

Hvert 60. sekund:

1. Les `pending_tracking_queue` for ordre der `orders.trackingGateStatus = 'approved'`
2. For hver event: kall den underliggende provider-funksjonen med
   `event_time = original_event_time` (Meta godtar 7 dager bakover)
3. Sett `pending_tracking_queue.status = 'fired'`, `firedAt = now()`
4. Ved feil: increment `attemptCount`, lagre `lastError`. Etter 5 forsøk:
   `status = 'failed'` (manuell intervensjon)

## Audit

`discarded_tracking_log` aldri tømmes — det er hele bevismassen for
hvor mange events vi reddet ad-konto fra. `pending_tracking_queue` kan
arkiveres etter 90 dager.

## Hvorfor server-side også?

Browser-guard alene er ikke nok — Meta CAPI og GA4 measurement protocol
fyres fra serveren uavhengig av om browser har gjort fbq. Hadde vi bare
satt en browser-flag, ville score-91-ordre fortsatt ha forurenset CAPI
data direkte fra `delayed-conversion.ts`-cron-en. Derfor må gaten ligge
*på serveren*, før det treffer noen ekstern partner.
