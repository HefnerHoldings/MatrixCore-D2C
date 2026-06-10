# GSC-tilkobling — Live OAuth og Dashboard

## What & Why
Google Search Console API er aktivert og OAuth-credentials er konfigurert. Nå må OAuth-flyten testes og forbedres, og GSC-dashboardet i SEO-seksjonen utvides med historisk trendvisning (måned-over-måned), paginering for store datamengder, og automatisk re-auth ved ugyldig refresh_token.

## Done looks like
- "Koble til GSC"-knappen i admin starter OAuth-flyten, henter autorisasjonskode fra Google, og lagrer tokens i databasen
- GSC-dashboardet viser reelle søkeord, klikk, visninger, CTR og gjennomsnittlig posisjon fra betakaroten.plus
- "Quick Wins"-seksjonen identifiserer søkeord nær side 1 og søkeord med lav CTR
- URL-inspeksjon viser indekseringsstatus for artikler
- Historisk sammenligning: denne måneden vs. forrige måned for klikk og posisjoner
- Paginering i ytelsestabellen (20 rader per side)
- Hvis refresh_token er ugyldig, vises en tydelig "Re-koble"-knapp i stedet for skjulte feilmeldinger

## Out of scope
- Automatisk artikkeloptimalisering basert på GSC-data (fremtidig)
- GSC-data i mobilportalen

## Tasks
1. **Teste og validere OAuth-flyten** — Sikre at /api/auth/gsc/authorize genererer riktig URL med scope for Search Console, og at callback lagrer access_token + refresh_token.
2. **Legge til GSC_SITE_URL** — Sette GSC_SITE_URL=https://betakaroten.plus som miljøvariabel, og bruke den i alle API-kall.
3. **Historisk trendvisning** — Hente 2 perioder (siste 28 dager vs. 28 dager før det) og vise endring i prosent for klikk, visninger og posisjon.
4. **Paginering i ytelsestabellen** — Legge til klient-side paginering med 20 rader per side i GSCDashboard.
5. **Re-auth håndtering** — Detektere ugyldig refresh_token (401-respons) og vise en "Re-koble Google Search Console"-knapp i dashboardet.
6. **Synk-indikator** — Vise "Sist synkronisert: [tidspunkt]" og en manuell "Synk nå"-knapp.

## Relevant files
- `server/google-search-console.ts`
- `server/routes/marketing.ts:627-850`
- `client/src/components/admin/SEOAuditTab.tsx`
- `shared/schema/system.ts`
- `server/storage/system.ts`
