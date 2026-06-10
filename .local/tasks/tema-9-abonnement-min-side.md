# Abonnement, billing, SSO, automatisering og Min side

## What & Why
Min side, abonnement, billing og SSO mangler ekte backend i flere flater. Denne tasken samler abo-renewals med ekte betaling, kunde-selvbetjening, ekte billing/SSO-data, automatiserings-flow-motor, og forbedringer på Min side (lojalitet, lenker, utlogging, tracking).

## Done looks like
- Abonnement-renewals tar ekte betaling via PSP-adapteren.
- Kunder kan selv-administrere abonnementet sitt på Min side.
- "Faser" og "Planer"-fanene i admin er fullt redigerbare.
- Faktura & abo-siden i admin viser ekte data fra et ekte billing/subscriptions-backend.
- SSO-siden viser ekte konfigurasjon fra et ekte SSO-backend.
- Automatiseringsbyggeren kan lagre og kjøre flows mot en ekte motor.
- Abo-tilbud vises i bekreftelses-e-post og på Min side.
- Min side-lenke sendes i kvittering for adresse- og abonnementsendringer; klikk måles.
- Dashbord husker valgt tidsrom mellom besøk; ROI-perioden kan eksporteres til CSV.
- Innloggede kunder kan logge ut fra header-menyen, med utlogging-bekreftelse i én delt komponent; sist-innlogget-tidspunkt trackes.
- Min side viser lojalitetsfremgang og rabatt.

## Out of scope
- Bytte av PSP eller ny SSO-protokoll utover det som finnes.

## Steps
1. **Renewals med ekte betaling** — Koble subscription-renewal-jobben til PSP-adapter (Stripe/Vipps); idempotente webhooks.
2. **Selvbetjening på Min side** — Pause/oppsigelse/adresse/betalingsmetode.
3. **Faser/Planer redigerbart** — Admin-CRUD med validering.
4. **Billing-backend** — Tabeller + API for abonnementer/fakturaer som driver Faktura & abo-siden.
5. **SSO-backend** — Lagre IdP-config; bruk i innlogging.
6. **Automatiserings-motor** — Persistens + kjøring av flows; trigger/action/condition.
7. **Abo-tilbud i e-post + Min side** — Render tilbud i Resend-mal og på Min side.
8. **Min side-lenke + tracking** — Inkluder lenke i kvitteringer; mål klikk.
9. **Dashbord-tilstand + CSV** — Lagre valgt tidsrom per bruker; CSV-eksport av ROI.
10. **Logout + lojalitet** — Header-utlogging, delt confirm-komponent, last-login-tracking; vis lojalitetsfremgang/rabatt.

## Relevant files
- `client/src/pages/min-side/`
- `client/src/pages/admin/billing*`, `client/src/pages/admin/sso*`, `client/src/pages/admin/automatisering*`
- `server/services/subscriptions*`, `server/services/payments*`

## Dekker forslag
#45, #46, #177, #178, #179, #196, #197, #198, #204, #205, #206, #211, #214, #215, #219
