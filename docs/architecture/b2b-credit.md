# B2B kreditt-sjekk (Task #2377)

## Hvorfor

Vi trenger reell vurdering av en bedriftskontos betalingsevne før vi
slipper en bedriftskunde gjennom checkout med faktura/30 dager. Den
deterministiske stub-en (basert på org-nr) duger til dev og demo, men
den må aldri styre en produksjonsbeslutning. Task #2377 bytter ut
stub-tjenesten med en pluggbar provider-arkitektur (Bisnode i prod,
Experian + Lindorff som skjeletter) — med cache, audit og admin-UI.

## Datamodell

| Tabell | Rolle |
| --- | --- |
| `business_accounts` | Kontoens "harde" grenser: `creditLimitOre`, `paymentTermsDays`, `status`. Admin-overstyring vinner alltid over provider-anbefaling. |
| `credit_checks` | Historikk + cache. `expires_at` styrer cache-TTL. `score`, `risk_band`, `payment_history` er normalisert pr. provider. `raw_response` lagrer full provider-payload. |
| `b2b_credit_provider_config` | Pr. tenant: hvilken provider er default, ev. `credentials_secret_ref` (env-prefix), `cache_ttl_seconds` (default 30 d) og frie `settings`. **Vi lagrer aldri selve API-nøkler i DB** — kun en peker. |
| `audit_logs` (action `b2b_credit_check`) | Hvem (admin), når, hvilken provider, hvilken score. Skrives også på cache-treff for full sporbarhet. |

## Provider-arkitektur

```
server/services/b2b/credit-providers/
  types.ts        ← CreditProvider-interface + helpers
  index.ts        ← registry + chooseProviderForTenant / resolveProvider
  stub.ts         ← deterministisk fallback
  bisnode.ts      ← OAuth client_credentials + creditreport-mapping (PROD)
  experian.ts     ← skjelett, returnerer not_configured
  lindorff.ts     ← skjelett, returnerer not_configured
```

Hver provider implementerer:

```ts
interface CreditProvider {
  key: CreditCheckProvider;
  displayName: string;
  defaultCacheSeconds(): number | null;
  isConfigured(creds: ProviderCredentials): boolean;
  check(req: CheckRequest): Promise<ProviderCheckResult>;
}
```

Resultatet er normalisert (`score 0–100`, `riskBand white|yellow|red`,
`paymentHistory`) slik at `runCreditCheck` ikke trenger å kjenne
provider-detaljer for cache eller policy.

### Provider-valg (i rekkefølge)

1. `b2b_credit_provider_config` med `is_default = true` for tenant.
2. Env-hint (`BISNODE_*` → bisnode, `EXPERIAN_*`, `LINDORFF_*`).
3. **Fail-closed**: Bisnode-adapter uten credentials → `not_configured`.
   Stub kjører KUN når `NODE_ENV !== "production"` ELLER
   `B2B_CREDIT_ALLOW_STUB=1`. Dette hindrer at en admin i prod får et
   fabrikkert "ok"/"high_risk"-svar når oppsettet mangler.

`POST /api/admin/b2b/business-accounts/:id/credit-check` aksepterer
`{ provider, forceRefresh }` for engangs-overstyring og forced refresh
fra admin-UI.

## Cache-policy

- TTL settes pr. provider-config (`cache_ttl_seconds`, default 30 d).
- `not_configured` og `error` caches kun 5 minutter — vi vil ikke at en
  midlertidig feil skal låse "tom score" i 30 dager.
- Cache-treff skriver fortsatt audit-rad (`fromCache: true`) slik at vi
  ser når en beslutning ble tatt på et cached resultat.

## Bisnode (prod)

Adapteren bruker OAuth2 `client_credentials` mot
`{BISNODE_API_BASE_URL}/oauth/token` og henter `creditreport/v3/{country}/{org}`.
Token caches i prosess til `expires_in - 60s`.

Env-vars (default `secretRef = "BISNODE"`):

- `BISNODE_CLIENT_ID` / `BISNODE_CLIENT_SECRET` (eller legacy
  `BISNODE_API_KEY` / `BISNODE_API_SECRET`)
- `BISNODE_API_BASE_URL` — default `https://api.bisnode.com`
- `BISNODE_MARKET` — default `NO`

Mapping:

- `rating.score` (eller `rating.class` AAA/AA/…/C) → `score 0–100`
- `creditLimit.value` (NOK) → `recommendedLimitOre = round(value*100)`;
  fallback til `recommendedLimitFromScore(score)` når feltet mangler.
- `paymentBehaviour` → `paymentHistory.{onTime,late,defaults,collections,averagePaymentDays,lastReportedAt}`
- HTTP 404 → `status: no_data` (ikke feil — gyldig for nyregistrerte AS)
- Andre HTTP-feil eller exception → `status: error`, `errorMessage` lagres.

Annen tenant kan peke på en helt annen secret-prefix ved å sette
`credentials_secret_ref`. F.eks. `secretRef = "BISNODE_CUSTOMER_X"` ⇒
les `BISNODE_CUSTOMER_X_CLIENT_ID` osv.

## Experian / Lindorff

Skjeletter. `isConfigured()` returnerer alltid `false` slik at admin ser
status `not_configured` selv om det finnes en API-nøkkel — vi vil
unngå å late som om vi har dekning før adapteren er ferdig.

## evaluateCreditForOrder

Brukes i checkout for B2B-ordrer:

1. Konto må være `active` (ellers `blocked_account_status`).
2. Hvis siste sjekk har `riskBand=red` + `status=high_risk` ⇒
   `blocked_high_risk` (admin må overstyre med ny manuell sjekk).
3. Effektiv grense = `min(business_accounts.creditLimitOre,
   latestCheck.recommendedLimitOre)` — provider kan stramme inn, aldri
   utvide. Admin må eksplisitt heve `creditLimitOre` for å akseptere
   høyere eksponering enn provider anbefaler.
4. `effectiveLimit - outstanding >= amount` ⇒ `ok`, ellers
   `blocked_overdraft`.

## Override-policy

`POST /credit-check` aksepterer kun providere som er kjørbare i
miljøet. `manual` er aldri kjørbar (egen non-runnable adapter
returnerer `not_configured`). `stub` er kun lov når
`B2B_CREDIT_ALLOW_STUB=1` eller `NODE_ENV !== "production"`.
`GET /credit-providers` filtrerer ut ikke-kjørbare providere så UI ikke
viser dem som valg i prod.

## Admin-UI

`/admin/b2b` → fanen "Bedriftskunder" → "Kreditt"-knapp pr. rad åpner
panel med:

- Siste score, risk-band, anbefalt grense, provider, status
- Provider-velger + "Kjør sjekk" / "Tving fersk" (`forceRefresh`)
- Tabell over de siste 10 sjekkene (provider, score, status, utløper)

Endepunkter:

- `GET /api/admin/b2b/credit-providers` — liste av kjente providere
- `GET /api/admin/b2b/credit-provider-config` — tenantens config
- `PUT /api/admin/b2b/credit-provider-config/:provider`
- `DELETE /api/admin/b2b/credit-provider-config/:provider`
- `GET /api/admin/b2b/business-accounts/:id/credit-history?limit=N`
- `POST /api/admin/b2b/business-accounts/:id/credit-check`
- `GET /api/admin/b2b/business-accounts/:id/credit-status`

## Operasjon

- Bisnode-keys settes via Replit Secrets (env). Når satt **uten**
  `b2b_credit_provider_config`-rad faller systemet over til Bisnode
  automatisk (env-hint).
- Sett tenant-default eksplisitt så snart en kunde har egen avtale —
  ellers risikerer du å bruke Hefner Holdings sin Bisnode-nøkkel for en
  SaaS-tenant.
- Audit-logg svarer på "hvorfor sa vi ja/nei på denne ordren?". Filter:
  `entity_type=business_account AND action=b2b_credit_check`.
