# Partner-portal — deploy- og driftsrunbook

Partner-portalen (`artifacts/portal/`) er en egen Vite-app som kjører på sin
egen subdomene (eller helt eget apex) og snakker med admin-API-et på
`/api/partner/*`. Fordi dette er et cross-origin oppsett må tre
miljøvariabler settes riktig på admin-serveren før partner-portalen kan
logge inn og holde sesjon i nettleseren.

| Env | Standard | Effekt |
| --- | --- | --- |
| `PARTNER_COOKIE_DOMAIN` | _(uset)_ | Settes som `Domain=` på partner-cookien (`__Secure-psid` i prod, `psid` i dev). Uten verdi låses cookien til API-vertsnavnet. |
| `PARTNER_COOKIE_SAMESITE` | `lax` | Overstyrer `SameSite`-attributtet. Kun `lax`, `strict` eller `none` aksepteres; ugyldige verdier faller tilbake til `lax`. `none` krever `Secure` (oppfylt automatisk i prod). |
| `PARTNER_ALLOWED_ORIGINS` | _(uset)_ | Komma-separert allow-liste over partner-origin(er). Brukes både av `partnerCors` og av CSRF-bypass-en for legitime cross-origin POST-er fra partner-portalen. |

Se kildene:
- `server/auth.ts` — `setupPartnerPortalSession`
- `server/routes.ts` — `parsePartnerAllowedOrigins`, `applyPartnerCorsHeaders`,
  `partnerCors`, samt CSRF-bypass i `csrfProtection`
- `artifacts/portal/vite.config.ts` — dev-proxy og byggemål

## Når trenger jeg `PARTNER_COOKIE_DOMAIN`?

Sett `PARTNER_COOKIE_DOMAIN` når partner-portalen og admin-API-et bor på
**ulike subdomener under samme apex**. Da kan cookien deles mellom dem
ved å scope `Domain=` til apex-et (med ledende punktum).

Eksempel — én tenant `vitapura.no`:

- Admin-API: `https://admin.vitapura.no`
- Partner-portal: `https://partner.vitapura.no`

```
PARTNER_COOKIE_DOMAIN=.vitapura.no
PARTNER_COOKIE_SAMESITE=lax
PARTNER_ALLOWED_ORIGINS=https://partner.vitapura.no
```

`SameSite=lax` er trygt fordi alle origins er under samme registrable
domain (`vitapura.no`); nettleseren regner det som "same-site".

Hvis admin og partner kjører på _samme_ vertsnavn (f.eks. begge på
`admin.vitapura.no`) kan `PARTNER_COOKIE_DOMAIN` stå uset — cookien
låses da naturlig til vertsnavnet.

## Når trenger jeg `PARTNER_COOKIE_SAMESITE=none`?

Sett `PARTNER_COOKIE_SAMESITE=none` når partner-portalen ligger på et
**annet apex-domene** enn admin-API-et (cross-site, ikke bare
cross-subdomene). Eksempler:

- Admin-API på `https://admin.matrixcore.no`
- Partner-portal hos kunde på `https://partner.kundedomene.no`

```
PARTNER_COOKIE_DOMAIN=
PARTNER_COOKIE_SAMESITE=none
PARTNER_ALLOWED_ORIGINS=https://partner.kundedomene.no
```

Merk:
- `Domain=` skal ikke settes når apex-ene er forskjellige — cookien må
  bli på admin-API-vertsnavnet og kun "tilgjengeliggjøres" cross-site
  via `SameSite=none`.
- `SameSite=none` krever `Secure`. Det settes automatisk i produksjon
  (`NODE_ENV=production`); kjør derfor ikke dette oppsettet over rent
  HTTP.
- Nettleseren må tillate tredjeparts-cookies for at sesjonen skal
  fungere. Safari og enkelte ITP/strict-konfigurasjoner kan blokkere
  dette — anbefal kunden å bruke samme apex (oppsettet over) når mulig.

## Multi-tenant — flere partner-origins

`PARTNER_ALLOWED_ORIGINS` tar en komma-separert liste, så samme
admin-deploy kan betjene flere partner-portaler:

```
PARTNER_COOKIE_DOMAIN=.matrixcore.no
PARTNER_COOKIE_SAMESITE=lax
PARTNER_ALLOWED_ORIGINS=https://vita-pura.partner.matrixcore.no,https://royal-tan.partner.matrixcore.no
```

Tenant utledes runtime av portalen selv (subdomene/sti/`?tenant=`-query,
se kommentar i `artifacts/portal/vite.config.ts`), så bundlen er felles.

For hybrid-oppsett (noen kunder på samme apex, andre på eget apex) må
`SameSite=none` brukes for å støtte begge — men da mister kundene under
samme apex `lax`-fordelen. Foretrekk én strategi per admin-deploy.

## DNS- og SSL-forutsetninger

Per nye partner-subdomene som tas i bruk:

1. **DNS** — A/AAAA eller CNAME-record som peker på det aktuelle
   deployment-targetet (Replit Deployment, CDN, e.l.).
2. **SSL** — gyldig sertifikat for det nøyaktige vertsnavnet
   (`partner.<kunde>.no`). Wildcard (`*.<apex>.no`) fungerer hvis det
   dekker partner-subdomenet.
3. **Cookie-prefiks** — i prod brukes `__Secure-psid`, som forutsetter
   HTTPS på _både_ partner-portal og admin-API.
4. **Allow-liste** — det fullstendige origin-et (`https://...`, uten
   trailing slash) må være med i `PARTNER_ALLOWED_ORIGINS` _før_ portalen
   tas i bruk; ellers svarer admin-API-et uten CORS-headere og
   CSRF-bypassen slår ikke inn.
5. **Restart** — endringer i disse env-variablene leses ved oppstart av
   admin-prosessen; restart deploy etter endring.

## Verifisering etter deploy

1. Åpne partner-portalen i nettleseren og logg inn.
2. Kontroller i devtools (Application → Cookies) at `__Secure-psid` (prod)
   eller `psid` (dev) er satt med korrekt `Domain` og `SameSite`.
3. Kontroller i Network-fanen at `OPTIONS /api/partner/*` svarer 204 med
   `Access-Control-Allow-Origin: <portal-origin>` og
   `Access-Control-Allow-Credentials: true`.
4. En POST-rute (f.eks. innlogging) skal lykkes uten 403 fra
   CSRF-vakten.
