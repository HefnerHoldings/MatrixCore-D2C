# Admin-opprydning — TODO-lekkasjer, alerts og småfeil

## Mål
Etter siste audit gjenstår tre konkrete UX-svakheter som er små hver for seg, men som synes for sluttbruker.

## Scope

### A. ArtikkelEditorFullskjerm — TODO-strenger lekker til UI
`client/src/pages/admin/_shell/ArtikkelEditorFullskjerm.tsx` har TODO-tekst i seed-content (linje 121, 192, 198, 221) som er ment for utvikling, men som vises i editoren også når den åpnes uten ekte UUID.

- Flytt TODO-strengene fra `avsnitt`-arrayet i `mockArticles` til `svakheter`-arrayet, så de vises i Kvalitets-AI-sidepanelet i stedet for i selve teksten.
- Utvid `sanitizeFixtureAvsnitt` til å fange TODO også midt i setninger (regex `/\bTODO[:\s]/i`).
- Legg til en banner "Demo-innhold — ikke for publisering" når editoren rendres med fixture-data.

### B. window.alert → useToast
To gjenværende `alert()`-kall:
1. `client/src/components/admin/ImageEditorModal.tsx:194`  
   `alert('Eksportert N formater til Object Storage!')` → `toast({ title: 'Eksport fullført', description: '...' })`
2. `client/src/pages/admin/_shell/_shell.tsx:737`  
   `window.alert('Bildet er for stort (maks 2 MB)...')` → `toast({ variant: 'destructive', title: 'For stort bilde', description: '...' })`

### C. SidebarPeek tom-tilstand
`AktivitetsPeek.tsx` (Sidebar Peek-demo) viser nå ekte audit-logger (#362), men hvis basen er tom rendres ingenting. Legg til tom-tilstand:
- Ikon + tekst "Ingen aktivitet siste 24 timer".
- "Vis full audit-logg"-lenke til `/admin/matrixcore/audit`.

(Dette er allerede i task #382 — denne tasken erstatter eller dekker den.)

## Akseptanse
- Åpne ArtikkelEditorFullskjerm uten UUID → ingen TODO-tekst i hovedinnholdet, banner synlig.
- Eksport av bilde → toast i stedet for system-popup.
- Last opp 3 MB logo → toast med rød variant.
- Tom audit-logg → tom-tilstand vises i AktivitetsPeek.

## Filer som berøres
- `client/src/pages/admin/_shell/ArtikkelEditorFullskjerm.tsx`
- `client/src/components/admin/ImageEditorModal.tsx`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_shell/AktivitetsPeek.tsx`
