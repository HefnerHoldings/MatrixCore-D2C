# Bygg ut admin med overlegg, byggere, detaljer og system-flyter

## What & Why
Etter en helhetlig design-revisjon mangler admin-tavla seks kategorier av flater for å gi et komplett bilde av hvordan plattformen faktisk fungerer i bruk. I dag har vi 48 sider på rad 1-5 — men ingen viser hva som skjer NÅR man klikker en knapp. Det skal denne utbyggingen rette på, slik at tavla viser:

1. **Pop-up vinduer (modaler & drawere)** som åpnes fra knapper på eksisterende sider — Ny-ordre, Ordre-detalj, Kunde-360, Refusjons-wizard, osv.
2. **Bygger-flater** for komplekse oppgaver — Segment-bygger, Automatiserings-bygger, E-post-flow-bygger, A/B-test, Rabatt, Produkt-import.
3. **Entitets-detalj-sider** — Ordre-detalj, Kunde-detalj, Produkt-detalj, Artikkel-detalj, Segment-detalj.
4. **Tverrgående overlegg** — Kommando-palett, Toast-stack, Bulk-velg-verktøyrad, Hjelp-tour, Hurtigtast-modal, Aktivitets-peek.
5. **Tilstand-varianter** — Tom-tilstand, Lasting (skeleton), Feil-tilstand, Tilgang-nektet, Stale-data-variant.
6. **System-flyter** — Onboarding-veiviser, Innlogging, 2FA, SSO, Faktura-PDF, Kvittering-mal, 404-side, Vedlikeholds-side.

Total: ~40 nye mockups som plasseres i 5 nye rader på tavla under den eksisterende admin-blokken.

## Done looks like
- 5 nye rader er lagt til på tavla under rad 5 (under y=23950), hver med rad-overskrift på norsk og iframe-mockups for hver flate.
- Hver pop-up/modal/drawer er en egen mockup-side med eget rute-navn under `admin-nerve-variants/`, slik at den lar seg åpne i preview og embedde som iframe-shape.
- Brukeren kan se på tavla hvilken side et overlegg "tilhører" via en kort tekst-shape eller pil mellom forelder og overlegg.
- Alle nye mockups bruker norsk Bokmål, kun de tillatte Unicode-glyfene, realistisk Ditt Produkt-data (Anna Bergersen, Marius Olsen, Self-Tan Mousse Light, NOK, Vipps, Klarna, royal-tan.no/.se/.dk), og default-export matcher filnavn.
- Type-sjekk for `mockup-sandbox` er ren etter at alt er lagt til.
- Ingen endringer i `_shell.tsx`, ingen endringer i de 48 eksisterende sidene, ingen endringer i hovedapp.

## Out of scope
- Funksjonell logikk eller datapersistens — alt er statiske mockups.
- Endring av eksisterende 48 admin-sider (de skal stå urørt — vi LEGGER TIL nye sider, vi endrer ikke).
- Modifisering av `_shell.tsx` (skal kun importeres fra, ikke endres).
- Mobile/responsive varianter — alle nye mockups er desktop-bredde i 1280×900-rammer.
- Endringer i hovedapp (`client/`, `server/`, `shared/`).
- Faktiske tastatur-snarvei-handlere eller hover-states — kun visuelle representasjoner.

## Steps

1. **Kanvas-layout og rad-rammeverk** — Plasser 5 nye rad-overskrifter med tekst-shapes på y=24350, 25500, 26650, 27800, 28950, 30100. Pre-allokér iframe-posisjoner: hver rad starter på y=24450/25600/26750/27900/29050/30200, hver iframe er 1280×900 ved x=16000+c·1380 for kolonne c. Dette gir tavla en visuell struktur før mockups begynner å fylle plassene.

2. **Pop-up vinduer (modaler & drawere) — rad 6** — Bygg 9 mockups som hvert representerer et overlegg som åpnes fra en knapp på en eksisterende side. Listen: Ny-ordre-modal (fra Ordre `+ Ny ordre`), Ordre-detalj-drawer (fra Ordre rad-klikk), Kunde-360-drawer (fra Kunder rad-klikk), Refusjons-wizard (fra Refusjoner `Refunder`), Kampanje-wizard (fra Markedsplassen `+ Ny kampanje`), Bulk-opplaster-modal (fra Mediebibliotek `⊕ Last opp`), Webhook-skaper-modal (fra Webhooks `+ Ny webhook`), Artikkel-editor-fullskjerm (fra Artikler `Rediger`), E-post-forhåndsvisning-modal (fra E-post-flows `Forhåndsvis`). Hver mockup viser overlegget komplett med backdrop, header med tittel + lukke-knapp, formfelt/innhold, og bunn-rad med handlinger. For drawere: høyre-side slide-in-effekt vist som rektangel mot høyre side av en falmet forelder-side. Plasser 9 iframes på rad 6 i kolonner 0-8.

3. **Tverrgående overlegg & bygger-flater — rad 7** — Bygg 11 mockups: 6 tverrgående overlegg (Kommando-palett `Ctrl K`, Toast-stack med 3 toaster, Bulk-velg-verktøyrad, Hjelp-tour med uthevet område, Hurtigtast-modal med komplett snarvei-liste, Aktivitets-peek-sidepanel) i kolonner 0-5, og 5 bygger-flater (Segment-bygger med visuelle if-this-then-that-noder, Automatiserings-bygger med drag-drop-noder trigger→vilkår→handling, E-post-flow-bygger med tidslinje send→vent→grein, A/B-test-oppsetter, Rabatt-skaper med kasse-forhåndsvisning) i kolonner 6-10. For bygger-flatene: noder vises som rektangler koblet med SVG-piler (statisk).

4. **Entitets-detalj-sider — rad 8** — Bygg 5 detalj-sider med samme mønster som eksisterende `KampanjeDetalj.tsx`: Ordre-detalj (tidslinje, shipping, refunder-historikk, kommunikasjons-tråd), Kunde-detalj (360-profil med livstidsverdi, alle ordre, segmenter, e-post-engasjement, notater), Produkt-detalj (variant-matrix, lager-historikk, anmeldelser, salg-trend, prisendring-historikk), Artikkel-detalj (versjons-historikk, AI-bidrag-spor, SEO-skår-utvikling, kommentarer), Segment-detalj (medlems-liste, overlapp-Venn-diagram med andre segmenter, eksport-knapp). Plasser 5 iframes på rad 8 i kolonner 0-4. Hver bruker `NerveShell` med riktig hub-nav.

5. **Tilstand-varianter — rad 9** — Bygg 5 mockups som viser samme side i forskjellige tilstander: Ordre-tom-tilstand (ingen ordre enda — onboarding-CTA "Slik kommer du i gang"), Kunder-lasting-skeleton (grå plassholder-rader), Mediebibliotek-feil-tilstand ("Kunne ikke laste — prøv igjen" + retry-knapp), MatrixCorePanel-tilgang-nektet ("Du har ikke tilgang — be om tilgang"-modal-trigger), SyncLogg-stale-data-banner ("Data er 4t gammelt — synk på nytt"-banner over normal innhold). Plasser 5 iframes på rad 9 i kolonner 0-4.

6. **System-flyter — rad 10 (og rad 11 ved behov)** — Bygg 8 system-sider: Onboarding-veiviser (4-stegs first-time-setup: koble Shopify → importer produkter → sett brand → inviter team, vist som horisontal stepper), Innlogging (e-post + passord + SSO-knapper Google/Apple), 2FA-skjerm (6-sifret kode-input + back-up-koder-link), SSO-konfig (admin-side for SAML-oppsett), Faktura-PDF-mal (hvordan en utskrevet faktura ser ut, papir-format), Kvittering-mal (e-post-versjon av ordrebekreftelse), 404-side (royal-tan-tema, "Siden finnes ikke" + tilbake-til-admin-knapp), Vedlikeholds-side ("Tilbake om 15 min" + status-link). Plasser 8 iframes — kolonner 0-7 på rad 10, eller del på rad 10 (kolonner 0-5) og rad 11 (kolonner 0-1).

7. **Annotasjon-piler & rad-overskrifter** — Legg til norske rad-overskrift-tekster: "OVERLEGG — modaler & drawere som åpnes fra knapper (9)", "OVERLEGG & BYGGERE — tverrgående verktøy (11)", "ENTITETS-DETALJ — drill-down for én post (5)", "TILSTAND-VARIANTER — tomme/feil/lasting/stale (5)", "SYSTEM-FLYTER — onboarding, innlogging, faktura (8)". I tillegg: legg inn små grå tekst-shapes mellom forelder-side og overlegg som sier "fra Ordre `+ Ny ordre`" osv., slik at koblingen er åpenbar uten faktiske SVG-piler.

8. **Type-sjekk og opprydding** — Kjør type-sjekk og fjern eventuelle feil. Sørg for at ingen ulovlige Unicode-glyfer er smuglet inn (kjør et grep for vanlige "skumle" tegn: ✕, ⌘, ↗, ↑, ↓, ⋮, →, ‐). Verifiser at hver ny mockup er rutet i preview-server (de plukkes opp automatisk hvis de er i `admin-nerve-variants/`-mappen og har default-export). Bekreft alle nye iframes lastes uten feil i preview-server.

## Konvensjoner og begrensninger

- **Språk:** Norsk Bokmål overalt. Ingen engelsk i UI-tekst.
- **Tillatte Unicode-glyfer (kun disse):** `◧ ≡ ◎ ↻ ▤ ✓ ✉ ◐ ★ ◈ $ ⊕ ⌕ ⌂ ⚙ ◉ ◇ ◔ ⊙ ▦ ▣ → ✎ ◯ ● ! % ↶`. Ingen andre piler, ingen kryss, ingen kommando-symboler, ingen punkt-menyer.
- **Imports:** Kun fra `"./_shell"`. Ikke endre `_shell.tsx`.
- **Default-export:** må matche filnavn (f.eks. `OrdreDetaljDrawer.tsx` eksporterer `OrdreDetaljDrawer`).
- **data-testid** på hvert interaktivt element: `{action}-{target}` for klikk-bare, `{type}-{content}` for dynamisk innhold.
- **Realistisk data:** Anna Bergersen, Marius Olsen, Solveig Eide, Henrik Vatn, Ingrid Halvorsen, Lars Pedersen, Self-Tan Mousse Light, Bronze Glow Drops, Express Bronze Tan, NOK, Vipps, Klarna, MobilePay, royal-tan.no/.se/.dk/.fi.
- **Ramme:** Nye mockups som er fullskjerms-overlegg eller heile sider bruker `NerveShell` med riktig hub. Modal/drawer-mockups som viser overlegget OVER en falmet forelder-side kan vises som dedikert komponent uten `NerveShell`-shell — bare en falmet bakgrunns-stripe + selve overlegget.
- **Kanvas-allokering (faste y-koordinater for å unngå kollisjon):**
  - Rad 6: rad-overskrift y=24350, iframes y=24450
  - Rad 7: rad-overskrift y=25500, iframes y=25600
  - Rad 8: rad-overskrift y=26650, iframes y=26750
  - Rad 9: rad-overskrift y=27800, iframes y=27900
  - Rad 10: rad-overskrift y=28950, iframes y=29050
  - Rad 11 (ved behov): rad-overskrift y=30100, iframes y=30200
  - Iframe-størrelse: 1280×900. Kolonne c starter på x = 16000 + c·1380.
- **Type-sjekk:** `cd artifacts/mockup-sandbox && npx tsc --noEmit -p tsconfig.json` må returnere uten feil.

## Relevant files
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/_shell.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KampanjeDetalj.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KildeDetalj.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Ordre.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KundeVerkstedet.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Refusjoner.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Webhooks.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/EpostFlows.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Mediebibliotek.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Artikler.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MarkedsPlassen.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MatrixCorePanel.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/SyncLogg.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/GlobalSok.tsx`
