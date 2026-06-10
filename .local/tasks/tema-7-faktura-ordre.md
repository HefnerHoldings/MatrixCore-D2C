# Faktura, ordre og PDF-mockups til ekte data

## What & Why
Faktura- og ordre-mockups bruker hardkoda eksempel, har grå sjakkbrett-QR i stedet for ekte KID-QR, og mangler send-flow og status. E-postkøen sender heller ikke faktisk. Denne tasken løfter ordre/faktura-flyten fra mockup til reell funksjonalitet.

## Done looks like
- Ordre-listen viser riktig kunde og leveringsadresse for hver ordre.
- Faktura-PDF bruker ekte fakturadata fra DB (ikke hardkoda).
- Kvitteringen har ekte QR-kode (KID) i stedet for grå sjakkbrett.
- "Send faktura på e-post"-knappen sender faktisk via Resend.
- Fakturasiden viser sist-sendt-status med ett-klikks ny-utsending.
- Brukerens valg av "Hopp over feil og fortsett" huskes mellom utsendinger.
- E-postkøen prosesseres og sender e-postene som ligger i køen.

## Out of scope
- Endring av faktura-design eller NS 4102-format.

## Steps
1. **Ekte ordre-data i listen** — Bytt mock mot DB-queries for kunde/leveringsadresse.
2. **Ekte faktura-PDF** — Hent faktura fra DB inn i PDF-malen.
3. **KID-QR** — Generer ekte QR med KID-streng.
4. **Send-flow** — Wire send-knappen til Resend; vis sist-sendt-status; ett-klikks ny-utsending.
5. **Husk skip-on-error** — Persister valget per bruker/sesjon.
6. **E-post-kø-prosessor** — Sørg for at queue-worker faktisk sender; legg til retry/dead-letter.

## Relevant files
- `client/src/pages/admin/ordre/`, `client/src/pages/admin/faktura/`
- `server/services/invoice*`, `server/services/email-queue*`

## Dekker forslag
#145, #146, #147, #148, #153, #155, #230
