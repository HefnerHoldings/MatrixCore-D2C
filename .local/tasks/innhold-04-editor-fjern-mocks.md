# ArtikkelEditor — fjern mock-svakheter, bruk ekte kvalitets-data

## What & Why
`ArtikkelEditorFullskjerm.tsx` har et hardkodet `detaljerByArtikkel`-dictionary med "kvalitetScore", "svakheter" og "sistLagret" for ID 0–4. Editoren faller tilbake til ekte data via `useArticle` for ekte UUID-er, men kvalitets-panelet til høyre er fortsatt mock-drevet.

## Done looks like
- Kvalitets-panelet til høyre i editoren leser fra samme aggregat som `KvalitetsDashboard` (novelty + svakhets-flagg)
- Mock-eksempelartiklene "0".."4" fjernes — editoren krever en ekte artikkel-ID
- "Sist lagret"-tid kommer fra `articles.updatedAt`
- Svakhets-flagg (manglende alt-tekst, mangler intern lenke, lav lesetid) genereres dynamisk
- Eksisterende verktøy-bar og AI-skriv-knapp uendret

## Out of scope
- Ny WYSIWYG-editor
- Endre kvalitets-algoritmen

## Steps
1. **Aggregat-API** — Finn eller utvid endepunkt som returnerer kvalitetsskår + svakhets-liste for én artikkel.
2. **Hook** — `useArticleQuality(articleId)` med React Query.
3. **Erstatt mock** — Slett `detaljerByArtikkel` og `standardAvsnitt`. Render kvalitets-panelet fra hook.
4. **Tom-tilstand** — Hvis artikkel-ID ikke er UUID, vis "Velg en artikkel for å begynne".
5. **Test** — Snapshot/integrasjon for kvalitets-panel med kjent artikkel.

## Relevant files
- `client/src/pages/admin/_shell/ArtikkelEditorFullskjerm.tsx`
- `client/src/pages/admin/_shell/KvalitetsDashboard.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/content-articles.ts`
