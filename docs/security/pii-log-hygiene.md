# PII-hygiene i logger

Denne sjekklisten dokumenterer rutiner for å hindre at kunde-PII (e-post,
telefon, recovery-/lookup-token) lekker til logger, og hvordan vi rydder opp
hvis det skjer. Bakgrunn: før Task #788 kunne uautentiserte kall til
`/api/order/lookup` og `/api/abandoned-cart/recover/:token` returnere PII; det
var risiko for at requests/responser havnet i applikasjons- og
request-logger.

## 1. Skanning og opprydning

### Skript: `scripts/scan-pii-logs.ts`

Skanner `.log` / `.ndjson` / `.jsonl` / `.txt` / `.out` / `.err`-filer under
`/tmp/logs`, `logs/` og `var/log/` (overstyrbart med `--root`). Mønstre som
plukkes opp:

| Type | Hvordan det maskeres |
|---|---|
| E-post (`alice@example.com`) | `al***@*******.***` |
| Telefon (≥ 8 sifre, valgfri `+xx`) | `***NN` (siste to sifre) |
| URL `…/api/abandoned-cart/recover/<token>` | `…/recover/[REDACTED_TOKEN]` |
| JSON-felter `"recoveryToken"` / `"recovery_token"` / `"lookupToken"` / `"lookup_token"` / `"token"` | `"<key>":"[REDACTED_TOKEN]"` |

Bruk:

```bash
# Bare rapport (default). Exit 1 hvis noe finnes — egnet for CI.
npx tsx scripts/scan-pii-logs.ts --report logs/pii-scan-report.json

# Maskér i samme fil. Originaler beholdes som *.prepii.bak.
npx tsx scripts/scan-pii-logs.ts --redact

# Slett hele linjer som matcher (med backup).
npx tsx scripts/scan-pii-logs.ts --delete-line

# Skann en ekstern aggregator-eksport.
npx tsx scripts/scan-pii-logs.ts --root /mnt/log-export --redact \
  --report logs/pii-scan-export.json
```

Exit-koder: `0` = ingenting funnet, `1` = funn, `2` = invokasjon/IO-feil
(inkludert per-fil lese-/skrivefeil — incident-response-kjøringer skal ikke
stille passere uleselige logger).

### Backup-håndtering ved `--redact` / `--delete-line`

Som standard skriver skriptet en kopi av originalen til `<file>.prepii.bak` før
in-place redaksjon. **Disse backup-filene inneholder fortsatt klartekst-PII**
og er kun ment som et kort verifikasjonsvindu. Etter at redaksjonen er
verifisert (diff `<file>` mot `<file>.prepii.bak`) skal backupene slettes:

```bash
# Verifiser én fil
diff /tmp/logs/app.log.prepii.bak /tmp/logs/app.log | head

# Slett alle backups under skannede roots når verifisert
find /tmp/logs logs var/log -name '*.prepii.bak' -print -delete
```

For produksjons-/incident-kjøringer der originalen ikke skal igjen på disk
(f.eks. fordi log-mountet er delt eller backes opp eksternt) — bruk
`--no-backup`. Da skrives kun den scrubbede utgaven, og verifikasjon må gjøres
mot rapporten i stedet.

### Når skal det kjøres?

- Etter at en sårbarhet a la Task #788 er lukket: kjør i `--redact` mot alle
  log-stores som kan ha mottatt trafikk i sårbarhetsvinduet.
- Som engangs-bakgrunnsjobb før logger eksporteres ut av plattformen
  (support-bundle, samarbeidspartner, etc.).
- Som CI-gate (`--dry-run`) på ev. innsjekkede sample-/fixture-logger for å
  hindre at PII havner i repoet.

### Siste kjøring i denne tasken

- Roots: `/tmp/logs`, `logs/`, `var/log/` — ingen logfiler funnet på disk i
  denne miljø-snapshotten. Rapport: `logs/pii-scan-report.json`
  (`filesScanned: 0`, `totalFindings: 0`).
- Eksterne aggregator-stores: ikke tilkoblet i dette miljøet. Kjør samme
  skript mot eksporterte buckets (`--root <path>`) ved neste opprydning.

## 2. Forebygging

1. **Ikke logg request-body eller URL-path for sensitive endepunkter.** Token
   skal aldri inn i `req.url`-loggen. For `/api/abandoned-cart/recover/:token`
   logges kun rute-mønster (`/api/abandoned-cart/recover/:token`), aldri
   råverdien.
2. **`logger`-utility skal scrubbe.** `server/logger.ts` skal kjøre context
   gjennom samme regex-sett før utskrift (følg opp i en egen task hvis ikke
   gjort). Inntil da: ikke send `email`, `phone`, `token` som
   `context`-felter.
3. **Email/SMS-utsendelser logges som hash.** Bruk `sha256(email).slice(0,8)`
   som korrelasjons-ID i stedet for klartekst.
4. **Webhook- og 3.parts-payloads:** `console.log`-debugging av WooCommerce-,
   Vipps- og Klarna-payloads skal være bak en feature-flag, og payloaden skal
   gå gjennom samme scrubber.
5. **Audit i stedet for log:** PII-bærende hendelser hører hjemme i
   `audit`-tabellen (autorisert tilgang) — ikke i stdout-logger.
6. **CI-gate:** Kjør `tsx scripts/scan-pii-logs.ts --dry-run --root <fixtures>`
   som en del av test-suiten for å hindre at fixture-/snapshot-data lekker
   ekte PII.

## 3. Eskalering ved funn

1. Roter alle recovery-/lookup-token som ble funnet i klartekst (invalider i
   DB).
2. Notér antall unike e-poster/telefoner berørt fra
   `byKind.email` / `byKind.phone` i rapporten — det er input til DPIA og
   evt. varsling iht. GDPR art. 33/34.
3. Lagre rapporten (uten råverdier — skriptet maskerer eksempel-feltet) i
   `docs/security/incidents/` med dato og incident-ID.
4. Slett `*.prepii.bak`-filer så snart redaksjonen er verifisert.
