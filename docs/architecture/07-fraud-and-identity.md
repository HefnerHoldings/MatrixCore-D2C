# Fraud-engine + identitets-graf (Task #225)

Vi bruker to lag i serie: den eksisterende heuristiske `fraud-engine.ts`
gir basis-score, og `IdentityGraphService` legger graf-deriverte signaler
oppå. Resultatet er én tall-score (0–100+) og en flag-liste som styrer
tracking-firewall, kreditt-fallback og review-kø.

## Identitets-graf

Globalt på tvers av alle fronter — én svindler som bytter front skal
fortsatt detekteres. Tabeller:

* `identity_nodes` — én rad per normalisert telefon/e-post/adresse/navn
* `identity_edges` — observert sammenheng mellom to noder fra én ordre
* `identity_mutation_log` — hver gang en mutasjons-regel slår, audit-log

For hver ny ordre:

1. Normalisér tlf/e-post/adresse/navn (`server/checkout/normalize.ts`)
2. Slå opp eksisterende noder, opprett nye for ukjente verdier
3. Opprett kanter mellom alle nye node-par for ordren
4. Sammenlign mot eksisterende graf — hvis ny node-kombinasjon trigges
   av en eksisterende ordre, scor mutasjon og logg

## Mutasjons-signaler og vekt

| Signal                                | Vekt  | Forklaring                                         |
| ------------------------------------- | ----- | -------------------------------------------------- |
| `phone_new_address`                   | +25   | Kjent tlf bruker ny adresse                        |
| `phone_new_email`                     | +15   | Kjent tlf bruker ny e-post                         |
| `email_reused_diff_phone`             | +35   | Samme e-post, ny telefon                           |
| `address_reused_diff_name`            | +40   | Samme adresse, nytt navn                           |
| `address_reused_diff_phone_and_name`  | +60   | Samme adresse, både ny tlf og navn                 |
| `phone_high_velocity`                 | +20   | ≥ 3 ordre fra samme tlf siste 24t                  |
| `email_high_velocity`                 | +25   | ≥ 3 ordre fra samme e-post siste 24t               |
| `name_collision_with_flagged_node`    | +50   | Ett av navnene matcher manuell flagget node        |
| `geo_no_delivery_foreign_ip` (16b)    | +20   | Norsk leveranse + utenlandsk IP                    |
| `phone_blacklist_hit` (16b)           | +100  | Hit i `phone_blacklist` → automatisk blokk        |

## Eksisterende fraud-engine-signaler

Fra `server/fraud-engine.ts` (uendret av T4 utenom integrasjon):

* gjentatt e-post-domene fra wegwerf-lister
* mistenkelig fornavn/etternavn-kombinasjon
* mismatchet by/post-nummer
* tidligere kanselleringer / chargebacks
* mistenkelig IP (kjente proxy-områder)

## Score-bånd og effekt

| Score   | Status               | Tracking | Konsekvens                        |
| ------- | -------------------- | -------- | --------------------------------- |
| 0–60    | accept               | approved | normal flyt                       |
| 61–90   | review               | pending  | manuell godkjenning før tracking  |
| 91+     | block                | rejected | ordre blokkeres, kun forskudd-PSP |

## Tlf-blacklist

`phone_blacklist` administreres under `nettbutikk/svindel`. Auto-utvidelse
når en ordre bekreftes som svindel via review-køen. Hit i blacklist gir
+100 score og setter `creditStatus = blacklisted`.

## Geo-sjekk

Vi bruker IP-geo (eksisterende `getCountryFromIp` hvis tilgjengelig) til
å detektere norsk leveranse + utenlandsk IP. Vekten er bevisst lav (+20)
fordi VPN-bruk er vanlig.

## Identitets-graf-UI

Visning av grafen kommer i Kunde-360 (T6). I T4 lagres dataene rent — de
brukes av tracking-firewall og review-kø.
