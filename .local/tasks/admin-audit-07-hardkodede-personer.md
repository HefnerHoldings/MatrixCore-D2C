# Fjern hardkodede personer og firma-data

## What & Why
Drawer-eksempler, kommandopalett-treff, faktura-mottakere og
e-post-forhåndsvisning viser samme håndfull oppdiktede personer ("Anna
Bergersen", "Marius Olsen", "Henrik Vatn", "Solveig Eide") og
hardkodede selskap-detaljer ("Storgata 12, 0184 Oslo", "org.nr
928 142 502", "regnskap@royal-tan.no"). Dette gir admin-brukere et
falskt bilde av hva systemet inneholder, og om noen tar en skjermdump
ser det ut som ekte kunder.

## Done looks like
- `KommandoPalett` søker mot ekte `customers`/`orders`/`articles` via
  `/api/admin/search?q=...` istedenfor statiske strenger
- `OrdreDetalj` viser ekte ordre-data fra DB (denne siden får route
  fra task #03 hvis den ikke slettes)
- `EpostForhaandsvisningModal` viser ekte segment-mottaker-tall fra
  `customers WHERE segment = ?` og en faktisk mottaker fra topp-treffet
- `drawerData.ts` har ingen hardkodede `EIERE`-array; eierdata kommer
  fra `/api/admin/team`
- `fakturaMottakere.ts` slettes; faktura-mottakere kommer fra
  `org_settings.invoice_recipients`-felt
- Søk i hele admin-frontend etter "Anna Bergersen", "Solveig Eide",
  "Marius Olsen", "Henrik Vatn", "Silje Larsen", "royal-tan.no",
  "Storgata 12", "928 142 502" gir null treff

## Out of scope
- Bygge admin-team-administrasjon (kun lese-endepunkt for eiere)
- Endre seed-data i dev-DB (det kan godt være Anna Bergersen der —
  men ikke som hardkodet fallback i UI)

## Steps
1. **Bygg admin-søk-endepunkt** — `/api/admin/search?q=...&type=*`
   søker parallellt i kunder, ordrer, artikler, fakturaer.
   Returnerer maks 8 treff per type med felles formatert struktur.
2. **Live KommandoPalett** — Bytt hardkodede treff i
   `KommandoPalett.tsx` med `useQuery` (debounce 200ms).
3. **Live forhåndsvisning av e-post** — `EpostForhaandsvisningModal`
   tar `segmentId` og henter mottaker-tall + ett tilfeldig
   eksempel-navn fra `/api/admin/marketing/segments/:id/preview`.
4. **Slett hardkodede eier-arrays** — Fjern `EIERE` i `drawerData.ts`.
   Bygg `/api/admin/team`-endepunkt som returnerer faktiske admin-
   brukere med rolle.
5. **Slett `fakturaMottakere.ts`** — Lagre invoice-recipients i
   `org_settings`-tabellen. UI henter via `/api/admin/org-settings`.
6. **Verifiser via grep** — Endelig søk etter de syv navngitte
   strengene må gi null treff i `client/src/`.

## Relevant files
- `client/src/pages/admin/_shell/KommandoPalett.tsx`
- `client/src/pages/admin/_shell/EpostForhaandsvisningModal.tsx:34`
- `client/src/pages/admin/_shell/drawerData.ts:289`
- `client/src/pages/admin/_shell/fakturaMottakere.ts`
- `client/src/pages/admin/_shell/OrdreDetalj.tsx`
- `shared/schema.ts`
