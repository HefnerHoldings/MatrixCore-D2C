# Rollesystem med granulær tilgangsstyring

## What & Why
Admin har kun to roller (admin/superadmin). I praksis trenger ulike brukere ulik tilgang — en innholdsprodusent trenger ikke se svindeldata, og en markedsfører trenger ikke redigere systeminnstillinger. Et granulært rollesystem gir bedre sikkerhet og enklere samarbeid.

## Done looks like
- **Nye roller:** Admin (full tilgang), Redaktør (innhold + SEO), Markedsfører (kampanjer + analyse + målgrupper), Leser (kun visning, ingen redigering)
- **Tilgangskontroll per seksjon:**
  - Sidebaren viser kun seksjoner brukeren har tilgang til
  - API-endepunkter sjekker rolle før de returnerer data
  - Knapper for handlinger (slett, rediger, publiser) skjules for roller uten tilgang
- **Brukeradministrasjon:**
  - Rollevalg ved opprettelse av ny bruker (dropdown med alle roller)
  - Superadmin kan endre andres rolle
  - Innlogget bruker ser sin egen rolle i headeren
- **Kompatibilitet:** Eksisterende admin-brukere beholder full tilgang. Nye roller er additive.

## Out of scope
- Per-artikkel tilgangskontroll (alle redaktører ser alle artikler)
- Egendefinerte roller (kun de 4 forhåndsdefinerte)
- Rolle-basert filtrering av dashboard-data

## Tasks
1. **Rolle-definisjon og middleware** — Definer rolletillatelser som en mapping: rolle → tillatte seksjoner. Opprett `requireRole(roles[])` middleware i server/auth.ts. Oppdater eksisterende ruter til å bruke den nye middlewaren.
2. **Frontend tilgangskontroll** — Lag `usePermissions` hook som returnerer brukerens rolle og tillatelser. Filtrer sidebar-navigasjon basert på rolle. Skjul handlingsknapper brukeren ikke har tilgang til.
3. **Brukeradministrasjon UI** — Oppdater UsersTab med rollevalg-dropdown. Vis rolle-badge ved siden av brukernavn i headeren.

## Relevant files
- `server/auth.ts`
- `server/routes/admin.ts`
- `shared/schema.ts`
- `client/src/pages/admin/index.tsx:433-470`
- `client/src/components/admin/shared/UsersTab.tsx`
