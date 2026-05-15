# MatrixCORE — multi-tenant arkitektur

MatrixCORE er en plattform. Royal Tan, Vita Pura og fremtidige sider er bare innhold på den. Plattformen skal:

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
    └── Front             ← en side (storefront, blogg, landing) eies av en org
                            (frontens visuelle profil kan låne fra ett primær-brand,
                            men frontens sortiment kan plukke fra flere brands)
```

**Front eies av org, ikke av brand** — fordi en butikk (front) kan selge produkter fra flere brands. Et brand kan likevel ha sine egne dedikerte fronter (f.eks. brand-flagskip-butikk).

### Presentasjon (mange-til-mange)

```
Front  ◄──── front_brand_assortment ────►  Brand
                                              │
                                              └─► Product
```

- En **front** kan inkludere produkter fra ett eller flere brands den har tilgang til.
- Et **produkt** kan vises i flere fronter (Royal Tan-solkrem selges i Royal Tan-flagskip + Vita Pura-helsebutikk + en kampanje-landing).
- Tilgangsregelen: en front kan kun plukke fra brands som tilhører **samme org**. (Cross-org sortiment krever eksplisitt avtale — se §2.)

**Konkret eksempel — Hefner Holdings tenant:**

```
Tenant: Hefner Holdings
└── Org: Vita Pura AS                              (selskap)
    │
    ├── Brands eid av orgen:
    │   ├── Brand: Vita Pura     ← produkter: helsekost, vitaminer
    │   └── Brand: Royal Tan     ← produkter: solkrem, beta-karoten-kapsler
    │
    └── Fronter eid av orgen (med sortiment fra ett eller flere brands):
        ├── Front: vita-pura-no              [Vita Pura + Royal Tan]   multi-brand butikk
        ├── Front: royal-tan-no              [Royal Tan]               brand-flagskip
        ├── Front: royal-tan-landing-sol     [Royal Tan]               kampanje
        ├── Front: royal-tan-landing-vinter  [Royal Tan]               kampanje
        ├── Front: royal-tan-blog            [Royal Tan]               innhold
        └── Front: vita-pura-blog            [Vita Pura + Royal Tan]   innhold
```

**Fremtid — flere selskaper:**

```
Tenant: Hefner Holdings
├── Org: Vita Pura AS
│   ├── Brands: Vita Pura, Royal Tan, ...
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
- Cross-org sortiment (f.eks. Vita Pura-front skal selge Brand A-produkter) krever eksplisitt **wholesale-avtale** registrert på tenant-nivå (se §2).

**SaaS-eksempel — annen kunde:**

```
Tenant: Acme Corp
└── Org: Acme Stores
    └── Brand: Acme
        └── Front: acme-shop
```

Acme Corp ser ingenting til Hefner Holdings. Forskjellige databaser eller row-level isolation (se §4).

---

## 2. Datadeling — opp, ikke på kryss

| Nivå | Data deles? |
|---|---|
| Mellom tenanter | **Aldri**. Hard isolasjon. |
| Mellom orgs i samme tenant | **Bare på tenant-nivå** (aggregat hos owner). Orgs ser ikke hverandre. |
| Mellom fronter i samme org | **Ja** — delt kundegraf og fraud-signaler (samme juridiske selskap = samme kunde). |
| Mellom fronter som deler brand-sortiment | **Ja for produkt/lager** — produktet er eid av ett brand, og lagerbeholdning er sentral pr brand. Hvilke fronter som får selge bestemmes pr `front_brand_assortment`-rad. |
| Mellom brands i samme org | **Selektivt** — kunder/fraud deles automatisk; produkter/lager forblir eid av sitt brand. En front kan blande sortimenter, men eierskap (royalty, IP, kostpris) følger brand. |
| Cross-org sortiment | **Bare via wholesale-avtale** — registrert som rad i `cross_org_wholesale_agreements` (selger-org, kjøper-org, brand, betingelser). Audit-spor på alt salg. |

**Aggregat opp:** Tenant-owner kan se rapport på tvers av alle orgs (totalomsetning, totalkostnad, totale kunder). Men en org-bruker ser bare sin egen org.

**Cross-org fraud:** Kan eventuelt aktiveres som **opt-in tenant-policy** ("del svindel-signaler mellom mine egne selskaper") — men aldri default.

---

## 3. Tilgangsstyring

### Roller

| Rolle | Scope | Hva de kan |
|---|---|---|
| `platform_super_admin` | Globalt (på tvers av tenanter) | Kun deg (`andre@hefnerholdings.com`). Ser alt, kan opprette/slette tenanter, kan logge inn som hvem som helst (med audit). |
| `tenant_owner` | Én tenant | Eier av en SaaS-konto. Ser alle orgs i tenanten. Kan opprette orgs, brands, fronter. Inviterer brukere. |
| `org_admin` | Én org | Administrerer ett selskap, alle dets fronter. |
| `front_admin` | Én eller flere fronter | Administrerer spesifikke butikker/sider. |
| `operator` | Én eller flere fronter | Daglig drift (ordre, kunder, lager) — ikke struktur-endringer. |
| `read_only` | Konfigurerbart | Kun lesing, til revisor/regnskap. |

### Tilgangsmodell

- Brukere får **eksplisitt grant** pr `(org, front, rolle)`. Ingen automatisk tilgang til alle butikker.
- En bruker kan ha forskjellige roller i forskjellige fronter (operator i én butikk, read_only i en annen).
- Audit-logg på alle grant/revoke + alle "logg inn som"-handlinger.

### Bootstrap

- Ved første oppstart opprettes du som `platform_super_admin` (e-post `andre@hefnerholdings.com`, lest fra `PLATFORM_SUPER_ADMIN_EMAIL`).
- Hefner Holdings opprettes som første tenant, med deg som `tenant_owner`.
- Royal Tan og Vita Pura migreres inn som orgs under Hefner Holdings.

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
- **Tom plattform** — ingen Royal Tan/Vita Pura, ingen produkter, ingen kunder.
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
- Permissions-tabeller: `user_tenant_roles`, `user_org_roles`, `user_brand_roles`, `user_front_roles`.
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
- `Vita Pura AS` opprettes som **organization** under Hefner Holdings tenant.
- `Vita Pura` og `Royal Tan` opprettes som to **brands** under Vita Pura-orgen.
- Eksisterende fronter får `organization_id = Vita Pura AS` og `primary_brand_id` satt:
  - `royal-tan-no` → primary_brand: Royal Tan, sortiment: [Royal Tan]
  - `vita-pura-no` → primary_brand: Vita Pura, sortiment: [Vita Pura, Royal Tan]
- Eksisterende produkter får `brand_id` satt basert på dagens front-tilhørighet.
- `front_brand_assortment`-rader genereres ut fra hvilke produkter hver front allerede viser.
- Ingen kode-endringer i selve storefront-prosjektene.

---

## 7. Migrasjons-veikart (foreslått, ikke implementert)

| Fase | Mål | Avhengigheter |
|---|---|---|
| **0. Multi-tenant fundament** | `tenants`/`organizations`/`brands`-tabeller, RLS aktivert, middleware på plass. Default-tenant = "Hefner Holdings", default-org = "Internal", default-brand = "Royal Tan" så eksisterende data består. | Ingen |
| **1. Permissions-system** | Roller, grants, "logg inn som", audit. Bootstrap superadmin fra env. | Fase 0 |
| **2. Plattform-tema** | Skille MatrixCORE-skall fra Royal Tan-gull. Brand-tokens flyttet til front-config. | Ingen (parallell med 0) |
| **3. Royal Tan/Vita Pura som likeverdige fronter** | Ingen hardkodede slugs. Storefront-binær slug-agnostisk. | Fase 2 |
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
6. **Cross-org delt fraud:** Skal Hefner Holdings ha det på (default) for å stoppe svindlere som hopper mellom våre selskaper?
7. **Cross-brand sortiment-default:** Når en ny front opprettes, skal sortimentet være tomt (admin må eksplisitt velge brands), eller automatisk inkludere `primary_brand`?
8. **Wholesale-avtaler mellom orgs:** Skal vi bygge dette nå (krever ekstra UI + accounting-flyt) eller utsette til faktisk behov oppstår?
