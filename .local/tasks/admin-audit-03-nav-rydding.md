# Rydd opp i nav-lenker og foreldreløse sider

## What & Why
Sidebar-elementene "CSV-import", "Kilder" og "Segmenter" er døde lenker
(noop eller manglende route). Hjelp-knappen åpner ikke `HjelpTour`. Ni
sider er bygget i `_shell/` men har ingen route i `_routes.ts`, så de
kan aldri nås. `IntegrationsTab.tsx` (eldre, brukt fra `Innstillinger`)
overlapper helt med den nye `Tjenester.tsx`. Dette gir admin-brukere et
rotete inntrykk og koden samler død gjeld.

## Done looks like
- Klikk på "CSV-import", "Kilder" og "Segmenter" i sidebar enten åpner
  riktig side eller er helt fjernet (ingen død lenke)
- Hjelp-knappen i top-rail åpner `HjelpTour`-overlay
- Ni foreldreløse sider er enten registrert i `_routes.ts` (med
  navigerbar lenke i sidebar) eller slettet
- `IntegrationsTab` er fjernet og `Innstillinger` lenker til
  `/admin/koblinger/tjenester` istedenfor å embedde duplikat
- Kapteinens ingress-sjekk: ingen sidebar-element har lenger
  `kind: "noop"` i `navBridge.ts`

## Out of scope
- Komplett re-design av sidebar-grupperingen
- Migrere "Segmenter"-funksjonalitet hvis vi velger å fjerne lenken

## Steps
1. **Bestem skjebnen til hver foreldreløs side** — Gå gjennom listen og
   merk hver som "behold + registrer route" eller "slett". Default:
   slett hvis det allerede finnes en drawer-versjon. Behold:
   `ArtikkelEditorFullskjerm` (gir verdi som fullskjerm-modus).
2. **Map opp eller fjern noop-lenker** — Legg til riktig
   `kind: "hubPage"`-mapping for `import`, `kilder`, `seg` i
   `navBridge.ts` hvis sidene skal eksistere. Hvis ikke: fjern dem fra
   `koblingerNav()`/`nettbutikkNav()`.
3. **Koble HjelpTour til hjelp-knappen** — Importér og åpne
   `HjelpTour`-overlay fra hjelp-knappen i `_shell.tsx`. Lagre tour-state
   i localStorage så den ikke kommer opp hver gang.
4. **Fjern IntegrationsTab-duplikatet** — Slett
   `client/src/components/IntegrationsTab.tsx`. I `InnstillingerTab.tsx`
   bytt "integrasjoner"-fanen til en redirect/lenke til
   `/admin/koblinger/tjenester`.
5. **Bekreft ingen brutte importer** — TypeScript-kompilering må gå
   gjennom. Klikk gjennom alle hub-er og verifiser at sidebar er ren.

## Relevant files
- `client/src/pages/admin/navBridge.ts:142,146`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx:93`
- `client/src/pages/admin/_shell/HjelpTour.tsx`
- `client/src/pages/admin/_shell/ArtikkelDetalj.tsx`
- `client/src/pages/admin/_shell/ArtikkelEditorFullskjerm.tsx`
- `client/src/pages/admin/_shell/BulkOpplasterModal.tsx`
- `client/src/pages/admin/_shell/IdentitetsGraf.tsx`
- `client/src/pages/admin/_shell/KundeDetalj.tsx`
- `client/src/pages/admin/_shell/OrdreDetalj.tsx`
- `client/src/pages/admin/_shell/ProduktDetalj.tsx`
- `client/src/pages/admin/_shell/SyncLoggStaleData.tsx`
- `client/src/components/IntegrationsTab.tsx`
- `client/src/components/admin/InnstillingerTab.tsx:6,45`
