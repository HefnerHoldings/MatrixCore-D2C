# Global søk (Cmd+K)

## What & Why
Admin-panelet mangler en global søkefunksjon for raskt oppslag på tvers av moduler. En Cmd+K-dialog lar brukeren navigere, søke etter ordrer/kunder/artikler, og utføre handlinger uten å klikke gjennom menyen.

## Done looks like
- Cmd+K (eller Ctrl+K) åpner en søke-overlay uansett hvor i admin-panelet brukeren er
- Søkefeltet støtter fritekst og viser resultater gruppert: Navigasjon (alle seksjoner/undersider), Ordrer (telefon/e-post/ID), Artikler (tittel/slug), Kunder (navn/telefon)
- Navigasjonsresultater er umiddelbare (filtrert lokalt), mens data-resultater henter fra API med debounce
- Enter eller klikk navigerer til valgt resultat og lukker dialogen
- Esc lukker dialogen
- Nylige søk huskes i localStorage (siste 5)
- Admin design-regler overholdes: stone palette, ingen rounded-xl, flat design

## Out of scope
- Søk i offentlige sider (kun admin)
- Avansert filtrering/facets
- Fuzzy matching på serversiden

## Tasks
1. **Søke-API endepunkt** — Opprett `GET /api/admin/search?q=...` som søker i ordrer (telefon, e-post, ID), artikler (tittel, slug), og kunder (navn, telefon) med LIMIT 5 per kategori.
2. **Cmd+K dialog-komponent** — Bruk eksisterende `CommandDialog` fra cmdk-primitiven. Legg til keyboard listener i AdminDashboard-roten. Vis navigasjonsgruppe (alle seksjoner/undersider fra mainNavItems + SECTION_SUB_ITEMS), og en dynamisk søkegruppe med debounced API-kall.
3. **Resultatnavigasjon** — Koble valg av søkeresultat til riktig navigasjon: seksjoner setter activeTab/subSection, ordrer åpner OrderDetailDialog, artikler åpner ArticleStudio.

## Relevant files
- `client/src/pages/admin/index.tsx:84-130,433-470,492-582`
- `client/src/components/ui/command.tsx`
- `server/routes/admin.ts`
