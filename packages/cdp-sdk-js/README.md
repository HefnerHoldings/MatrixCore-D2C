# @matrixcore/cdp-sdk-js

Task #2440 — JS-SDK for MatrixCORE CDP MVP-1.

Tynn klient over `/api/v1/cdp/*` (single-event) og
`/api/public/v1/cdp/events` (batch + idempotency). Bruk fra storefront
(med `frontSlug`) eller fra server-til-server (med `sourceKey`).

```ts
import { createCdpClient } from "@matrixcore/cdp-sdk-js";

const cdp = createCdpClient({
  baseUrl: "https://admin.matrixcore.no",
  // Velg ÉN av:
  frontSlug: "royal-tan",       // storefront i browser
  // sourceKey: "sk_cdp_…",     // server-til-server
});

// Single events:
await cdp.track({ eventName: "product_viewed", properties: { sku: "RT-100" } });
await cdp.identify({ email: "alice@example.no" });
await cdp.page({ eventName: "page_viewed", properties: { url: location.href } });

// Batch (én Idempotency-Key for hele batchen — eller per-event messageId):
await cdp.batch([
  { eventName: "checkout_started", messageId: "ckt-1" },
  { eventName: "checkout_completed", messageId: "ckt-2" },
]);
```

Idempotency:
- Header `Idempotency-Key` brukes når batchen inneholder ÉN event uten
  egen `messageId`.
- `messageId` per event overstyrer alltid header-versjonen.
- Allerede-prosesserte events returneres med `status: "duplicate"` og
  samme `eventId` som første gang.
