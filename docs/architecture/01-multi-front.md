# Multi-front-modell

## Hva er en "front"?

En **front** er en kunde-vendt forretningsenhet. Eksempler:

- `royal-tan` — hovedmerket, betakaroten.plus
- `vita-pura` — partner-merket
- `winter-glow` — sesongkampanje med eget domene
- `b2b-wholesale` — engros-portal med rabattert prising

Hver front har:

| Felt                       | Hva det styrer |
| -------------------------- | -------------- |
| `slug`                     | URL og logiske oppslag |
| `domain` + `host_aliases`  | Hvilket host-header som matcher |
| `primary_color`, `logo_url`| Branding-overstyringer |
| `company_profile_id`       | Hvilket firma fakturerer (org.nr, MVA) |
| `tracking_profile_id`      | GA4, Google Ads, Meta Pixel, GTM |
| `email_sender_profile_id`  | From-adresse, signatur, Resend-domene |
| `allowed_payment_methods`  | Vipps, Klarna, faktura, etc. |
| `default_checkout_type`    | `standard` / `one-click` / `subscription-first` |
| `is_default`               | Brukes som fallback når ingen match |
| `is_active`                | Soft-disable uten å slette |

## Front-resolver

Per request går vi gjennom denne kjeden (i `server/services/front-resolver.ts`):

1. **`x-front-id` header** — for server-til-server / interne kall.
2. **`x-front-slug` header** — for utvikling og test.
3. **Host-match mot `fronts.domain` eller `fronts.host_aliases`.**
4. **Subdomene-prefix** (`butikk.example.com` → slug=`butikk`).
5. **Fallback** til default-front (fra `system_settings.default_front_id`).

Resultatet (`FrontContext`) settes på `req.front` av middleware
(`server/middleware/front.ts`) og caches per-front i 60 sekunder
(in-memory). Cachen invalideres ved enhver mutasjon på fronter eller
profiler.

## Profiler vs. fronter

Profiler (firma, tracking, e-postavsender) er **gjenbrukbare** —
flere fronter kan dele samme firma-profil hvis de juridisk hører til
samme AS. Når en front har `company_profile_id = null` *arver* den
default-firma-profilen (se `system_settings.company_default`).

Dette gir:

- **DRY** — endre firma-info ett sted.
- **Fleksibilitet** — partner-fronter kan ha eget firma uten å duplisere.
- **Backward compat** — eksisterende setup uten profiler fungerer via
  default.

## Hva som *ikke* skal være per-front

- **`customers`** — globale på tvers av fronter. Se
  `08-fraud-cross-front.md`.
- **`articles`** — innhold er delt; per-front-publisering skjer via
  page-mapping ikke artikkel-eierskap.
- **`pipeline_settings`** — adminens admin, ikke per-front.

## Anti-pattern: branching i komponenter

```tsx
// ❌ Aldri.
if (front.slug === "vita-pura") { return <VitaHeader />; }

// ✅ Alltid.
return <Header logo={front.logoUrl} primaryColor={front.primaryColor} />;
```

Ny branding skal *ikke* kreve kode-endring — kun DB-oppdatering.

## Drift — sett opp en helt ny front

Modellen over forklarer *hva* en front er. For den operasjonelle
ende-til-ende-flyten (admin → DNS → SSL → storefront-deploy →
CORS-allowlist → røyk-test → rollback) se
[`16-new-front-runbook.md`](./16-new-front-runbook.md). Kontrakten
mellom fronten og admin er beskrevet i
[`14-front-vs-admin.md`](./14-front-vs-admin.md).
