# 15 — Storefront restart-hook (drift-guide for "Restart nå")

> Status: drift-guide v1 (Task #912). Beskriver hvordan "Restart
> nå"-knappen i `Admin → Storefront-deploy` kobles mot en faktisk
> orchestrator slik at drift slipper å SSH-e inn for å starte
> storefront-prosessen på nytt etter en config-endring.

Relatert: [14 — Front vs admin](./14-front-vs-admin.md).

## 1. Hva skjer når noen trykker "Restart nå"

1. Admin-API-et (`POST /api/admin/storefront-deploy/restart`,
   se `server/routes/admin-storefront-deploy.ts`) leser env-variablene:
   - `STOREFRONT_RESTART_HOOK_URL` — påkrevd. Uten denne er knappen
     deaktivert og UI viser banneren "Restart-hook er ikke konfigurert".
   - `STOREFRONT_RESTART_HOOK_TOKEN` — valgfri. Sendes som
     `Authorization: Bearer <token>` hvis satt.
   - `STOREFRONT_RESTART_HOOK_METHOD` — default `POST`. Kan settes til
     `PUT`, `GET`, etc. for orchestrators som krever det.

2. Admin sender deretter ett HTTP-kall til hooken med dette JSON-body-et
   (utelates for `GET`/`HEAD`):

   ```json
   {
     "reason": "storefront_deploy_admin_ui",
     "adminUser": "ola@royaltan.no",
     "adminBaseUrl": "https://admin.royaltan.no",
     "frontSlug": "royal-tan",
     "requestedAt": "2026-05-05T09:42:11.123Z"
   }
   ```

   Headere som alltid sendes:
   - `Content-Type: application/json`
   - `Accept: application/json`
   - `Authorization: Bearer <token>` (kun hvis token er satt)

3. SSRF-guarden krever `https://` (med mindre
   `STOREFRONT_DEPLOY_ALLOW_INSECURE=true`) og avviser loopback / private
   IP-er / `.local` / `.internal`. Redirects (3xx) regnes som feil.

4. Etter at hooken returnerer 2xx polles
   `<STOREFRONT_PUBLIC_URL>/healthz` til prosessen rapporterer ny
   `adminBaseUrl` + `frontSlug`, eller til timeout treffer. Begge stegene
   audit-logges som `RESTART_TRIGGERED` + `RESTART_COMPLETED` /
   `RESTART_FAILED`.

Orchestratoren trenger altså bare å gjøre én ting: **starte
storefront-prosessen på nytt** når den får dette kallet. Body-en er
informativ (audit/logging) — orchestratoren kan ignorere innholdet hvis
den vil.

## 2. Anbefalt default: Replit Deployments redeploy API

Ditt Produkt-storefronten kjøres som en egen Replit Deployment. Replit
eksponerer en redeploy-webhook per deployment (se
[Replit Deployments-docs](https://docs.replit.com/deployments)). Drift
oppretter en deploy-hook for `storefront-royal-tan`-deploymenten og
limer URL-en inn i admin-deploymentens secrets:

```bash
# På admin-deploymenten (ikke på storefront-deploymenten):
STOREFRONT_RESTART_HOOK_URL="https://api.replit.com/v1/deployments/<deployment-id>/redeploy"
STOREFRONT_RESTART_HOOK_TOKEN="<deploy-hook-token-fra-replit>"
# STOREFRONT_RESTART_HOOK_METHOD=POST  # default — kan utelates
```

Etter at variablene er satt må admin-deploymenten **selv** restartes én
gang (env-variabler leses ved oppstart). Banneren "Restart nå"-knappen
slår om fra disabled til aktiv så snart `restartHook.configured` blir
`true` i `GET /api/admin/storefront-deploy`-responsen.

### Andre orchestratorer

| Orchestrator | URL-eksempel | Notat |
|---|---|---|
| Replit Deployments redeploy | `https://api.replit.com/v1/deployments/<id>/redeploy` | Bearer-token fra deploy-hook. Default. |
| PM2 webhook (`pm2-webhook`) | `https://ops.internal.royaltan.no/restart/storefront` | Bruk reverse proxy med Bearer-token foran PM2. SSRF-guarden tillater ikke `*.internal` direkte — eksponér via en public DNS-name. |
| Kubernetes rollout-trigger | `https://argo.royaltan.no/api/v1/applications/storefront/restart` | ArgoCD/Flux har eksisterende REST-endepunkter; bruk service-account-token. |
| systemd via webhook-mottaker | `https://ops.royaltan.no/hooks/storefront-restart` | Egen liten webhook-tjener som kjører `systemctl restart storefront-royal-tan`. |

Felles for alle: hooken skal være **idempotent** og returnere `2xx`
**før** prosessen faktisk er oppe igjen — admin venter selv på `/healthz`
etterpå.

## 3. Test hooken end-to-end

### 3.1. Lokal stub før ekte env

Kjør en mini-mottaker som logger payloaden, slik at du kan verifisere
formatet uten å trigge en faktisk redeploy:

```bash
# Terminal 1 — start stub
npx http-echo-server 8787

# Terminal 2 — simuler det admin sender
curl -i -X POST http://localhost:8787/restart \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer test-token" \
  -d '{
    "reason": "storefront_deploy_admin_ui",
    "adminUser": "drift-test",
    "adminBaseUrl": "https://admin.royaltan.no",
    "frontSlug": "royal-tan",
    "requestedAt": "2026-05-05T09:00:00.000Z"
  }'
```

Du skal se `200 OK` og payloaden i stub-loggen. Denne testen verifiserer
selve formatet — ikke at orchestratoren faktisk restarter.

### 3.2. Ekte hook fra admin-UI

1. Sett `STOREFRONT_RESTART_HOOK_URL` (+ evt. `_TOKEN`) på
   admin-deploymenten og restart admin én gang.
2. Åpne `Admin → Storefront-deploy`. Banneren skal vise at hooken er
   konfigurert (ingen "ikke konfigurert"-info-boks lenger).
3. Endre f.eks. `frontSlug`, lagre, og trykk **Restart nå** når
   restart-banneret kommer opp.
4. Forventet UI-resultat:
   - Grønn rute: `Storefront restartet og verifisert (N polling-forsøk, Xms)`.
   - Gul rute: `Restart-hook OK, men /healthz speilet ikke ny config før timeout` — hooken svarte 2xx men prosessen kom ikke opp i tide.
   - Rød rute: `Restart-hook feilet` — sjekk `Hook: HTTP …`-linja og audit-loggen (`RESTART_FAILED`-event) for detaljer.

### 3.3. Verifiser audit-sporet

Hver restart skal produsere `RESTART_TRIGGERED` + enten
`RESTART_COMPLETED` eller `RESTART_FAILED` i `audit_logs`-tabellen, med
`adminUser` og `adminBaseUrl` i `details`. Hvis sporene mangler er
hooken sannsynligvis aldri kalt — sjekk admin-loggene for
`StorefrontDeploy`-tag.

## 4. Sikkerhetsanbefalinger

- **Bruk alltid token.** Selv om hook-URL-en er "hemmelig", regn med at
  den lekker. `STOREFRONT_RESTART_HOOK_TOKEN` skal være ≥ 32 tegn,
  unik per miljø, rotér ved mistanke.
- **Scope hooken til kun restart.** På Replit: bruk en deploy-hook
  knyttet til *kun* storefront-deploymenten — ikke en personlig API-key
  med full konto-tilgang. På egen orchestrator: webhook-mottakeren skal
  kun kunne restarte storefront-prosessen, ikke kjøre vilkårlige
  kommandoer.
- **HTTPS er påkrevd.** SSRF-guarden avviser `http://` og private IP-er.
  Ikke skru på `STOREFRONT_DEPLOY_ALLOW_INSECURE` i prod.
- **Logg på orchestrator-siden også.** Admin audit-logger at hooken er
  trigget, men selve restart-handlingen logges hos orchestratoren —
  pass på at de loggene er tilgjengelige ved post-mortem.
- **Rate-limit hooken.** "Restart nå" er manuell, men en kompromittert
  admin-bruker kan spamme den. Sett en enkel rate-limit (f.eks. 1
  restart/min) på orchestrator-siden.
- **Ikke gjenbruk token mellom miljøer.** Egen token for
  staging/prod-storefront, og egen `STOREFRONT_RESTART_HOOK_URL` per
  admin-deployment.


## 6. Innebygd webhook-mottaker (`scripts/restart-hook-receiver.ts`)

For team som ikke bruker Replit Deployments redeploy-API-et — typisk
selv-hostet PM2 / systemd / docker compose — finnes en ferdig liten
mottaker i repoet (Task #1381). Den validerer Bearer-token, skriver
audit-spor og kjører en konfigurerbar shell-kommando som kan binde
admin-knappen mot `systemctl restart`, `pm2 restart`, eller hva enn
orchestratoren bruker — uten ekstra infrastruktur.

### 6.1. Konfigurasjon (env)

| Variabel | Påkrevd | Default | Beskrivelse |
|---|---|---|---|
| `RESTART_HOOK_RECEIVER_TOKEN` | ja | — | Bearer-token (≥ 16 tegn, 32+ anbefales). Må matche `STOREFRONT_RESTART_HOOK_TOKEN` på admin-deploymenten. |
| `RESTART_HOOK_RECEIVER_COMMAND` | ja | — | Shell-kommando som kjøres ved trigger, f.eks. `systemctl restart storefront-royal-tan` eller `pm2 restart storefront`. |
| `RESTART_HOOK_RECEIVER_PORT` | nei | `8910` | Lytter-port. |
| `RESTART_HOOK_RECEIVER_HOST` | nei | `0.0.0.0` | Bind-adresse. Sett til `127.0.0.1` hvis bak en lokal proxy. |
| `RESTART_HOOK_RECEIVER_PATH` | nei | `/hooks/storefront-restart` | URL-path som matches mot innkommende request. |
| `RESTART_HOOK_RECEIVER_METHOD` | nei | `POST` | HTTP-metode som kreves. |
| `RESTART_HOOK_RECEIVER_AUDIT_LOG` | nei | `./logs/restart-hook-receiver.log` | Append-only JSONL-fil med alle trigger-, auth- og kommando-events. |
| `RESTART_HOOK_RECEIVER_RATE_LIMIT` | nei | `10` | Maks restart-trigger pr. minutt. |
| `RESTART_HOOK_RECEIVER_BODY_LIMIT` | nei | `16384` | Max body-størrelse i bytes. |
| `RESTART_HOOK_RECEIVER_SHELL` | nei | `/bin/sh` | Shell som kjører kommandoen. |

Mottakeren krever **token** og feiler ved oppstart hvis token mangler —
en åpen restart-knapp på internett er ikke et alternativ. HTTPS
forutsettes terminert av en reverse proxy (nginx / Caddy / Cloudflare)
foran mottakeren, fordi admin-SSRF-guarden krever `https://`.

### 6.2. Eksempel-deploy (systemd)

```bash
# 1. Kjør mottakeren under en service-bruker som har lov til å restarte
#    storefront-prosessen (sudoers eller egen systemd-unit + PolicyKit).
sudo -u ops RESTART_HOOK_RECEIVER_TOKEN="$(openssl rand -hex 32)" \
  RESTART_HOOK_RECEIVER_COMMAND="systemctl restart storefront-royal-tan" \
  npx tsx scripts/restart-hook-receiver.ts

# 2. Sett opp nginx (eller Caddy) til å TLS-terminere og proxe:
#    server {
#      listen 443 ssl;
#      server_name ops.royaltan.no;
#      location /hooks/ { proxy_pass http://127.0.0.1:8910; }
#    }

# 3. Lim hook-URL og samme token inn i admin-deploymentens secrets:
STOREFRONT_RESTART_HOOK_URL="https://ops.royaltan.no/hooks/storefront-restart"
STOREFRONT_RESTART_HOOK_TOKEN="<samme token>"
```

Eksempel som systemd-unit (`/etc/systemd/system/restart-hook-receiver.service`):

```ini
[Unit]
Description=Ditt Produkt storefront restart hook receiver
After=network.target

[Service]
WorkingDirectory=/opt/royal-tan
EnvironmentFile=/etc/royal-tan/restart-hook.env
ExecStart=/usr/bin/npx tsx scripts/restart-hook-receiver.ts
Restart=on-failure
User=ops

[Install]
WantedBy=multi-user.target
```

`/etc/royal-tan/restart-hook.env` inneholder `RESTART_HOOK_RECEIVER_TOKEN`,
`RESTART_HOOK_RECEIVER_COMMAND` og evt. overrides — chmod 600.

### 6.3. Audit-spor på mottaker-siden

Hver innkommende request skriver én JSON-linje til
`RESTART_HOOK_RECEIVER_AUDIT_LOG` med `requestId`, `ip`, `payload`, og
event-type (`restart_triggered`, `auth_rejected`, `rate_limited`,
`command_completed`, `command_failed`). Sammen med admin-sidens
`RESTART_TRIGGERED` / `RESTART_COMPLETED`-events i `audit_logs`-tabellen
gir dette en uavhengig dobbel-bok som lar drift rekonstruere hva som
faktisk skjedde, også hvis admin-DB-en er utilgjengelig.

Healthsjekk: `GET /healthz` returnerer `{ "ok": true }` uten å trigge
restart, slik at en uptime-monitor kan verifisere at mottakeren lever.

## 7. Feilsøking

| Symptom | Sannsynlig årsak |
|---|---|
| Knappen er disabled, banner sier "ikke konfigurert" | `STOREFRONT_RESTART_HOOK_URL` mangler eller er tom på admin-deploymenten — eller admin er ikke restartet etter at variabelen ble satt. |
| Rød rute, `Hook: HTTP — — Uventet redirect` | Hooken returnerer 3xx. SSRF-guarden følger ikke redirects. Bruk endelig URL direkte. |
| Rød rute, `Hook: HTTP 401/403` | Token er feil eller mangler. Sjekk `STOREFRONT_RESTART_HOOK_TOKEN`. |
| Rød rute, `URL er ikke tillatt …` | SSRF-guarden avviste URL-en (loopback / privat IP / `.local`). Eksponér orchestratoren bak public HTTPS DNS. |
| Gul rute, polling-timeout | Hooken svarte 2xx, men `/healthz` viste fortsatt gammel `adminBaseUrl`/`frontSlug`. Sjekk at storefront-prosessen faktisk leser ny config ved oppstart (`STOREFRONT_BOOTSTRAP_ADMIN_URL` må peke på admin). |
