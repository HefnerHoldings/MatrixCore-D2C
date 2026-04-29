# Behavioral Engine API — v1

Versjon: 1.0 (engine_version `2026.04.0`)
Målgruppe: Invoyo og andre eksterne checkouts som vil bruke MatrixCORE
sin behavioral fraud-motor. For interne arkitektur-detaljer, se
`docs/architecture/13-behavioral-fraud-and-pattern-engine.md`.

---

## 1. Hva motoren gjør

Du sender et minimalistisk signal-bundle (visitor-id, fingerprint,
adferdsmetrikker, hashede kontaktopplysninger) for hver checkout. Vi
kjører:

1. Regel-laget — kjente svindel-mønstre (paste-spam, bot-mus, ekstremt
   raskt submit, ...).
2. Signature-matcher — sjekker fingerprint/adferd/IP/kontakt-hash mot
   alle kjente svindel-signaturer hos deg + delt katalog.
3. (Senere) Supervised XGBoost-modell trent på chargebacks.
4. (Senere) Anomaly detection mot trygg-baselinen.

Vi returnerer `risk_band` (`approved` / `pending_review` / `rejected`),
`composite_score` (0–100), `signature_matches` og en anbefaling
(`allow` / `step_up_sms` / `block_invoice` / ...).

**Du bestemmer alltid selv** hva du gjør — vi gir kun en risk-vurdering.
Hvis motoren er nede svarer SDK-en `risk_band: "approved"` (fail-open).

---

## 2. Onboarding

1. Vi oppretter en `tenant_registry`-rad for deg (`id`, f.eks. `"invoyo"`).
2. Du får en API-nøkkel av formen `pk_<tenant>_<random>`. **Nøkkelen er
   "publishable"** — den er bygd for å sendes med `<script data-api-key>`
   i browseren. Vi gjør den trygg ved å låse den til et sett origins du
   gir oss (`allowed_origins`), så en lekket nøkkel kan ikke brukes fra
   andre domener. Sett tom liste for å akseptere alle origins (kun
   anbefalt i dev).
3. Hent kanonisk samtykke-tekst og SDK-snippet via `GET /v1/tenant/me`
   (returnerer feltet `consent_notice` og `sdk_snippet`). Vis
   samtykke-teksten ved checkout. Eksempel:
   *"Vi sjekker mot vår fraud-motor for å beskytte deg og oss.
   Samarbeidende butikker kan se en hashet svindel-signatur."*
4. Roter nøkkel: be oss generere ny — den gamle er gyldig i 30 dager
   etter rotering.

Du trenger **ikke** sende oss noen PII. E-post/telefon/adresse skal
hashes hos deg før de går inn i `contact_hashes`.

---

## 3. Auth, rate-limit og feil

Alle `/v1/*`-kall krever to headere:

```
X-Engine-Tenant-Id: invoyo
X-Engine-Api-Key:   pk_invoyo_xxxxxxxxxxxxxxxxxxxxxxxx
```

**Rate-limit:** 120 requests/min/tenant (kan justeres per tenant). I
tillegg en hard-cap på 30 requests/min/visitor. Ved overskridelse: HTTP
429 + `Retry-After`-header + `{ "error": { "code": "rate_limited", ... } }`.

**Feil-koder:**

| HTTP | code               | betydning                                       |
|------|--------------------|--------------------------------------------------|
| 400  | `invalid_payload`  | Body validerer ikke (zod-issues vedlagt)         |
| 401  | `auth_failed`      | Ugyldig tenant eller API-nøkkel                  |
| 403  | `tenant_inactive`  | Tenanten er deaktivert                           |
| 403  | `forbidden`        | Du har ikke tilgang til ressursen                |
| 404  | `not_found`        | Ressursen finnes ikke                            |
| 429  | `rate_limited`     | Rate-limit overskredet                           |
| 503  | `engine_unavailable` | Motoren er midlertidig nede                    |

Alle suksess-svar har headeren `X-Engine-Request-Id: req_...` slik at du
kan korrelere mot vår audit-logg ved feilsøking.

**SLA:** p50 < 50 ms, p95 < 200 ms, p99 < 500 ms for `POST /v1/check`.

---

## 4. Endepunkter

### `POST /v1/check`

Score en checkout-forespørsel. Kalles like før form-submit. Returnerer
en risk-vurdering og en payment-method-anbefaling.

#### Request body

```json
{
  "schema_version": "1.0",
  "visitor_id": "eng_v_abc123",
  "session_id": "eng_s_xyz",
  "fingerprint": {
    "canvas_hash": "djb2_8a3f...",
    "audio_hash": "djb2_2d11...",
    "webgl_vendor": "Intel Inc.",
    "screen_width": 1920,
    "screen_height": 1080,
    "timezone": "Europe/Oslo",
    "language": "nb-NO",
    "do_not_track": false
  },
  "ip": "1.2.3.4",
  "ua": "Mozilla/5.0 ...",
  "contact_hashes": {
    "email_sha256": "bc88...",
    "phone_sha256": "4490...",
    "address_sha256": "0a17..."
  },
  "behavior_metrics": {
    "median_dwell_ms": 62,
    "median_flight_ms": 41,
    "paste_count": 4,
    "correction_count": 0,
    "submit_time_ms": 1800,
    "mouse_linearity": 92
  },
  "context": {
    "amount": 79900,
    "currency": "NOK",
    "payment_method": "invoice"
  }
}
```

Alle felt er valgfrie unntatt `visitor_id`. Jo mer du sender, jo bedre
score-presisjon.

#### Response (200)

```json
{
  "schema_version": "1.0",
  "engine_version": "2026.04.0",
  "risk_band": "pending_review",
  "composite_score": 74,
  "should_hold": true,
  "score_breakdown": {
    "rule_score": 65,
    "supervised_score": 0,
    "anomaly_score": 0,
    "signature_match_score": 70
  },
  "flags": ["very_fast_submit", "high_paste_count"],
  "signature_matches": [
    { "signature_id": "sig_abc123", "match_kind": "fuzzy_fingerprint", "match_score": 70 }
  ],
  "recommended_payment_methods": ["vipps", "card", "klarna"],
  "recommended_actions": ["step_up_sms", "manual_review"],
  "request_id": "req_..."
}
```

`risk_band` semantikk:

| band               | composite_score | typisk handling                          |
|--------------------|-----------------|-------------------------------------------|
| `approved`         | 0–60            | la kunden submitte, ingen friksjon       |
| `pending_review`   | 61–90           | be om SMS-bekreftelse / blokk faktura   |
| `rejected`         | 91+             | tilby kun forhåndsbetalt (kort/Vipps)   |

`should_hold = true` når `risk_band !== "approved"`.

#### Eksempler — flagg og handlinger

| signal i `flags`              | mønster                                              |
|--------------------------------|-------------------------------------------------------|
| `very_fast_submit`             | `submit_time_ms < 1500`                               |
| `high_paste_count`             | `paste_count >= 3`                                    |
| `bot_like_mouse_linearity`     | `mouse_linearity >= 85`                               |
| `inhuman_dwell`                | `median_dwell_ms < 40`                                |
| `no_corrections_fast_submit`   | Ingen backspace + paste_count=0 + submit < 5 s        |
| `do_not_track`                 | Browser sier DNT=1                                    |

---

### `POST /v1/feedback`

Etter checkout: meld utfallet tilbake. Vi bruker det som ground truth
for retrening av modeller og signature-promotion.

#### Request body

```json
{
  "schema_version": "1.0",
  "reference_id": "invoyo_ord_777",
  "label": "chargeback",
  "reason": "Kortholder benektet kjøp",
  "labeled_at": "2026-05-15T14:00:00Z",
  "labeled_by": "invoyo_admin:lars",
  "request_id_hint": "req_..."
}
```

Tillatte `label`-verdier:
- `confirmed_fraud` — manuelt bekreftet svindel
- `confirmed_safe` — manuelt bekreftet trygg (≥30 d uten dispute)
- `refunded` — refundert (kan være kunderefusjon, svakere signal)
- `chargeback` — chargeback fra PSP
- `cancelled` — avbestilt før forsendelse

`reference_id` er **din** ordre-id. Vi lagrer den ugjennomsiktig — du kan
senere oppdatere samme reference_id, vi tar siste label.

`request_id_hint` er valgfri men anbefalt — sett den til `request_id`
fra det opprinnelige `/v1/check`-svaret. Hvis label er `confirmed_fraud`
eller `chargeback` og hint er satt, øker vi `fraud_hit_count` på alle
signaturer som matchet den requesten — umiddelbar læring.

#### Response (200)

```json
{ "ok": true, "stored_label_id": "lbl_...", "request_id": "req_..." }
```

---

### `GET /v1/signature/:id`

Hent shareable felter for én signatur. Brukes typisk i admin-UI for å
vise *"denne signaturen har 11/14 fraud-hits hos delt motor"*.

Du har tilgang hvis:
- signaturen er din egen, ELLER
- signaturen er i delt katalog (`tenant_id="shared"`) og er markert
  `is_shareable=true`.

#### Response (200)

```json
{
  "schema_version": "1.0",
  "signature_id": "sig_abc123",
  "tenant_id": "shared",
  "fingerprint_hashes": ["sha256:canvas:8a3f...", "..."],
  "ip_prefixes": ["sha256:af9b..."],
  "contact_hashes": ["sha256:email:bc88...", "..."],
  "behavior_bucket": {
    "median_dwell_bucket": "fast_50_80ms",
    "median_flight_bucket": "very_fast_<60ms",
    "paste_ratio_bucket": "high_>=3",
    "mouse_linearity_bucket": "linear_>=80",
    "submit_time_bucket": "very_fast_<3s"
  },
  "metadata": {
    "observation_count": 14,
    "fraud_hit_count": 11,
    "precision": 79,
    "first_observed_at": "2026-04-01T10:00:00Z",
    "last_observed_at": "2026-04-28T18:30:00Z",
    "status": "active"
  },
  "request_id": "req_..."
}
```

Råverdier (e-post, telefon, adresse, IP) kommer **aldri** ut av motoren.

---

### `GET /v1/tenant/me`

Onboarding-helper. Returnerer kanonisk integrasjons-info for din tenant
— samtykke-tekst, scoring-vekter, rate-limit, allowed origins og en
ferdig SDK-snippet. Bruk i admin-UI for å verifisere at nøkkelen +
origins er riktig konfigurert, og som *single source of truth* for
samtykke-teksten checkout viser.

```json
{
  "schema_version": "1.0",
  "engine_version": "2026.04.0",
  "tenant_id": "invoyo",
  "display_name": "Invoyo Checkout",
  "consent_notice": "Invoyo og samarbeidspartnere sjekker mot en felles svindel-motor for å beskytte deg ved kjøp på faktura.",
  "scoring_weights": { "rule": 0.40, "supervised": 0.35, "anomaly": 0.10, "signature": 0.15 },
  "rate_limit_per_min": 120,
  "retention_days": 180,
  "allowed_origins": ["https://checkout.invoyo.no"],
  "sdk_snippet": "<script async src=\"https://engine.matrixcore.no/sdk/v1/behav.js\" data-tenant-id=\"invoyo\" data-api-key=\"<KEY>\"></script>",
  "request_id": "req_..."
}
```

---

### `GET /v1/health` (uten auth)

Driftsmonitorering:

```json
{ "ok": true, "engine_version": "2026.04.0", "schema_version": "1.0" }
```

---

## 5. Drop-in JS-SDK

Plasser i `<head>` på checkout-siden:

```html
<script async
        src="https://engine.matrixcore.no/sdk/v1/behav.js"
        data-tenant-id="invoyo"
        data-api-key="pk_invoyo_xxxxxxxxxxxxxxxxxxxxxxxx"></script>
```

SDK-en gjør tre ting automatisk:

1. Setter en `eng_v_id`-cookie (365 d, SameSite=Lax) som visitor-id.
2. Lytter på `keydown`/`keyup`/`paste`/`mousemove`/`focusin` og
   aggregerer dwell/flight/paste/mouse-rytme uten å sende per-keystroke.
3. Eksponerer `window.MatrixEngine` med `check()`-funksjonen.

Bruk i checkout-submit-handleren:

```html
<script>
  document.querySelector("#checkout-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    const form = e.target;

    const result = await window.MatrixEngine.check({
      contactHashes: {
        email_sha256:   await window.MatrixEngine.sha256(form.email.value.toLowerCase().trim()),
        phone_sha256:   await window.MatrixEngine.sha256(window.MatrixEngine.normalizePhoneNo(form.phone.value)),
        address_sha256: await window.MatrixEngine.sha256(form.address.value.toLowerCase().trim()),
      },
      context: {
        amount: 79900,
        currency: "NOK",
        payment_method: form.paymentMethod.value,
      }
    });

    if (result.risk_band === "rejected" && form.paymentMethod.value === "invoice") {
      // Skjul faktura-valget, vis Vipps/kort.
      showPrepaidOnlyMessage();
      return;
    }
    if (result.should_hold) {
      // Be om SMS-bekreftelse før vi sender bestillingen.
      const smsOk = await stepUpSms();
      if (!smsOk) return;
    }
    form.submit();
  });
</script>
```

**DNT-respekt:** hvis `navigator.doNotTrack === "1"` slår SDK-en av
visitor-cookien og adferds-måling. `check()` kan fortsatt kalles. Da
sender SDK-en kun `{ "do_not_track": true }` i `fingerprint` og en tom
`{}` i `behavior_metrics` — ingen screen/timezone/language/canvas/audio,
ingen tastetrykk-/mus-data. Score er da basert på regler + hashed
kontakt + IP-velocity.

**Fail-open:** hvis nettverk eller motor svikter returnerer SDK-en
`{ risk_band: "approved", should_hold: false, error: "..." }`. Vi
blokkerer aldri kunden på en feil hos oss.

---

## 6. Personvern og samtykke

- Vi mottar kun **hashede** kontaktopplysninger — aldri rå e-post/telefon/
  adresse. Du må hashe på din side med samme algoritme som vi forventer
  (`sha256(normalisert_verdi)`).
- IP-er maskeres til /24 (IPv4) eller /64 (IPv6) før hashing internt.
- Cross-tenant signaturer er **anonymiserte og ikke-reverserbare**;
  Datatilsynets retningslinjer for pseudonymiserte data er fulgt.
- Retten til å bli glemt: send `DELETE /v1/customer/:contact_hash` (ikke
  enda implementert i 1.0) — vi sletter alle profil-rader knyttet til
  hashene; signaturer beholdes anonymisert.
- Default retention er 180 dager for delte signaturer, 90 dager for
  råe events. Konfigurerbart per tenant via `retention_days`.

Samtykke-tekst som anbefales i checkout (norsk):

> *"Vi sjekker mot vår fraud-motor for å beskytte deg og oss.
> Samarbeidende butikker kan se en hashet svindel-signatur — aldri
> dine kontaktopplysninger."*

---

## 7. Versjonering

- Brytende endringer går til `/v2/`. v1 garanteres støttet i minst 12
  måneder etter v2-launch.
- Ikke-brytende endringer (nye valgfrie felter) kommer i v1 med
  uforandret `schema_version: "1.0"`.
- Motoren oppgir `engine_version` i alle svar (`2026.04.0` ved launch).

---

## 8. Eksempel-curl

```bash
curl -X POST https://engine.matrixcore.no/v1/check \
  -H 'Content-Type: application/json' \
  -H 'X-Engine-Tenant-Id: invoyo' \
  -H 'X-Engine-Api-Key: pk_invoyo_xxxxxxxxxxxxxxxxxxxxxxxx' \
  -d '{
    "visitor_id": "eng_v_demo",
    "fingerprint": { "canvas_hash": "djb2_demo", "do_not_track": false },
    "ip": "1.2.3.4",
    "behavior_metrics": { "submit_time_ms": 800, "paste_count": 4, "mouse_linearity": 95 },
    "context": { "amount": 79900, "currency": "NOK", "payment_method": "invoice" }
  }'
```

```bash
curl -X POST https://engine.matrixcore.no/v1/feedback \
  -H 'Content-Type: application/json' \
  -H 'X-Engine-Tenant-Id: invoyo' \
  -H 'X-Engine-Api-Key: pk_invoyo_xxxxxxxxxxxxxxxxxxxxxxxx' \
  -d '{
    "reference_id": "invoyo_ord_777",
    "label": "chargeback",
    "labeled_at": "2026-05-15T14:00:00Z",
    "labeled_by": "invoyo_admin:lars",
    "request_id_hint": "req_xxxx"
  }'
```

---

## 9. Kontakt

Driftsspørsmål, nøkkel-rotering eller integrasjons-hjelp:
`engine-ops@matrixcore.no` — eller via Driftsleder-konsollen i admin.
