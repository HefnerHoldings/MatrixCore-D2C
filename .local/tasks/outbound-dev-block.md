# Blokkér utgående kommunikasjon i dev-modus

## Mål

Sikre at ingen e-post, SMS eller push-varsler sendes til ekte kunder/mottakere
mens systemet kjører i Replit dev-miljø. Systemet skal logge hva som *ville*
blitt sendt (slik at man kan inspisere innholdet), men aldri kalle Resend/Twilio/
webpush-API-et for reelle meldinger.

## Løsning

Legg til én miljøvariabel-guard: `BLOCK_OUTBOUND_COMMS=true`.

Når denne er satt, stopper alle tre kanalene sendet i det siste mulige øyeblikket
(rett før API-kallet) og logger en `[OUTBOUND BLOCKED]`-advarsel til konsollen.
Communication_logs og sms_log skrives fremdeles, men med status `"blocked_dev"`
i stedet for `"sent"` — slik at admin kan se hva *ville* blitt sendt.

## Filer som endres

### `server/email.ts`

I `logAndSend()` (linje ~117), FØR `client.emails.send()`:

```ts
if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
  console.warn(`[OUTBOUND BLOCKED] E-post ikke sendt (dev-modus) → ${options.to} | ${options.subject}`);
  await logCommunication({ ..., status: "blocked_dev" });
  return null;
}
```

### `server/sms.ts`

I `sendTwilioMessageWithLog()` (linje ~33), FØR `client.messages.create()`:

```ts
if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
  console.warn(`[OUTBOUND BLOCKED] SMS ikke sendt (dev-modus) → ${args.to}`);
  // skriv sms_log-rad med status "blocked_dev"
  return { sid: "blocked_dev", status: "blocked_dev" };
}
```

I `sendSmsRaw()` (linje ~119), tilsvarende:

```ts
if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
  console.warn(`[OUTBOUND BLOCKED] SMS (raw) ikke sendt → ${toFormatted}`);
  return { providerSid: null };
}
```

### `server/routes/marketing-orchestration.ts`

Rundt `webpush.sendNotification()` (~linje 593):

```ts
if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
  console.warn(`[OUTBOUND BLOCKED] Push-varsel ikke sendt (dev-modus)`);
  continue; // eller return
}
```

## Environment-variabel

Legg til i Replit Secrets (via environment-secrets-skill):

```
BLOCK_OUTBOUND_COMMS=true
```

Dette er den eneste endringen som trengs for å aktivere blokken. Å fjerne
variabelen (eller sette den til `false`) skrur blokken av — f.eks. i produksjon.

## Ferdighetskriterier

- `BLOCK_OUTBOUND_COMMS=true` satt i miljøet.
- Ingen kall til `resend.emails.send()`, `twilio.messages.create()` eller
  `webpush.sendNotification()` utføres.
- Server-konsollen viser `[OUTBOUND BLOCKED]`-meldinger med mottaker og type.
- Communication_logs viser meldingen med status `"blocked_dev"` (synlig i
  admin-panelet under Kommunikasjonslogg).
- Tester som mocker disse funksjonene forblir upåvirket.
