# Front-provisjonering: setup-wizard, custom domene, brand-kit

## What & Why
For å bli en reell plattform der nye fronter (kunde-merker, partner-fronter, sub-merker) kan settes opp uten utvikler, må vi gi admin en ekte provisjonerings-flyt: én wizard som bygger en ny front fra grunnen av (firma-info, branding, betalings-leverandører, regnskaps-connector, e-post-domene, første sider) og kobler den til et eget domene. Dette gjør "+ Ny front"-knappen i site-switcheren reell.

## Done looks like
- Ved klikk på "+ Ny front" i site-switcher åpnes wizard på 6 steg: Firma → Domene → Design → Betalinger → Mail/SMS → Kobling til regnskap
- Hvert steg kan hoppes over (med tydelig "fortsett senere"-status) og gjenopptas
- Ved fullføring eksisterer ny front med eget slug, eget admin-kontekst, og er valgbar i site-switcheren
- Custom domene-steg lar admin skrive domene, viser DNS-instruksjoner (A/CNAME-pekere), og tester at DNS peker riktig før sertifikat-utstedelse
- SSL-sertifikat utstedes automatisk via Let's Encrypt så snart DNS er verifisert (ACME-klient eller stub som registrerer i en utstedelses-kø)
- Admin-domene per front (admin.kunde.no) kan også settes opp i samme flyt (hvit-merket admin)
- Brand-kit-eksport-knapp på hver front genererer ZIP med logo (alle størrelser/varianter), farge-palett, font-spesifikasjon, e-post-template-eksempler og branding-guidelines som PDF
- Onboarding-checklist på ny front viser hva som er gjort og hva som mangler, med "fortsett her"-knapp per uferdig steg

## Out of scope
- Ekte hvit-merket innloggings-side (bare logo/farge i admin holder for v1)
- Tenant-fakturering — egen bolk
- Auto-import av eksisterende WooCommerce-data — Setup-wizard har bare manuell start

## Steps
1. **Utvid front-skjema** — Legg til felt: `customAdminDomain`, `sslStatus` (pending/verifying/active/failed), `sslCertExpiresAt`, `provisioningProgress` (JSONB med steg-status), `whiteLabelConfig` (JSONB med admin-logo, admin-farge, admin-favicon).
2. **Domene-verifiserings-tjeneste** — Backend som mottar domene, sjekker DNS-pekere mot vår IP/CNAME, bekrefter eierskap. Returnerer status så frontend kan polle.
3. **SSL-utstedelses-tjeneste** — ACME-klient (Let's Encrypt) som ber om sertifikat når DNS verifisert. I første versjon kan dette stubes som "registrert i utstedelses-kø" og en cron-jobb kjører faktisk acme-flyt.
4. **Setup-wizard-utvidelse** — Bygg ut eksisterende `SetupWizard.tsx` med de 6 stegene. Lagre fremdrift løpende. Hvert steg er en separat komponent som kan testes.
5. **Brand-kit-eksport** — Backend-tjeneste som leser theme + logo + tekst-eksempler og genererer ZIP. Bruker eksisterende object-storage for midlertidig lagring og signert nedlasting.
6. **Onboarding-checklist** — Komponent på MatrixCore-dashboard for nye fronter som viser hva som mangler. Skjules når 100% ferdig.
7. **Integrasjon med site-switcher** — "+ Ny front"-knappen åpner wizarden i en overlay; ved fullføring legger ny front seg i switcher-listen og brukeren kan bytte til den umiddelbart.
8. **Tester** — Dekk: domene-verifisering (mock DNS), wizard-steg-validering, brand-kit-generator (verifiser ZIP-innhold), SSL-status-state-machine.

## Relevant files
- `client/src/pages/admin/_shell/SetupWizard.tsx`
- `client/src/pages/admin/_shell/Fronter.tsx`
- `client/src/pages/admin/_shell/OrgProfil.tsx`
- `client/src/pages/admin/_routes.ts`
- `server/middleware/front.ts`
- `server/services/front-resolver.ts`
- `shared/schema/fronts.ts`
