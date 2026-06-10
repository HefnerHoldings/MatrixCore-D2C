---
title: Fiks 34 døde sidebar-klikk i admin
---
# Fiks døde sidebar-klikk: synk navigasjons-broa med faktiske ruter

## Problem
Sidebaren i admin har 33 lenker som ikke navigerer noe sted i dag.
Når en bruker klikker på dem, skjer det ingenting (klikket fanges,
men det finnes ingen URL-mapping). Sidene som lenkene burde åpne
finnes — de ligger i `client/src/pages/admin/_shell/` og er
registrert i `client/src/pages/admin/_routes.ts` — men selve
navigasjons-broa (`client/src/pages/admin/navBridge.ts`) mangler
oppslagene som binder klikk-id til URL.

Dette er årsaken til mange opplevde "knapper som ikke gjør noe"
i admin på tvers av nettbutikk, innhold, marked, koblinger og
matrixcore.

## Konkret liste over lenker som ikke virker

**Nettbutikk-huben (8 stk):**
- `tilbud` → "Tilbud / Drafts" (siden Tilbud.tsx finnes)
- `prislister` → "Prislister (B2B)"
- `innkjop` → "Innkjøps-ordrer"
- `bundles` → "Bundles & kit"
- `pris-import` → "Pris-import"
- `avstemming` → "PSP-avstemming"
- `tvister` → "Tvister"
- `mva-land` → "MVA per land"

**Innhold-huben (4 stk):**
- `tema` → "Tema"
- `blokker` → "Blokk-bibliotek"
- `kvalitet` → "Kvalitets-dashboard"
- `cmp` → "Cookie-banner"

**Marked-huben (5 stk):**
- `studio-ko` → "Render-kø"
- `push` → "Push-flows"
- `kryss` → "Kryss-kanal"
- `utboks` → "Utboks"
- `affiliates` → "Affiliates"

**Koblinger-huben (6 stk):**
- `regnskap` → "Regnskaps-system"
- `stripe` → "Betalinger · Stripe"
- `vipps` → "Betalinger · Vipps"
- `klarna` → "Betalinger · Klarna"
- `engine-tenants` → "Engine-tenants"
- `integrasjoner` → "Integrasjoner"

**MatrixCore-huben (10 stk):**
- `regnskap-rapport` → "Regnskaps-rapporter"
- `autobygger` → "Automatiserings-bygger"
- `workflows` → "Workflows"
- `gdpr` → "GDPR-saker"
- `backup` → "Backup"
- `innboks-makroer` → "Innboks-makroer/SLA"
- `kunnskapsbase` → "Kunnskapsbase"
- `setup` → "Setup-wizard"
- `fronts` → "Fronter"
- `temaer` → "Temaer"
- `funksjoner-per-front` → "Funksjoner per front"

(Totalt 33 saker, men `funksjoner-per-front` ble lagt til etter
opprinnelig telling, så endelig sum er 34.)

## Hva som må gjøres

Én logisk endring i én fil: `client/src/pages/admin/navBridge.ts`,
i konstanten `HUB_NAV_MAPS`.

For hver av de 34 id-ene over: legg til en linje under riktig
hub-blokk på formen
`<id>: { kind: "hubPage", hub: "<hub>", page: "<slug>" }`,
der `<slug>` er nøkkelen som allerede står i
`client/src/pages/admin/_routes.ts` under `HUB_ROUTES.<hub>.pages`.

Eksempel for `tilbud` i nettbutikk-blokken:
```ts
nettbutikk: {
  // ...
  tilbud: { kind: "hubPage", hub: "nettbutikk", page: "tilbud" },
  // ...
}
```

## Filer som berøres
- `client/src/pages/admin/navBridge.ts` (eneste endring)

## Akseptanse
- Hver av de 34 sidebar-lenkene navigerer til en ekte side når
  man klikker.
- URL-en blir `/admin/<hub>/<slug>` etter klikk.
- Sidebar-raden blir markert som aktiv på den nye siden.
- Ingen regresjon: eksisterende lenker fortsetter å virke som før.

## Ut av scope
- Endringer i selve sidene som lenkene peker til.
- Sletting av eventuelt overflødige sidebar-rader (eget arbeid).
- Ny styling, ny ikonografi.

## Hvorfor dette er én task og ikke 34
Alle 34 endringer er identiske i form (ett oppslag per id i samme
fil), de hører hjemme i samme commit fordi de løser samme rotårsak,
og det er trivielt å verifisere i én sittedel ved å klikke gjennom
sidebar-en etter endringen.