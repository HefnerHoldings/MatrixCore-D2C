# Tax-engine for utland (Kategori L)

## What & Why
Norsk MVA finnes via Tripletex. Multi-currency-pricing er levert i B2B MVP-1. Det som mangler er tax-engine for internasjonale salg: EU OSS, UK VAT, USA sales tax, og tolldeklarasjon ut av Norge. Forutsetning for at tenanter kan selge til utlandet.

## Done looks like
- Admin velger destinasjons-land + produkttype og får riktig MVA/sales-tax-sats automatisk i checkout.
- EU OSS-rapport eksporteres kvartalsvis (XML for skatte-rapportering).
- UK VAT registreringsnummer-validering mot HMRC.
- USA sales tax beregnes via Avalara-adapter (eller TaxJar) basert på kundens delstat + by.
- Tolldeklarasjon CN22 (under 300€) eller CN23 (over) genereres automatisk for ut-av-EØS-forsendelser via PostNord/Bring.
- Per-tenant-konfig: hvilke land skal støttes, hvilken provider for hvert land.
- Audit-logg på alle skatte-beregninger med versjon av sats-tabell brukt.

## Out of scope
- Avgifts-betaling til myndigheter (admin laster ned, betaler selv).
- Norsk MVA-melding til Skatteetaten (eksisterende #238 dekker dette).
- Kunde-spesifikke skatte-fritak (B2B reverse-charge dekkes, men ikke per-kunde-overstyring).

## Steps
1. **Datamodell** — `tax_rates` (land, produkt-kategori, sats, gyldig-fra), `tax_calculations` (per ordre-linje, sats brukt, provider, audit), `customs_declarations` i `shared/schema/tax.ts`.
2. **Tax-provider-adapter-mønster** — Felles interface, første implementasjoner: `built-in-eu-vat`, `avalara`, `taxjar`. Konfig per tenant + per land.
3. **Checkout-integrasjon** — Sequential checkout-pipeline får nytt steg etter pris-resolver: beregn skatt basert på leveringsadresse + produkt-kategori. Resultatet lagres på order-line.
4. **EU OSS-rapport** — Scheduler-job kvartalsvis som genererer XML, lagrer i admin "Skatte-rapporter"-side.
5. **UK VAT-validering** — Adapter mot HMRC API (https://api.service.hmrc.gov.uk), cache-TTL 24t, audit-logg.
6. **Tolldeklarasjon** — Utvider eksisterende PostNord/Bring-adapter med CN22/CN23-felter (HS-koder, opprinnelsesland, vekt, verdi). Generer PDF + sender med pakke.
7. **Admin tax-config** — Ny side under "Drift": tenant velger provider per land, ser oversikt over satser, kan overstyre.
8. **Tester** — Beregning per land/produkt-kategori, EU OSS-aggregasjon, idempotens på OSS-rapport-generering.

## Relevant files
- `server/services/checkout/`
- `server/services/shipping/`
- `server/services/audit/`
- `shared/schema/orders.ts`
- `client/src/pages/admin/_shell/`
