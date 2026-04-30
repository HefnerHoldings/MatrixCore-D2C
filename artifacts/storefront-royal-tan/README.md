# Royal Tan storefront — placeholder for fysisk flytt

> Status: **IKKE flyttet ennå.** Royal Tan-fronten kjører fortsatt fra
> `client/src/` (hoved-Vite-appen i denne reposen). Denne mappen er
> reservert for når selve flyttejobben gjøres som en egen oppgave.

## Hvorfor mappen finnes nå

Task #487 etablerte fundamentet for å skille front fra admin:

- Kontrakt-laget under `/api/storefront/v1/*`
- Internt SDK `@matrixcore/storefront-sdk`
- Per-front feature-toggling via `front_feature_flags`
- En faktisk template-skeleton i `artifacts/storefront-template/`

Men Royal Tan har allerede 100+ sider og dyp integrasjon i hoved-appen.
Å flytte dem fysisk er en separat oppgave med egen risiko-vurdering — og
ble bevisst markert som drift fra Task #487 (se commit-meldingen og
`docs/architecture/14-front-vs-admin.md` punkt 7).

## Den faktiske Royal Tan-koden ligger her i reposen

| Område                  | Filsti i dag                                                 |
| ----------------------- | ------------------------------------------------------------ |
| Front-pages (publikum)  | `client/src/pages/*` (alt utenom `pages/admin/*`)            |
| Front-komponenter       | `client/src/components/*` (utenom `components/admin/*`)      |
| Theme/branding          | `client/src/theme/*`                                         |
| Tailwind-config         | `tailwind.config.ts` (delt mellom front og admin)            |
| Public-API-bruk         | `client/src/lib/api/*` — kaller fortsatt `/api/articles`,    |
|                         | `/api/order/create`, `/api/customer-portal/*` direkte        |

Kassen, produktsidene, kunde-portalen og alt annet sluttkunden ser kjører
fortsatt fra disse stiene. **Ikke rør Royal Tan-mappen før selve
flytte-oppgaven er på plan.**

## Hva flyttet ut KOMMER til å bety

Når flyttingen skjer (egen oppgave senere):

1. `cp -R` av relevante mapper fra `client/src/` til
   `artifacts/storefront-royal-tan/src/`.
2. Bytte ut alle `client/src/lib/api/*`-kall med
   `@matrixcore/storefront-sdk`.
3. Eget `vite.config.ts`, eget `package.json`, egen build/deploy.
4. Sett `VITE_FRONT_SLUG=royal-tan` i `.env`.
5. Hovedreposen (admin) eksponerer da KUN `/api/storefront/v1/*` og
   `/api/admin/*` — alle gamle public-endepunkter (`/api/articles`,
   `/api/order/create` osv.) sendes 410 Gone.

Det er ikke trivielt — men nå har vi et veikart i stedet for "et stort
React-tre".

## Flytte-oppskrift (fremtidig)

```
1. Lag denne mappen som kopi av artifacts/storefront-template/.
2. Flytt client/src/pages/{produkt,kategori,kasse,artikkel,kvittering,…}
   inn i src/pages/, behold filnavn.
3. Erstatt import.meta-stier som peker tilbake til admin-shellet.
4. Erstatt hver `fetch("/api/...")` med tilsvarende SDK-kall.
5. Test mot lokal admin: VITE_MATRIXCORE_BASE_URL=http://localhost:5000.
6. Sett opp egen Vite preview + build-kommando i package.json.
7. Deploy som egen tjeneste; pek royaltan.no på den nye fronten.
8. Send 410 Gone fra admin på alle gamle public-stier.
```
