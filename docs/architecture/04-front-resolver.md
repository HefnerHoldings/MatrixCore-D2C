# Front-resolver

Modul: `server/services/front-resolver.ts`. Eksponerer:

- `resolveFrontFromRequest(input)` — kjedet match på header / host / subdomene / default.
- `resolveFrontById(id)`, `resolveFrontBySlug(slug)`, `resolveFrontByDomain(host)`, `resolveDefaultFront()`.
- `invalidateFrontCache(frontId?)` — kalles fra mutasjons-ruter.

## Resultat: `FrontContext`

```ts
interface FrontContext {
  front: Front;                         // hele raden
  company: CompanyProfile | null;       // arvet fra default hvis null
  tracking: TrackingProfile | null;
  emailSender: EmailSenderProfile | null;
  allowedPaymentMethods: string[];      // arvet hvis tom
  platformMode: PlatformMode;
}
```

## Cache

- **Per-front, in-memory `Map<frontId, { ctx, expiresAt }>` med 60s TTL.**
- **Default-front-id caches også** (samme TTL) i en separat variabel.
- Mutasjons-ruter kaller `invalidateFrontCache()` (alt) eller
  `invalidateFrontCache(id)` (én front).
- Ingen Redis (foreløpig) — én Node-prosess holder. T3 vurderer Redis
  hvis vi går horisontalt.

## Hvorfor merging av profiler?

En front kan referere til en `company_profile_id`. Når den er null, får
fronten default-firma fra `system_settings.company_default`. Det betyr
at fronten *alltid* har en effektiv firma-profil uten at admin må
duplisere data. Samme regel for tracking og e-postavsender.

## Bruk

```ts
// Inni en route-handler:
const ctx = req.front;
if (!ctx) {
  return res.status(503).json({ error: "Setup ufullstendig" });
}
const fromEmail = ctx.emailSender?.fromEmail ?? "noreply@example.com";
```
