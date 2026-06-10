# MatrixCORE — multi-tenant arkitektur

MatrixCORE er en plattform. Ditt Produkt, Ditt Selskap og fremtidige sider er bare innhold på den. Plattformen skal:

1. **Drive Hefner Holdings** — flere selskaper, flere brands, flere butikker, alt under samme eierskap.
2. **Tilbys som SaaS** — andre kunder kan kjøre sin egen kopi, isolert fra våre data og våre sider.

---

## 1. Hierarki

To dimensjoner: **eierskap** (tre) og **presentasjon** (mange-til-mange).

### Eierskaps-tre (hvem eier hva)

```
Tenant                    ← én SaaS-kunde
└── Organization          ← ett selskap (juridisk enhet)
    ├── Brand             ← ett merke
    │   └── Product       ← produktet "tilhører" alltid ett brand (IP-eier)
    └── Front             ← en side eies av en org
                            (frontens visuelle profil kan låne fra ett primær-brand,
                            men frontens sortiment kan plukke fra flere brands)
                            Type styres av capability-mix — se docs/sidetyper-og-checkout-mekanikk.md
```

**Front eies av org, ikke av brand** — fordi en butikk (front) kan selge produkter fra flere brands. Et brand kan likevel ha sine egne dedikerte fronter (f.eks. brand-flagskip-butikk).

### Presentasjon (mange-til-mange)

```
Front  ◄──── front_brand_assortment ────►  Brand
                                              │
                                              └─► Product
```

- En **front** kan inkludere produkter fra ett eller flere brands den har tilgang til.
- Et **produkt** kan vises i flere fronter (Ditt Produkt-solkrem selges i Ditt Produkt-flagskip + Ditt Selskap-helsebutikk + en kampanje-landing).
- Tilgangsregelen: en front kan kun plukke fra brands som tilhører **samme org**. (Cross-org sortiment krever eksplisitt avtale — se §2.)

**Konkret eksempel — Hefner Holdings tenant:**

```
Tenant: Hefner Holdings
└── Org: Ditt Selskap AS                              (selskap)
    │
    ├── Brands eid av orgen:
    │   ├── Brand: Ditt Selskap     ← produkter: helsekost, vitaminer
    │   └── Brand: Ditt Produkt     ← produkter: solkrem, beta-karoten-kapsler
    │
    └── Fronter eid av orgen (med sortiment fra ett eller flere brands):
        ├── Front: vita-pura-no              [Ditt Selskap + Ditt Produkt]   multi-brand butikk
        ├── Front: royal-tan-no              [Ditt Produkt]               brand-flagskip
        ├── Front: royal-tan-landing-sol     [Ditt Produkt]               kampanje
        ├── Front: royal-tan-landing-vinter  [Ditt Produkt]               kampanje
        ├── Front: royal-tan-blog            [Ditt Produkt]               innhold
        └── Front: vita-pura-blog            [Ditt Selskap + Ditt Produkt]   innhold
```

**Fremtid — flere selskaper:**

```
Tenant: Hefner Holdings
├── Org: Ditt Selskap AS
│   ├── Brands: Ditt Selskap, Ditt Produkt, ...
│   └── Fronter: ...
└── Org: Nytt Selskap AS
    ├── Brands: Brand A, Brand B
    └── Fronter:
        ├── Front: brand-a-shop      [Brand A]
        ├── Front: brand-b-landing   [Brand B]
        └── Front: outlet            [Brand A + Brand B]   multi-brand outlet
```

**Regler:**
- Et selskap (org) kan eie mange brands og mange fronter.
- Et brand kan ha mange fronter (dedikerte) og kan også vises i andre fronter (multi-brand).
- En front kan vise produkter fra flere brands — men kun brands som tilhører **samme org**.
- Cross-org sortiment (f.eks. Ditt Selskap-front skal selge Brand A-produkter) krever eksplisitt **wholesale-avtale** registrert på tenant-nivå (se §2).

**SaaS-eksempel — annen kunde:**

```
Tenant: Acme Corp
└── Org: Acme Stores
    └── Brand: Acme
        └── Front: acme-shop
```

Acme Corp ser ingenting til Hefner Holdings. Forskjellige databaser eller row-level isolation (se §4).

---

## 2. Datadeling — to lag: lagring vs synlighet

To uavhengige beslutninger:
- **Lagring/scope:** hvor lever dataene (én org, en tenant, en eksplisitt sharing-policy)?
- **Synlighet:** hvilke brukere får faktisk se det? Synlighet styres alltid av rolle + grant, uavhengig av lagring.

### Lagring

| Nivå | Lagres delt? |
|---|---|
| Mellom tenanter | **Aldri**. Hard isolasjon. |
| **Kunder + fraud-signaler innen samme tenant** | **Alltid delt** (cross-org, hele eierskaps-strukturen). Samme person handler i flere selskaper = én kunde-graf. Svindler stoppes på tvers. |
| Andre data mellom orgs i samme tenant | **Default ikke delt.** Kan slås på via **`tenant_data_sharing_policy`** satt av `tenant_owner`. Eksempler: delt produktkatalog, delt lager-pool, delt regnskap, delt marketing-segmenter. |
| Mellom fronter i samme org | **Ja** for kunder, fraud, lager, marketing. |
| Mellom fronter som deler brand-sortiment | **Ja for produkt/lager** — eierskap følger brand, hvilke fronter som får selge styres av `front_brand_assortment`. |
| Cross-org sortiment | **Bare via wholesale-avtale** (`cross_org_wholesale_agreements`) — egen flyt med audit og evt. internfakturering. |

### Synlighet (uansett lagring)

| Bruker-rolle | Ser kunder/fraud cross-org? | Ser annen cross-org-data? |
|---|---|---|
| `platform_super_admin` | Ja (alle tenanter) | Ja (alle tenanter) |
| `tenant_owner` | Ja (hele sin tenant) | Ja (hele sin tenant) |
| `org_admin` | **Ja** for sin org + cross-org kunder/fraud (toppnivå-tilgang per selskap) | Bare det som tenant-policy har slått på |
| `brand_admin` / `front_admin` / `operator` / `read_only` | **Nei** by default. Trenger eksplisitt **cross-org grant** fra `tenant_owner` eller `org_admin`. | Tilsvarende — eksplisitt grant kreves. |

**Hovedprinsipp:** Selv om dataene ligger delt i bunn (kunder, fraud), er **synlighet alltid grant-basert**. En operator i Royal-Tan-fronten ser ikke automatisk en kunde som handlet i et annet selskaps front, selv om systemet vet at det er samme person — med mindre vedkommende har fått eksplisitt cross-org-tilgang.

**Aggregat opp:** Tenant-owner ser rapporter på tvers av alle orgs (totalomsetning, totale kunder, fraud-trender). Org-admin ser sin org pluss cross-org kunde/fraud. Operatorer ser kun det de er gitt grant til.

### Konfigurering av cross-org sharing

`tenant_owner` administrerer en `tenant_data_sharing_policy`-tabell:

```
domain         | sharing_mode  | scope_orgs       | requires_consent
---------------|---------------|------------------|------------------
customers      | always-shared | all              | false   (innebygget krav)
fraud_signals  | always-shared | all              | false   (innebygget krav)
products       | shared        | [Ditt Selskap, X]   | false
inventory      | shared        | [Ditt Selskap, X]   | true (begge orgs må godta)
marketing_segments | per-grant | -                | -
accounting     | isolated      | -                | -
```

Dette gjør at `tenant_owner` kan si "Ditt Selskap og fremtidig søsterselskap deler produktkatalog og lager", uten å åpne alt på en gang.

---

## 3. Tilgangsstyring

### Roller

| Rolle | Scope | Hva de kan |
|---|---|---|
| `platform_super_admin` | Globalt (på tvers av tenanter) | Kun deg (`andre@hefnerholdings.com`). Ser alt, kan opprette/slette tenanter, kan logge inn som hvem som helst (med audit). |
| `tenant_owner` | Én tenant | Eier av en SaaS-konto. Ser alle orgs i tenanten. Kan opprette orgs, brands, fronter. Setter `tenant_data_sharing_policy`. Inviterer brukere. |
| `org_admin` | Én org | Administrerer ett selskap, alle dets fronter. **Får automatisk cross-org synlighet på kunder + fraud** (toppnivå-tilgang per selskap). Annen cross-org-data kun det `tenant_owner` har åpnet. |
| `brand_admin` | Ett eller flere brands i samme org | Administrerer brands (sortiment, pris, brand-tokens). |
| `front_admin` | Én eller flere fronter | Administrerer spesifikke butikker/sider. Ser kunder/fraud bare innen sin egen org by default. |
| `operator` | Én eller flere fronter | Daglig drift (ordre, kunder, lager) — ikke struktur-endringer. |
| `read_only` | Konfigurerbart | Kun lesing, til revisor/regnskap. |

### Tilgangsmodell

- Brukere får **eksplisitt grant** pr `(org, brand?, front?, rolle)`. Ingen automatisk tilgang til alle butikker.
- En bruker kan ha forskjellige roller i forskjellige fronter (operator i én butikk, read_only i en annen).
- **Cross-org tilgang** er en separat permission: `cross_org_view:customers`, `cross_org_view:fraud`, `cross_org_view:inventory` osv. Tildeles av `tenant_owner` eller relevant `org_admin`.
- `org_admin` har `cross_org_view:customers` og `cross_org_view:fraud` automatisk. Andre roller får det kun ved eksplisitt grant.
- Audit-logg på alle grant/revoke + alle "logg inn som"-handlinger + alle cross-org datatilgang (hvem så hvilke kunder fra hvilken annen org når).

### Bootstrap

- Ved første oppstart opprettes du som `platform_super_admin` (e-post `andre@hefnerholdings.com`, lest fra `PLATFORM_SUPER_ADMIN_EMAIL`).
- Hefner Holdings opprettes som første tenant, med deg som `tenant_owner`.
- Ditt Produkt og Ditt Selskap migreres inn som orgs under Hefner Holdings.

---

## 4. Data-isolasjon (to modeller)

### Modell A — Row-level (default for SaaS)

- Én delt Postgres.
- Alle tabeller får `tenant_id` (NOT NULL).
- Postgres Row-Level Security (RLS) policy: hver query må ha `tenant_id` i `WHERE`.
- Application-lag setter `SET LOCAL app.tenant_id = '...'` per request.
- **Fordel:** billig, raskt å onboarde nye SaaS-kunder.
- **Ulempe:** noe risiko for konfigurasjonsfeil. Krever disiplin.

### Modell B — Dedicated DB (premium / store kunder)

- Egen Postgres pr tenant.
- Samme schema, ingen `tenant_id`-kolonne (siden hele DB er tenant).
- Connection-routing pr request basert på subdomene.
- **Fordel:** hard isolasjon, lett backup/restore pr kunde.
- **Ulempe:** dyrere, mer drift.

**Hybrid:** Hefner Holdings = dedicated DB. SaaS-kunder starter i shared (modell A); kan oppgraderes til dedicated.

---

## 5. SaaS-leveransen

Hva en SaaS-kunde får når de kjøper MatrixCORE:

- **Egen tenant** — opprettet av deg som `platform_super_admin`.
- **Egen subdomain** — `acme.matrixcore.app` (eller eget custom domain).
- **Tom plattform** — ingen Ditt Produkt/Ditt Selskap, ingen produkter, ingen kunder.
- **Plattform-default-tema** — nøytralt; deres brands legges på selv.
- **Egne secrets** — Stripe, Vipps, Klarna, Resend osv. settes av tenant_owner i admin (lagres med tenant-prefix).
- **Egne integrasjons-tilkoblinger** — WooCommerce, Tripletex osv. kobles på pr tenant.
- **Felles kodebase** — vi pusher oppdateringer til plattformen; alle tenanter får samme versjon (med feature-flags pr tenant).

Hva de **ikke** får:
- Tilgang til våre kundedata, ordre, fraud-signaler eller AI-prompts (utover plattform-defaults).
- Mulighet til å se eller koble seg til andre tenanters fronter.

---

## 6. Konsekvenser for eksisterende kode

### Database-skjema
- Ny tabell `tenants` (id, slug, domain, plan, status, owner_user_id).
- Ny tabell `organizations` (id, tenant_id, name, juridisk-info).
- Ny tabell `brands` (id, organization_id, name, brand_tokens).
- Eksisterende `fronts`: legg til **`organization_id` FK** (front eies av org, ikke brand) + valgfri `primary_brand_id` (visuell hoved-identitet).
- **Ny tabell `front_brand_assortment`** (front_id, brand_id, status, included_categories[], excluded_product_ids[]) — styrer hvilke brands en front får selge produkter fra.
- `products`: får `brand_id` FK (eier-brand). `tenant_id` + `organization_id` utledes via brand.
- **Ny tabell `cross_org_wholesale_agreements`** (seller_org_id, buyer_org_id, brand_id, terms, valid_from, valid_to) — for når et selskap selger en annens produkter.
- Alle transaksjons-tabeller (`orders`, `customers`, `articles`, `ad_campaigns`, ...): legg til `tenant_id` (NOT NULL, indexed). `organization_id` der det gir mening.
- Permissions-tabeller: `user_tenant_roles`, `user_org_roles`, `user_brand_roles`, `user_front_roles`, **`user_cross_org_grants`** (user_id, permission, scope_orgs[]).
- **Ny tabell `tenant_data_sharing_policy`** (tenant_id, domain, sharing_mode, scope_orgs[], requires_consent).
- **Ny tabell `cross_org_access_log`** — hver gang en ikke-tenant-owner-bruker leser data fra en annen org enn sin primære, logges (user_id, source_org, target_org, resource_type, resource_id, timestamp). For sporing og personvern.
- `audit_logs` får `tenant_id` + `acting_as_user_id` (for "logg inn som").

### Backend
- Middleware som resolver `tenant_id` fra subdomain/host (samme måte som `fronts.domain` resolves i dag).
- Alle queries går gjennom et `tenantScope`-lag som setter RLS-context.
- Permissions-sjekk på alle mutasjons-ruter (`requirePermission(action, scope)`).
- Connector-credentials (Stripe-key, etc.) hentes pr tenant + org.

### Frontend
- Tenant-velger i toppen for `platform_super_admin` (ser én tenant av gangen).
- Org-velger for `tenant_owner` (ser én org av gangen, eller "alle" for aggregat).
- Front-velger for `org_admin` (eksisterer allerede — utvides).
- Permissions-aware navigasjon (skjul lenker brukeren ikke har tilgang til).

### Migrering av eksisterende data
- `Ditt Selskap AS` opprettes som **organization** under Hefner Holdings tenant.
- `Ditt Selskap` og `Ditt Produkt` opprettes som to **brands** under Ditt Selskap-orgen.
- Eksisterende fronter får `organization_id = Ditt Selskap AS` og `primary_brand_id` satt:
  - `royal-tan-no` → primary_brand: Ditt Produkt, sortiment: [Ditt Produkt]
  - `vita-pura-no` → primary_brand: Ditt Selskap, sortiment: [Ditt Selskap, Ditt Produkt]
- Eksisterende produkter får `brand_id` satt basert på dagens front-tilhørighet.
- `front_brand_assortment`-rader genereres ut fra hvilke produkter hver front allerede viser.
- Ingen kode-endringer i selve storefront-prosjektene.

---

## 7. Migrasjons-veikart (foreslått, ikke implementert)

| Fase | Mål | Avhengigheter |
|---|---|---|
| **0. Multi-tenant fundament** | `tenants`/`organizations`/`brands`-tabeller, RLS aktivert, middleware på plass. Default-tenant = "Hefner Holdings", default-org = "Internal", default-brand = "Ditt Produkt" så eksisterende data består. | Ingen |
| **1. Permissions-system** | Roller, grants, "logg inn som", audit. Bootstrap superadmin fra env. | Fase 0 |
| **2. Plattform-tema** | Skille MatrixCORE-skall fra Ditt Produkt-gull. Brand-tokens flyttet til front-config. | Ingen (parallell med 0) |
| **3. Ditt Produkt/Ditt Selskap som likeverdige fronter** | Ingen hardkodede slugs. Storefront-binær slug-agnostisk. | Fase 2 |
| **4. Tom-tilstand-rydding** | Opprydningsplanen fra forrige dokument, kjørt pr tenant. | Fase 0–3 |
| **5. SaaS-onboarding** | Wizard for å opprette ny tenant. Subdomene-routing. Billing-integrasjon. | Fase 0–4 |
| **6. Tenant-isolasjon på connector-nivå** | Stripe/Vipps/Resend-credentials lagres pr tenant, ikke i én delt env. | Fase 1 |
| **7. SaaS-go-live** | Første eksterne kunde. | Alt over. |

---

## 8. Åpne valg som må avklares

1. **Subdomene vs custom domain for SaaS-kunder:** `acme.matrixcore.app` ut av boksen, custom domain som tilvalg?
2. **Data-isolasjons-modell:** Start med RLS shared-DB for alle (inkl. oss), eller dedicated DB for Hefner Holdings fra dag én?
3. ~~**Brand-laget:** Trenger vi `brands` som eget nivå?~~ **Bekreftet ja.**
4. **SaaS-prising:** Per tenant flat, per front, per ordre, eller hybrid? (Påvirker billing-modulen.)
5. **Plattform-navn utad:** "MatrixCORE" mot SaaS-kunder, eller skal det hvit-merkes så hver kunde ser sitt eget navn?
6. ~~**Cross-org delt fraud:** Skal Hefner Holdings ha det på (default)?~~ **Bekreftet ja** — kunder og fraud deles alltid på tenant-nivå (innebygget). Synlighet er fortsatt grant-basert.
7. **Cross-brand sortiment-default:** Når en ny front opprettes, skal sortimentet være tomt (admin må eksplisitt velge brands), eller automatisk inkludere `primary_brand`?
8. **Wholesale-avtaler mellom orgs:** Skal vi bygge dette nå (krever ekstra UI + accounting-flyt) eller utsette til faktisk behov oppstår?
