# Batch-operasjoner og fortryd/soft-delete

## What & Why
Ordrelisten støtter kun individuelle handlinger — brukeren kan ikke velge flere ordrer og endre status i bulk. I tillegg kan slettede artikler og kansellerte ordrer ikke gjenopprettes. Soft-delete og batch-operasjoner sparer tid og reduserer risikoen for utilsiktede tap.

## Done looks like
- **Batch-operasjoner i ordrelisten:**
  - Avkryssingsbokser på hver rad + "Velg alle" i header
  - Flytende handlingslinje vises når ordrer er valgt: "Godkjenn valgte" (for fraud_held), "Avvis valgte", "Prøv WooCommerce på nytt" (for woo_failed)
  - Etter handling vises oppsummering: "12 godkjent, 2 feilet"
  - Bekreftelsesdialog før destruktive handlinger
- **Soft-delete for artikler:**
  - Sletting setter status til "deleted" i stedet for å fjerne raden
  - Ny filter "Slettet" i artikkelbiblioteket viser slettede artikler
  - "Gjenopprett"-knapp på slettede artikler
  - Permanent sletting kun tilgjengelig for superadmin
- **Undo-toast for raske handlinger:**
  - Ved sletting av artikkel vises toast med "Angre"-knapp i 8 sekunder
  - Klikk på "Angre" gjenoppretter umiddelbart

## Out of scope
- Versjoneringshistorikk for artikler (kun slett/gjenopprett)
- Soft-delete for ordrer (ordrer kan ikke slettes, kun kanselleres)
- Batch-redigering av artikler

## Tasks
1. **Batch-API for ordrer** — `POST /api/admin/orders/bulk-action` med body `{ orderIds: string[], action: "approve" | "reject" | "retry" }`. Prosesserer hver ordre, returnerer summary med success/failure-telling.
2. **Batch-UI i ordrelisten** — Checkbox-kolonne, select-all, floating action bar med handlingsknapper, bekreftelsesdialog, og resultat-toast.
3. **Soft-delete for artikler** — Legg til `deletedAt` timestamp-kolonne på articles. Endre slett-endepunktet til å sette deletedAt i stedet for å slette. Legg til "Slettet"-filter og "Gjenopprett"-knapp i UI. Vis undo-toast med 8-sekunders vindu.

## Relevant files
- `client/src/components/admin/OrdersTab.tsx`
- `server/routes/intelligence.ts`
- `client/src/components/admin/InnholdTab.tsx`
- `server/routes/content.ts`
- `shared/schema.ts`
