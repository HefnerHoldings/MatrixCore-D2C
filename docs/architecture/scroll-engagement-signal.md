# Scroll-engasjement som retargeting- og anbefalings-signal

Status: aktiv (Task #1412 — bygger på rådata fra Task #921)

## Bakgrunn

Task #921 begynte å logge hvor langt besøkende scroller på produkt-sider.
Rådata ligger i `touchpoints.scroll_depth_max` (per side-besøk) sammen med
`page` (URL-en de var på). Denne notatet beskriver hvordan signalet brukes
av retargeting-segmenter og produkt-anbefalingsmotoren.

## Tjeneste-laget

`server/services/scroll-engagement-service.ts` eier alle oppslag mot
signalet:

| Funksjon | Hva den gjør |
| --- | --- |
| `getDeepReadProductSlugs(visitorId, threshold)` | Finner produkt-slug-er der `MAX(scroll_depth_max) >= threshold`. Pages plukkes via regex `/produkt/<slug>` slik at andre sider (kvittering, blogg) ikke teller. |
| `getDeepReadCategories(visitorId, threshold)` | Mapper slug-er til Ditt Selskap-kategorier (`royal_tan`, `alpha_man`, …) via `categoryForProduct`. |
| `hasReachedScrollThreshold(visitorId, threshold)` | Boolsk: passerte besøkende terskelen på minst én produkt-side? |

Standard-tersklene er **50%** ("engasjert leser") og **90%** ("dyptlesende
interessert"). Eksporten `SCROLL_ENGAGEMENT_THRESHOLDS` holder verdiene
samlet.

## Retargeting-segmenter

`server/services/segment-service.ts` får to nye behavior-felt:

- `reached_product_scroll_50` — boolean
- `reached_product_scroll_90` — boolean

Begge bygger på et nytt aggregat i samme `tp_agg`-LATERAL som de
eksisterende behavior-feltene:

```sql
COALESCE(MAX(CASE WHEN t.page ~* '/produkt/[a-z0-9][a-z0-9-]*'
                  THEN t.scroll_depth_max END), 0) AS product_max_scroll
```

Boolsk match håndteres av to nye operatorer i regel-DSL-en:

- `is_true` → `${col} IS TRUE`
- `is_false` → `${col} IS NOT TRUE`

Tre seeded segmenter er lagt til i `seedDefaultSegments()`:

- **Engasjerte produktlesere (≥50% scroll)** — primærpublikum for
  retargeting med utdypende innhold.
- **Dyptlesende interesserte (≥90% scroll)** — sterkeste intensjons-
  signalet; egnet for tidsbegrensede tilbud.
- **Glansere — ekskluder fra retargeting** — `is_false` mot 50%-
  terskelen; brukes som ekskluderings-publikum så budsjettet ikke
  brennes på lite engasjerte profiler.

## Anbefalings-motor

Same-order-anbefalingene (`getOrderRecommendations` i
`server/routes/storefront-v1.ts`) tar nå et valgfritt `visitorId`-
argument. Når det er satt:

1. Hent dyp-leste kategorier på 50%- og 90%-tersklene.
2. Topp 25 top-sellere skåres på nytt: kandidater i samme kategori
   som ≥90%-lesningen får boost +2, ≥50% gir +1.
3. `reason`-strengen forklares til kunden ("Du leste hele en
   lignende produktside…") slik at anbefalingen oppleves relevant.

Faller signal-oppslaget eller kategori-kartleggingen ut, returnerer
motoren stille til ren top-seller-rekkefølge — engasjements-data er en
re-rank-vekt, ikke et hardt filter.

## Drift og personvern

- Spørringene leser kun aggregert `MAX(scroll_depth_max)` per
  visitor — ingen ny PII tas inn.
- Ingen ny tabell er introdusert; vi bygger direkte på `touchpoints`
  som allerede har retention-policy fra Task #921.
- Boolske aggregater er satt på den eksisterende LATERAL-spørringen,
  så ingen ekstra round-trip mot DB sammenlignet med tidligere
  segment-evalueringer.
