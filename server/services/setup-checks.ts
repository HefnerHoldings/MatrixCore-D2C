// Task #783 — Server-side verifisering av "krever oppsett"-nøkler.
//
// Hver toggle kan deklarere `requiresSetupKeys` (f.eks.
// `loyalty.program_configured`). Dette modulet er "the source of truth"
// for hvilke krav som faktisk er oppfylt, slik at admin ikke kan lyve
// på en bryter ved å sende inn `satisfiedSetupKeys: [...]` selv. Klienten
// kan fortsatt sende inn ekstra nøkler, men serveren unionerer alltid
// med disse maskinverifiserte resultatene.
//
// Task #1074 — Hver setup-nøkkel har nå også et menneskelig label og
// en setup-href slik at admin-UI-en kan vise en klikkbar lenke til
// oppsett-siden som mangler (i stedet for bare en kryptisk feilmelding
// fra serveren etter at PUT er avvist).
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

interface SetupChecks {
  /** Returnerer settet av faktisk-oppfylte setup-nøkler. */
  resolveSatisfied(): Promise<Set<string>>;
  /** Returnerer status for ALLE kjente nøkler — brukt av admin-UI-en. */
  listStatus(): Promise<SetupKeyStatus[]>;
}

export interface SetupKeyStatus {
  key: string;
  label: string;
  setupHref: string | null;
  satisfied: boolean;
}

interface SetupCheckMeta {
  label: string;
  setupHref: string | null;
  check: () => Promise<boolean>;
}

const checks: Record<string, SetupCheckMeta> = {
  // Lojalitetsprogram må være konfigurert (minst én rad i `loyalty_programs`).
  "loyalty.program_configured": {
    label: "Lojalitetsprogram konfigurert",
    setupHref: "/admin/nettbutikk/loyal",
    check: async () => {
      try {
        const r = await db.execute(sql`SELECT 1 FROM loyalty_programs LIMIT 1`);
        const rows = (r as unknown as { rows?: unknown[]; length?: number });
        const len = rows.rows?.length ?? rows.length ?? 0;
        return len > 0;
      } catch {
        return false;
      }
    },
  },
  // Partner-portalen må ha en konfig-rad. Vi sjekker en mild proxy: at
  // det finnes minst én front med `partner_portal`-flagg på i front-feature-flags.
  "partner.portal_configured": {
    label: "Partner-portal konfigurert",
    setupHref: "/admin/marked/funksjoner-per-front",
    check: async () => {
      try {
        const r = await db.execute(
          sql`SELECT 1 FROM front_feature_flags WHERE feature_key = 'partner_portal' AND enabled = true LIMIT 1`,
        );
        const rows = (r as unknown as { rows?: unknown[]; length?: number });
        const len = rows.rows?.length ?? rows.length ?? 0;
        return len > 0;
      } catch {
        return false;
      }
    },
  },
  // MCP-klienter krever signerings-nøkkel-env.
  "mcp.signing_key": {
    label: "MCP signerings-nøkkel satt",
    setupHref: "/admin/matrixcore/mcp-klienter",
    check: async () => {
      return Boolean(process.env.MCP_SIGNING_KEY ?? process.env.MCP_TOKEN);
    },
  },
  // Klarna-API-nøkler for BNPL-konfigurasjon per front.
  "klarna.api_keys": {
    label: "Klarna API-nøkler satt",
    setupHref: "/admin/koblinger/klarna",
    check: async () => {
      return Boolean(process.env.KLARNA_API_KEY ?? process.env.KLARNA_USERNAME);
    },
  },
};

export const setupChecks: SetupChecks = {
  async resolveSatisfied() {
    const out = new Set<string>();
    for (const [key, meta] of Object.entries(checks)) {
      try {
        if (await meta.check()) out.add(key);
      } catch (err) {
        logger.warn("SetupChecks", "verifisering feilet", { key, error: String(err) });
      }
    }
    return out;
  },
  async listStatus() {
    const satisfied = await setupChecks.resolveSatisfied();
    return Object.entries(checks).map(([key, meta]) => ({
      key,
      label: meta.label,
      setupHref: meta.setupHref,
      satisfied: satisfied.has(key),
    }));
  },
};

/**
 * Task #811 — Sentral helper som returnerer hvilke setup-krav som faktisk
 * er oppfylt på serversiden. Brukes av `applyToggleUpdates`/`applyPreset`
 * (og rutene foran dem) slik at admin aldri kan "lyve på" en bryter ved
 * å sende inn `satisfiedSetupKeys` selv. Alle kjente nøkler verifiseres
 * mot ekte konfig (env, DB, connector-installasjoner).
 */
export async function getSatisfiedSetupKeys(): Promise<Set<string>> {
  return setupChecks.resolveSatisfied();
}
