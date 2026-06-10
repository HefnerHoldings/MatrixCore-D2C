# Selvbetjent veiviser for ny front

## What & Why
Å sette opp en ny front krever i dag at en utvikler kjører `cp -R artifacts/storefront-template artifacts/storefront-<slug>`, oppdaterer env-vars, oppretter en Replit-deployment og setter DNS-records manuelt. Mesteparten kan automatiseres når storefront-bundlen er slug-agnostisk (avhengig av runtime-config-tasken). Vi lager en veiviser i admin som tar operatøren gjennom alle stegene, kaller DNS-provisjoneren og SSL-workeren, og genererer en ferdig deploy-snippet å lime inn.

## Done looks like
- "Ny front"-knapp i Multi-front → Fronter åpner en 5-stegs wizard: grunninfo → branding → features → domener/DNS → deploy-instruks
- Steg "Domener/DNS": når operatøren legger inn et domene, kaller admin `dnsProvisioner.provisionPartnerSubdomain` automatisk og viser status (`created` / `exists` / `mismatch` / `failed`) + nødvendige A/CNAME-records hvis `noop`-provider
- Steg "SSL": admin viser sanntids-status fra `ssl_issuance_worker` (`pending` → `verifying` → `active` / `failed`) med "Prøv igjen"-knapp
- Steg "Deploy": wizarden genererer en ferdig kopierbar `bash`-snippet for storefront-deploy med riktig `STOREFRONT_FRONT_SLUG`, `STOREFRONT_ADMIN_BASE_URL` og `STOREFRONT_DIST_DIR`. Lenker til Replit deploy-pane med pre-fylte env-vars hvis mulig.
- Steg "Røyk-test": admin kaller selv `GET /api/storefront/v1/capabilities` med `X-Front-Slug` og viser features-blokken — operatør ser at fronten er live før wizarden lukkes.
- Wizarden persisterer halvferdige fronter — kan lukkes og åpnes igjen via "Fortsett oppsett"-knapp på fronten i lista.

## Out of scope
- Automatisk Replit-deployment-creation (ingen API-tilgang til deployment-targets — vi genererer instruks i stedet)
- Custom theme-bygger (separat task)
- Migrering av eksisterende fronter til wizard-flyten

## Steps
1. **Wizard-shell** — ny side `/admin/multi-front/ny` med 5-stegs progress-bar, lagrer state i `fronts.provisioning_progress` jsonb-feltet (allerede definert i schema).
2. **Steg 1-3 (info, branding, features)** — gjenbruk eksisterende admin-skjemaer for `fronts`-create og `front_feature_flags`-skriving. Lagre etter hvert steg.
3. **Steg 4 DNS+SSL** — kall eksisterende `dns-provisioner.ts` og lytt på `fronts.ssl_status`-endringer (poll hvert 3. sek). Vis records-tabell hvis provider er `noop`.
4. **Steg 5 Deploy-snippet** — generer bash-blokken server-side basert på fronten + system_settings for `STOREFRONT_ADMIN_BASE_URL`. Kopier-knapp + nedlasting som `.env`-fil.
5. **Røyk-test-knapp** — server-endpoint `POST /api/admin/fronts/:id/smoke-test` kaller intern `/api/storefront/v1/capabilities` med slugen og returnerer features.
6. **Persistens** — list-siden viser fronter i `provisioning_progress` med "Fortsett"-knapp som åpner wizarden på siste steg.

## Relevant files
- `shared/schema/fronts.ts:378-443,408-410`
- `server/services/front-provisioning.ts`
- `server/services/dns-provisioner.ts`
- `server/services/ssl-issuance-worker.ts`
- `server/routes/storefront-v1.ts:200-300`
- `client/src/pages/admin/_shell/` (multi-front-flatene)
- `docs/architecture/03-setup-wizard.md`
