# Modul L — Tax + multi-currency fullføres

## What & Why
Norsk MVA via Tripletex (#2376) og multi-currency i pris-lister (#2441) er levert. Gjenstående er tax-engine for utland (Avalara/TaxJar-stil), EU OSS-rapportering, multi-MVA pr. land, tolldeklarasjon CN22/CN23 og valuta-konvertering på storefront-laget. Åpner internasjonal vekst.

## Done looks like
- Sluttkunde i EU/UK/US ser korrekt MVA/sales tax i checkout, beregnet via tax-engine.
- EU OSS-rapport genereres kvartalsvis med korrekt MVA pr. land.
- Tolldeklarasjon CN22/CN23 genereres automatisk for utenlands-pakker.
- Storefront viser pris i kundens lokale valuta med dagskurs.
- Modul-kortet viser "Levert" for L.

## Out of scope
- US sales tax-engine for delstater uten Avalara-dekning.
- Tax-engine selvutviklet (vi integrerer mot Avalara eller TaxJar).

## Steps
1. **Tax-engine-adapter** — Adapter mot Avalara eller TaxJar med fallback til intern matrise, beregnes i checkout-pipeline.
2. **EU OSS-rapport** — Scheduler-jobb aggregerer MVA pr. land kvartalsvis, eksporterer som CSV/Altinn-format.
3. **Multi-MVA pr. land** — Tabell for MVA-satser pr. land + produkt-kategori, brukes av tax-engine-laget.
4. **Tolldeklarasjon CN22/CN23** — Auto-generering ved frakt utenfor Norge, koblet til PostNord/Bring-fraktlapp.
5. **Valuta-konvertering på storefront** — Daglig kurs-sync (ECB/Norges Bank), storefront viser lokal valuta med admin-konfigurert rundings-regel.
6. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `server/services/tax/`
- `server/services/shipping/`
- `docs/architecture/06-accounting.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
