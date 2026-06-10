# MatrixCore-hub migrert til ekte data

## What & Why
Migrer hele MatrixCore-huben (grå accent `#94A3B8`) fra hardkodet mock til ekte data.
MatrixCore er det sentrale kontrollpanelet — Start, Global søk, Varsler, Aktivitet,
AI-assistent, Org-profil, Sikkerhet og Innstillinger. Det er det første brukeren ser
når de logger inn, og det må reflektere ekte tilstand.

## Done looks like
- **MatrixCorePanel (Start)** drevet av:
  - `/api/admin/system/stats` (fra N1) — varsler ulest, audit-events 24t,
    automatiseringer aktive.
  - Cross-hub KPI-strip: omsetning i dag (nettbutikk), publisert i dag (innhold),
    aktive kampanjer (marked), kilde-helse (koblinger).
  - Aktivitets-strøm fra `/api/admin/activity-stream`.
- **Hjem-sider**:
  - GlobalSok — kobles til eksisterende søk-endepunkt (ordre, kunder, artikler).
  - Varsler — `/api/notifications` listing.
  - AktivitetsStrøm — fullversjon av activity-stream med filter.
- **AI-sider**:
  - AiAssistent — chat mot eksisterende command-chat eller chat.ts endepunkt.
  - RapportBygger (MatrixCore-versjon) — listing av rapport-typer + bygging.
  - Automatiseringer + AutomatiseringsBygger — autopilot-rules listing + form.
- **Org-sider**:
  - Org-profil — last fra admin-settings eller portal-data.
  - DomenerLokaler — domener fra eksisterende konfigurasjon.
  - FakturaAbo — fakturahistorikk + abo-status (best-effort med disclaimer hvis ikke
    aktivert).
  - SSO/MFA + Team & roller — admin-users listing + role-system.
- **Sikkerhet-sider**:
  - AiPolicies — AI-policy-konfigurasjon listing.
  - AuditLogg — paginert audit-log fra audit-tabellen.
- **System**:
  - Innstillinger — admin-settings form med ekte verdier.
- Strikt fail-loud, a11y-mønster, kun tillatt Unicode + bokmål, grå accent bevart.

## Out of scope
- Endelig flytting til hovedappen (N7).
- Implementering av nye RBAC-funksjoner (kun visning av eksisterende roller).
- Endring av eksisterende admin-settings-skjema (kun les og vis).

## Steps
1. **Migrer MatrixCorePanel (Start)** — bytt mock med system-stats + cross-hub KPIer +
   activity-stream.
2. **Migrer Hjem-sider** — GlobalSok, Varsler, AktivitetsStrøm.
3. **Migrer AI-sider** — AiAssistent (chat), RapportBygger, Automatiseringer +
   AutomatiseringsBygger.
4. **Migrer Org-sider** — Org-profil, DomenerLokaler, FakturaAbo, SSO/MFA, Team &
   roller.
5. **Migrer Sikkerhet + System** — AiPolicies, AuditLogg, Innstillinger.
6. **Verifisér** — bekreft at varsler-badge i shell viser ekte ulest-antall, og at
   audit-log paginerer mot ekte data.

## Relevant files
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MatrixCorePanel.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MatrixCorePanelTilgangNektet.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/GlobalSok.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Aktivitet.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AiAssistent.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Automatiseringer.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AutomatiseringsBygger.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AuditLogg.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AiPolicies.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Innstillinger.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/FakturaAbo.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/DomenerLokaler.tsx`
- `artifacts/mockup-sandbox/src/hooks/useAdminApi.ts`
- `server/routes/admin-settings.ts`
- `server/routes/admin-users.ts`
- `server/routes/notifications.ts`
- `server/routes/autopilot.ts`
- `server/routes/chat.ts`
