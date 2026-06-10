# WaaS Hosting Engine - Teknisk Spesifikasjon

**Modul**: WaaS Provisioning & Server Reselling  
**Versjon**: 1.0  
**Mål**: Automatisere prosessen med å bestille ("spinne opp") og videreselge skyløsninger for leietakere, og holde orden på marginer.

## Arkitektur

Modulen bygger på `tenant_hosting_contracts` (Drizzle-schema) for å lagre den finansielle kontrakten mellom plattformen og tenanter, og adaptere for sky-API-er.

1. **`tenant_hosting_contracts`**: Ligger i `shared/schema/tenant-hosting.ts`. Sporer innkjøpspris (`costPriceMilli`) vs utsalgspris (`retailPriceMilli`).
2. **Adaptere**: Finnes i `server/services/provisioning/`. Her ligger plattform-spesifikke API-kall (f.eks. `hetzner.ts`) som snakker med skyleverandøren via deres API.

## Livssyklus (The Loop)

```mermaid
graph TD
    A[Tenant klikker 'Start Server' i WaasBuilder] --> B[API kaller HetznerProvisioner.provisionServer]
    B --> C[Oppretter VPS via Hetzner Cloud API]
    C --> D[Lagrer IP, credentials og kontrakts-pris i DB]
    D --> E[Kjører cloud-init script for Docker + Nginx]
    E --> F[Server er Online og Tenant faktureres månedlig]
```

## Margins & Økonomi
Penger lagres alltid i **milli-øre** eller **øre** for å unngå flyttalls-problematikk, da WaaS kan fakturere med svært høy presisjon (f.eks. per minutt). MatrixCore pluss-margin kalkuleres basert på valgt abonnementspakke (basic, pro, enterprise).
