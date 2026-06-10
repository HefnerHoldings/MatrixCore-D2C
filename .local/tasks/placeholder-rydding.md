# Rydd TODO og placeholder-tekster

## What & Why
~28 forekomster av "TODO", "FIXME", "Kommer snart", "Placeholder", "Ikke implementert" i `client/src/pages/admin/_shell/`. Dette inkluderer deaktiverte CSV/PDF-eksport-knapper i `InntektsPrognose.tsx`, "Kommer snart"-seksjoner i `CookieBannerEditor.tsx`, placeholder-rapporter i `NattRapporter.tsx` og bulk-generering i `GavekortAdministrasjon.tsx`. Skal enten implementeres minimalt eller skjules helt — admin skal ikke se placeholder-tekst.

## Done looks like
- Ingen "TODO"/"FIXME"/"Kommer snart"/"Placeholder"-tekster synlige i admin-UI
- Knapper som ikke fungerer er enten implementert eller fjernet (ikke deaktivert med "kommer snart")
- `NattRapporter.tsx` viser enten ekte rapport-liste eller skjules helt fra menyen
- `GavekortAdministrasjon.tsx` bulk-generering: enten fungerer eller fjernes
- `CookieBannerEditor.tsx` preview-iframe: enten implementert eller fjernet
- `InntektsPrognose.tsx` eksport-knapper: minimal CSV-eksport implementert (PDF kan utsettes med skjult knapp)

## Out of scope
- Stor-feature-utvikling (full PDF-eksport, full bulk-generering osv.)
- Endring av menystrukturen utover å skjule tomme tabs
- Oversettelser

## Steps
1. **Inventarisering** — Skann `client/src/pages/admin/_shell/` for alle placeholder-strenger og lag liste over hvert funn med beslutning: implementer minimalt / fjern knapp / skjul tab.
2. **CSV-eksport** — Implementer enkel CSV-blob-download for `InntektsPrognose.tsx` (PDF-knappen skjules).
3. **Skjul tomme features** — `NattRapporter.tsx`, bulk-gavekort, cookie-preview: fjern UI-element eller skjul under feature-flag som er av by default.
4. **Verifisering** — Søk på nytt etter "TODO|Kommer snart|Placeholder|Ikke implementert" i `_shell/` — skal være 0 brukervendte treff.

## Relevant files
- `client/src/pages/admin/_shell/InntektsPrognose.tsx`
- `client/src/pages/admin/_shell/CookieBannerEditor.tsx`
- `client/src/pages/admin/_shell/NattRapporter.tsx`
- `client/src/pages/admin/_shell/GavekortAdministrasjon.tsx`
- `client/src/pages/admin/_shell/Integrasjoner.tsx`
