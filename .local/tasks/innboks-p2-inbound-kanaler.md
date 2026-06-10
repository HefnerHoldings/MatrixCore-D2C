# Innboks P2: Inbound e-post og SMS

## What & Why
Vi har kun utgående e-post (Resend) og SMS (Twilio). Kunden kan ikke svare og bli koblet tilbake til en eksisterende sak. En "innboks" som ikke kan motta meldinger er per definisjon ikke en innboks.

## Done looks like
- Kunde svarer på en utgående e-post → meldingen lander i riktig tråd i Kundeservice-innboksen innen 30 sekunder.
- Kunde svarer på en utgående SMS → samme oppførsel.
- Ny henvendelse uten match (ny e-post-adresse / ukjent telefon) → ny tråd opprettes med status `new` og kategori utledet via AI (gjenbruker `support.ts:aiMatchFaq`-mønsteret).
- Drawer viser inn- og utgående meldinger i tidsrekkefølge med tydelig retning.
- Auto-svar (out-of-office, "vi har mottatt din henvendelse") sendes idempotent ved ny tråd.

## Out of scope
- Live-chat-widget på storefront (egen vurdering senere).
- Voice / telefon-transkribering (Orb-transcribe finnes; senere task).
- AI-utkast på inbound (egen task — P4).

## Steps
1. **Resend inbound webhook** — Ny route `POST /api/webhooks/resend/inbound` som mottar Resend Inbound-payload (parsed body, from, to, subject, message-id, in-reply-to). Verifiser via Resend webhook-secret (samme mønster som eksisterende delivered/bounced-webhook). Match til tråd via In-Reply-To → `support_messages.providerMessageId`, fallback til (from + subject normalisert) siste 30 d.
2. **Twilio inbound webhook** — Ny route `POST /api/webhooks/twilio/sms-inbound` som mottar Twilio SMS-callback. Signatur-verifisering via `TWILIO_AUTH_TOKEN` (fail-closed som DLR-routen). Match via from-nummer mot tråder med samme kanal siste 14 d.
3. **Tråd-resolver** — Felles helper `resolveOrCreateThread({channel, fromAddress, subject, providerMessageId, inReplyTo, body})` som returnerer threadId. Oppretter ny tråd hvis ingen match, finner og oppdaterer `lastCustomerMessageAt` hvis match.
4. **AI-kategori-utledning** — Ved ny tråd: kall OpenAI gpt-4o-mini med subject + body for å sette `slaCategory` (ordre/retur/frakt/reklamasjon/annet) og `priority` (høy/medium/lav basert på sentiment + nøkkelord). Best-effort, fallback til "annet" + medium.
5. **Auto-kvittering** — Idempotent auto-svar ved ny tråd (én gang per tråd-id, lagres i `support_messages.metadata.autoAck=true`). Mal hentes fra `email-templates`-tabellen med kind=`support_auto_ack`.
6. **DNS / mottakerdomene** — Dokumenter MX-/SPF-/DKIM-oppsett for inbound-domenet (f.eks. `support@betakaroten.plus`) i `docs/architecture/03b-email-and-withdrawal.md`. Sett env-variabel `SUPPORT_INBOUND_DOMAIN`.
7. **Tester** — Webhook-signatur (positiv + negativ), tråd-match (In-Reply-To, fallback subject+from, ny tråd), auto-ack idempotens, AI-kategori med mocked OpenAI.

## Constraints
- Webhook-routes må være fail-closed på manglende signatur i prod (samme mønster som Twilio DLR).
- Inbound-payload kan inneholde phishing/spam — body sanitize før lagring; render alltid som tekst, aldri som HTML uten DOMPurify.
- Avhenger av `support_threads`/`support_messages` fra P1.

## Relevant files
- `server/routes/communication-log.ts:62-126`
- `server/routes/support.ts`
- `server/sms.ts`
- `server/email.ts`
- `docs/architecture/03b-email-and-withdrawal.md`
- `shared/schema/system.ts:1089-1126`
