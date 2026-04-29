# Testing og utrulling

## Lokal verifisering

1. Start `npm run dev`. `ensureDefaultFront` skal logge "Default front
   ready: <uuid> (created)" første gang, deretter uten "(created)".
2. Sjekk `GET /api/setup/health` — skal returnere `ok: false` første
   gang (påkrevde steg gjenstår).
3. Åpne `/admin/matrixcore/setup` — wizardet vises med 10 kort.
4. Åpne `/admin/matrixcore/fronts` — default-fronten skal være listet
   som "Default" med pill.
5. SetupBanner skal vises over `<main>` på alle admin-sider inntil
   påkrevde steg er ferdige.

## API-tester

```bash
# Helse-sjekk
curl localhost:5000/api/setup/health | jq

# Skift plattform-modus
curl -X PATCH localhost:5000/api/admin/system-settings \
  -H "Content-Type: application/json" \
  -d '{"platform_mode":{"mode":"hybrid"}}' \
  --cookie cookies.txt

# Opprett ny front
curl -X POST localhost:5000/api/admin/fronts \
  -H "Content-Type: application/json" \
  -d '{"slug":"test","name":"Test Front"}' \
  --cookie cookies.txt
```

## Produksjonsrull

T1 er **invisible by default**: alle nye tabeller er tomme, default-front
opprettes ved oppstart, eksisterende ordrer/abonnement backfilles. Ingen
adferdsendring i klient-UI for sluttbruker.

For admin: SetupBanner og to nye nav-elementer (`Setup`, `Fronter`).
Begge er gated på admin-rolle.

## Rollback-prosedyre

Se `10-migration-strategy.md`. Kort: alle nye kolonner er nullable;
deploy av forrige versjon ignorerer dem trygt. Tabeller kan dropes uten
FK-konflikt.

## T2/T3/T4 — neste steg

- **T2**: PDF-faktura, EHF-eksport, betalings-webhook for Vipps/Klarna,
  invoice-PDF-mal.
- **T3**: Email-outbox-worker, retry-pattern med eksponensiell backoff,
  domain-verification-jobb.
- **T4**: Per-front branding-preview, host-aliases UI, custom domains
  med SSL-håndtering, A/B-test mellom fronter.

Alle tre bygger på fundamentet T1 har lagt — ingen av dem skal endre
data-modellen for `fronts`/profiler.
