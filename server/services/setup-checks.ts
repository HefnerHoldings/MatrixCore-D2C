// Task #783 — Server-side verifisering av "krever oppsett"-nøkler.
//
// Hver toggle kan deklarere `requiresSetupKeys` (f.eks.
// `loyalty.program_configured`). Dette modulet er "the source of truth"
// for hvilke krav som faktisk er oppfylt, slik at admin ikke kan lyve
// på en bryter ved å sende inn `satisfiedSetupKeys: [...]` selv. Klienten
// kan fortsatt sende inn ekstra nøkler, men serveren unionerer alltid
// med disse maskinverifiserte resultatene.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

interface SetupChecks {
  /** Returnerer settet av faktisk-oppfylte setup-nøkler. */
  resolveSatisfied(): Promise<Set<string>>;
}

const checks: Record<string, () => Promise<boolean>> = {
  // Lojalitetsprogram må være konfigurert (minst én rad i `loyalty_programs`).
  "loyalty.program_configured": async () => {
    try {
      const r = await db.execute(sql`SELECT 1 FROM loyalty_programs LIMIT 1`);
      const rows = (r as unknown as { rows?: unknown[]; length?: number });
      const len = rows.rows?.length ?? rows.length ?? 0;
      return len > 0;
    } catch {
      return false;
    }
  },
  // Partner-portalen må ha en konfig-rad. Vi sjekker en mild proxy: at
  // det finnes minst én front med `partner_portal`-flagg på i front-feature-flags.
  "partner.portal_configured": async () => {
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
  // MCP-klienter krever signerings-nøkkel-env.
  "mcp.signing_key": async () => {
    return Boolean(process.env.MCP_SIGNING_KEY ?? process.env.MCP_TOKEN);
  },
};

export const setupChecks: SetupChecks = {
  async resolveSatisfied() {
    const out = new Set<string>();
    for (const [key, fn] of Object.entries(checks)) {
      try {
        if (await fn()) out.add(key);
      } catch (err) {
        logger.warn("SetupChecks", "verifisering feilet", { key, error: String(err) });
      }
    }
    return out;
  },
};
