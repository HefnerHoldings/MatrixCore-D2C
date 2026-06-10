# Sidetyper og checkout-mekanikk

Hvilke typer sider MatrixCORE støtter, hvordan de er bygget opp av capabilities, og hvordan oppsalg etter checkout fungerer per betalingsmetode.

---

## 1. Sider er capability-mix, ikke faste typer

Alle sider bygges av samme capability-byggeklosser. "Type" er bare en navngitt forhåndsutfylt kombinasjon.

### Capabilities (av/på pr front)

| Capability | Hva det gjør |
|---|---|
| `pages` | Egne undersider (om-oss, kontakt, FAQ) |
| `blog` | Artikler og kategorier |
| `product_form_order` | Skjema-bestilling for ett eller flere produkter (ingen handlekurv) |
| `cart` | Handlekurv |
| `catalog` | Produktoversikt med kategorier, søk, filter |
| `checkout_full` | Full checkout-prosess (Stripe/Vipps/Klarna/Faktura) |
| `subscriptions` | Abonnement |
| `post_checkout_upsell` | Oppsalg etter fullført checkout |
| `account_portal` | "Min side" — ordre, abo, retur |
| `reviews` | Anmeldelser |
| `tracking_only` | Kun pixels og CAPI, ingen kjøp |

### Forhåndsutfylte typer (matrixcore.json `type` → capability-preset)

| Type | Capabilities som er på by default |
|---|---|
| `landing_single` | `product_form_order` (ett produkt), `post_checkout_upsell` |
| `landing_multi` | `product_form_order` (flere produkter), `post_checkout_upsell` |
| `webshop` | `catalog`, `cart`, `checkout_full`, `account_portal`, `reviews`, `post_checkout_upsell`, evt. `subscriptions` |
| `website` | `pages` + valgfritt `blog`, `product_form_order`, `catalog` (en "alminnelig nettside" som kan ha alt på, men er ikke en nettbutikk i seg selv) |
| `blog_only` | `pages`, `blog` |
| `tracking_only` | `tracking_only` |

`type` er bare et utgangspunkt. `capabilities`-blokken i `matrixcore.json` styrer det reelle.

### Eksempler

- **Ditt Produkt kampanje-landing-sol** → `landing_single` (kun Ditt Produkt-solkrem, skjema-bestilling, post-checkout-oppsalg av andre Vita-Pura-produkter)
- **Ditt Produkt multi-landing** → `landing_multi` (flere Ditt Produkt-produkter, fortsatt skjema, ingen handlekurv)
- **Ditt Selskap nettbutikk** → `webshop` (full katalog, handlekurv, checkout, abonnement)
- **Hefner Holdings konsern-side** → `website` (om oss, ledige stillinger, blogg — ingen salg)
- **Ditt Produkt brand-side** → `website` med `blog`, `catalog` og lenke videre til kjøp på nettbutikken

---

## 2. Post-checkout oppsalg

Etter at kunden har fullført første kjøp, vises oppsalg-skjerm med flere produkter (kan være fra andre brands i **samme org** — styrt av `front_brand_assortment`). Mekanikken bak skiller seg per betalingsmetode:

### Faktura-checkout
- **Mekanikk:** Legg oppsalg-produkter på **samme åpne faktura** (faktura blir ikke utstedt før et kort opphold etter første kjøp).
- **Flow:** Kunden klikker "Ja takk" → ny linje skrives til `invoices.lines` → oppdater totaler → faktura-utstedelse forskyves med X minutter slik at flere oppsalg kan stables.
- **Samme abo-syklus:** Hvis oppsalg er et abonnement, opprettes det som **separat abonnements-ordre** (egen syklus, egen fornyelse), men første-faktura kan slås sammen med hovedkjøp-faktura.

### Stripe
- **Begrensning:** En `PaymentIntent` kan ikke utvides etter capture.
- **Mekanikk:** Lagre `PaymentMethod` på `Customer` ved første kjøp. Ved oppsalg-aksept: **off-session charge** (ett klikk, ingen 3DS hvis mulig — ellers fallback til 3DS-flow i samme vindu).
- **UX:** Kunden ser én knapp ("Legg til for X kr") og blir ikke sendt gjennom ny checkout. Ved 3DS-utfordring vises modal i sammen vindu.
- **Reservasjon-trick (alternativt):** Opprett `PaymentIntent` med `capture_method: "manual"` og over-autoriser med planlagt oppsalg-buffer. Capture eksakt beløp ved bekreftelse. Ulempe: usikker total holder kunden i limbo og PSDs liker det ikke. **Anbefalt: lagret kort + off-session.**

### Vipps
- **Begrensning:** Vipps reservasjon kan justeres **ned** men ikke **opp** etter `Reserve`. Capture lukker.
- **Mekanikk A (anbefalt):** Bruk **Vipps Recurring agreement** for første kjøp. Ved oppsalg-aksept: ny charge på agreement uten å sende kunden ut av siden.
- **Mekanikk B (engangskjøp uten agreement):** Etter første capture, åpne **ny Vipps-checkout** for oppsalget. Kunden må bekrefte i Vipps-app igjen. Mindre konvertering — bare aktiver hvis kunden ikke har sagt ja til agreement.

### Klarna
- **Mest fleksibel:** Klarna Order Management tillater **`extend`** av autorisert ordre med nye linjer **før capture**.
- **Mekanikk:** Hold ordren i `authorized` i X minutter. Hver oppsalg-aksept = `update_order_lines` med ny totalsum. Capture når kunden lukker oppsalg-tunnel eller timeout.
- **Etter capture:** Ny Klarna-session for ekstra produkter (kunden må bekrefte igjen).

### Oppsummering — kan vi "holde checkout åpen"?

| PSP | Holde åpen og legge til? | Anbefalt strategi |
|---|---|---|
| Faktura | Ja (åpen faktura, forskyv utstedelse) | Slå sammen til én faktura |
| Stripe | Nei (PaymentIntent låses ved capture) | Lagret PaymentMethod + off-session |
| Vipps | Nei (reservasjon kan kun reduseres) | Recurring agreement → off-session charge |
| Klarna | Ja (før capture, via `extend`) | Hold authorized, batch oppsalg, capture til slutt |

**Fellestrekk:** Vi bygger ett abstrakt `PostCheckoutUpsellAdapter`-grensesnitt med metodene `canExtendOrder`, `addLine`, `chargeOffSession`, `openNewCheckout`. Hver PSP velger riktig vei. Frontend ser én og samme oppsalg-skjerm.

---

## 3. Når oppsalg er abonnement

- **Hovedkjøp engangs + oppsalg engangs:** legges sammen der PSP tillater (Klarna/Faktura), ellers separat charge.
- **Hovedkjøp engangs + oppsalg abo:** oppsalg blir **egen abo-ordre** med egen fornyelses-syklus. Førstegangs-betaling kan stables med hovedkjøpet (Klarna/Faktura) eller off-session (Stripe).
- **Hovedkjøp abo + oppsalg abo:** to separate abo-ordre. Hver har sin syklus. Ingen sammenslåing av fornyelser.
- **Hovedkjøp abo + oppsalg engangs:** engangskjøp betales nå (samme regler som over). Påvirker ikke abo-syklusen.

Hver abo-ordre får eget `subscription_id` og refereres tilbake til den **opprinnelige checkout-sesjonen** for atribuering.

---

## 4. Konsekvenser for arkitektur

### Datamodell
- `front_capabilities` (front_id, capability, config) — erstatter dagens flat `feature_flags` for capabilities som har konfigurasjon.
- `checkout_sessions` (id, front_id, psp, status: `pending` | `authorized` | `captured` | `extended`, expires_at) — sentral state-maskin på tvers av PSPs.
- `upsell_offers` (id, source_session_id, brand_id, product_id, position, accepted_at) — sporing av hvert oppsalg.
- `psp_adapter_state` (session_id, psp, raw_state) — PSP-spesifikk metadata (Stripe payment_method_id, Vipps agreement_id, Klarna order_id).

### Backend
- Ny `PostCheckoutUpsellService` som velger riktig PSP-adapter.
- Hver PSP-adapter implementerer `PostCheckoutUpsellAdapter`-grensesnittet.
- Faktura-utstedelse får en konfigurerbar **forsinkelse** (default 5–10 min) for å la oppsalg stables.

### Frontend (storefront)
- `landing_single` og `landing_multi` får felles **post-checkout-suksess-skjerm** med dynamisk oppsalg-kø.
- Hver oppsalg vises som ett-klikks-aksept ("Ja takk, legg til"). Avhengig av PSP: in-place charge, modal, eller redirect.
- Feiler en oppsalg, fortsetter sesjonen med neste tilbud.

### Cross-brand oppsalg
- Oppsalg-pool styres av `front_brand_assortment` + `org_data_sharing_policy.products`.
- En Royal-Tan-landing kan tilby Vita-Pura-produkter som oppsalg fordi de er i **samme org**.
- Cross-org oppsalg krever wholesale-avtale (samme regel som §2 i multi-tenant-doc).

---

## 5. Åpne valg

1. **Faktura-utstedelse-vindu:** Hvor lenge skal vi holde fakturaen åpen for oppsalg-stabling? Default 10 min?
2. **Stripe off-session uten ny 3DS:** Skal vi alltid forsøke `off_session: true` først (raskere), og bare falle tilbake til 3DS hvis kort krever det?
3. **Vipps uten agreement:** Skal vi tilby oppsalg i det hele tatt for engangs-Vipps-kjøp, eller skjule oppsalg-skjermen for de tilfellene?
4. **Klarna autorisasjons-vindu:** Hvor lenge holder vi `authorized` før capture? Klarna tillater opptil 28 dager, men kortere (5–10 min) er bedre for økonomi-flyt.
5. **Avbestilte oppsalg:** Hvis kunden lukker fanen midt i oppsalg-tunnelen, skal vi sende e-post med "Du glemte å fullføre" + lenke?
