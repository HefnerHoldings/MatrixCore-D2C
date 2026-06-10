# PostNord/Bring frakt-integrasjon

## What & Why
`server/routes/customer-portal.ts:1467` har en stub for fraktlapp-generering. For en ekte nettbutikk er fraktlapp-generering en blokkerende feature før lansering — uten dette må kjøpmannen manuelt opprette frakt for hver ordre. Implementer ekte integrasjon mot PostNord og Bring (begge er standard for norske nettbutikker).

## Done looks like
- Fra ordre-detaljvisning kan admin klikke "Generer fraktlapp" og få en ekte PDF/etikett tilbake fra PostNord eller Bring API.
- Frakttype, vekt og pakkestørrelse hentes fra produktdata + ordre-aggregat.
- Sporings-ID lagres på ordren og vises både i admin og i kundeportalen.
- Feilhåndtering: tydelig feilmelding hvis API-en feiler, retry-knapp, ingen kost-estimat-leakage.
- Test-modus mot sandbox-API før produksjon (bruk environment-secrets for nøkler).

## Out of scope
- Henting/last-mile-ruting (kun frakt fra avsender).
- Andre fraktselskaper (DHL, UPS, Helthjem).
- Returetikett-flow (egen task hvis prioritert).

## Steps
1. **Sett opp API-integrasjon** — Be om API-nøkler via environment-secrets (PostNord + Bring sandbox), implementer wrappers med rate-limit og retry.
2. **Erstatt stubben** — Bytt ut stubben i customer-portal.ts med ekte API-kall; lagre sporings-ID på ordren.
3. **UI-wiring** — Knappen "Generer fraktlapp" i ordre-detalj viser nå ekte etikett (PDF-nedlasting eller direkte print).
4. **Sporing i kundeportalen** — Vis sporings-link til kunden via e-post-template og kundeportal.
5. **Tester** — Mock API-svar i tester; sandbox-test mot ekte API før produksjon.

## Relevant files
- `server/routes/customer-portal.ts:1450-1500`
- `server/routes/orders.ts`
- `client/src/pages/admin/_shell/OrdreDetaljDrawer.tsx`
- `shared/schema/orders.ts`
