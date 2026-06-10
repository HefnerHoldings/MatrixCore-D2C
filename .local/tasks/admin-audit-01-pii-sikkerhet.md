# Tett PII- og auth-hull i admin-API

## What & Why
Auditen avdekket fem konkrete sikkerhetshull der kunde-PII eller admin-data
kan hentes uten riktig tilgangskontroll. Disse må tettes før de utnyttes:
en angriper kan i dag massehente kundedata via telefonnummer-oppslag,
en vanlig admin (ikke superadmin) kan eksportere hele nyhetsbrev-listen
med PII, og webhook-replay kan tvinges til å bruke forfalsket data fra
request-body.

## Done looks like
- Telefonnummer-oppslag på offentlig endepunkt krever signert one-time-token
  fra checkout-flyten, ikke bare gyldig telefonnummer
- Abandoned-cart recover-token har utløpsdato og er bundet til e-post-hash
- Bulk-eksport av nyhetsbrev-mottakere krever superadmin (ikke vanlig admin)
- Faktura- og betalings-endepunkter sjekker at `req.user.frontId` matcher
  ressursens `frontId` før respons
- Webhook-replay aksepterer ikke lenger `mockKlarnaOrder` fra request-body
  i produksjonsmodus
- `maskedView` viser ikke siste 4 tegn for korte secrets (under 16 tegn)
- Kjøreverifisering: forsøk på å hente `/api/order/lookup` uten
  one-time-token returnerer 401, ikke kunde-PII

## Out of scope
- Generell tenant-/front-isolering på alle endepunkter (kun de fire navngitte)
- Oppdatert audit-loggføring av tilgangsforsøk (egen task)
- Redaksjon av eldre logg-filer som kan inneholde lekket data

## Steps
1. **Fjern uautentisert PII-eksponering** — Bytt `/api/order/lookup` og
   `/api/abandoned-cart/recover/:token` til å kreve enten en signert
   one-time-token eller pålogget kunde-sesjon. Token må ha utløp og
   binding til e-post-hash.
2. **Hev privilegium-krav for bulk-eksport** — Flytt newsletter-eksport
   bak `requireSuperAdmin`. Legg på rate-limit (maks ett kall per 5 min
   per bruker).
3. **Frontid-sjekk på faktura- og betalings-endepunkter** — Verifiser at
   admin-brukerens frontId matcher ressursens frontId før respons. Hvis
   admin er superadmin uten frontId, tillat alt.
4. **Strammere `maskedView`** — Vis kun maske ('•••') for secrets under
   16 tegn. Vurder også å maske `app_id` og `partner_id` i tillegg til
   nøkkelfelter med "key" i navnet.
5. **Slå av webhook-replay-mock i produksjon** — `mockKlarnaOrder` i body
   må ignoreres når `process.env.NODE_ENV === "production"`. I dev:
   logg en advarsel.

## Relevant files
- `server/routes/orders.ts:47,494`
- `server/routes/admin-users.ts:372`
- `server/routes/billing-admin.ts:52`
- `server/routes/payments.ts:340,416,464,511-520`
- `server/auth.ts:271,297`
- `server/routes.ts:100`
