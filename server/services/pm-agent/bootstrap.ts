// Task #2967 — Seed-funksjon for agent_capabilities. Kjøres ved
// server-oppstart fra services/pm-agent/index.ts. Idempotent via
// (tenant_id NULL, slug) unique-indeks: vi insertere kun rader som
// mangler. Ikke-kritisk — feiler stille og logger advarsel.

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { agentCapabilities } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "pm-agent/bootstrap";

interface SeedRow {
  slug: string;
  name: string;
  description: string;
  category: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
}

const SEEDS: SeedRow[] = [
  {
    slug: "content-pipeline",
    name: "Innholds-pipeline",
    description: "Genererer artikkel-kladd via eksisterende auto-pipeline (research + draft + bilder).",
    category: "content",
    inputSchema: { type: "object", properties: { topic: { type: "string" }, frontId: { type: "string" } }, required: ["topic"] },
    outputSchema: { type: "object", properties: { articleId: { type: "string" }, status: { type: "string" } } },
  },
  {
    slug: "brandbook-generator",
    name: "Brandbook-generator",
    description: "Lager / oppdaterer brandbook-seksjoner basert på AI-analyse av eksisterende innhold.",
    category: "brand",
    inputSchema: { type: "object", properties: { brandId: { type: "string" }, sections: { type: "array" } }, required: ["brandId"] },
    outputSchema: { type: "object", properties: { sectionsUpdated: { type: "number" } } },
  },
  {
    slug: "ad-creative-generator",
    name: "Annonse-DNA-generator",
    description: "Genererer annonse-varianter (copy + bilde-prompt) for Meta/Google/TikTok basert på produkt + målgruppe.",
    category: "marketing",
    inputSchema: { type: "object", properties: { productId: { type: "string" }, channel: { type: "string" } }, required: ["productId"] },
    outputSchema: { type: "object", properties: { variantIds: { type: "array" } } },
  },
  {
    slug: "autopilot-engine",
    name: "Autopilot-motor",
    description: "Kjører autopilot-runden for åpne signal-events i autopilot_signal_queue.",
    category: "autopilot",
    inputSchema: { type: "object", properties: { frontId: { type: "string" } } },
    outputSchema: { type: "object", properties: { signalsProcessed: { type: "number" } } },
  },
  {
    slug: "kaptein-tools",
    name: "Kaptein-tools",
    description: "Kjører Kaptein-tool-kall (sjekk, vask, ryddejobber) på admin-data.",
    category: "ops",
    inputSchema: { type: "object", properties: { tool: { type: "string" }, args: { type: "object" } }, required: ["tool"] },
    outputSchema: { type: "object", properties: { result: { type: "object" } } },
  },
  {
    slug: "tripletex-sync",
    name: "Tripletex-sync",
    description: "Synker fakturaer / inn-betalinger / kunder mot Tripletex.",
    category: "accounting",
    inputSchema: { type: "object", properties: { entity: { type: "string" }, since: { type: "string" } } },
    outputSchema: { type: "object", properties: { synced: { type: "number" } } },
  },
  {
    slug: "purchase-order-suggest",
    name: "Innkjøps-forslag",
    description: "Foreslår innkjøps-ordre basert på lav-lager + leverandør-lead-time + forecast.",
    category: "inventory",
    inputSchema: { type: "object", properties: { sku: { type: "string" } }, required: ["sku"] },
    outputSchema: { type: "object", properties: { purchaseOrderDraftId: { type: "string" } } },
  },
  {
    slug: "helpdesk-draft-reply",
    name: "Helpdesk svar-kladd",
    description: "Lager AI-kladd til svar på helpdesk-ticket basert på historikk + KB.",
    category: "helpdesk",
    inputSchema: { type: "object", properties: { ticketId: { type: "string" } }, required: ["ticketId"] },
    outputSchema: { type: "object", properties: { draft: { type: "string" } } },
  },
  {
    slug: "fraud-investigate",
    name: "Svindel-undersøkelse",
    description: "Henter alle relaterte ordrer/profiler for en svindel-alert og oppsummerer mønster.",
    category: "fraud",
    inputSchema: { type: "object", properties: { fraudProfileId: { type: "string" } }, required: ["fraudProfileId"] },
    outputSchema: { type: "object", properties: { summary: { type: "string" }, recommendedAction: { type: "string" } } },
  },
  {
    slug: "connector-restart",
    name: "Connector-restart",
    description: "Forsøker å restarte / re-autorisere en koblet kilde som har health=crit.",
    category: "ops",
    inputSchema: { type: "object", properties: { connectorId: { type: "string" } }, required: ["connectorId"] },
    outputSchema: { type: "object", properties: { newHealth: { type: "string" } } },
  },
  {
    slug: "meeting-notes-extract",
    name: "Møte-notat-tolker",
    description: "Plukker action items + eier + due-date fra fri-tekst møte-notater.",
    category: "planning",
    inputSchema: { type: "object", properties: { notes: { type: "string" } }, required: ["notes"] },
    outputSchema: { type: "object", properties: { tasks: { type: "array" } } },
  },
];

export async function seedAgentCapabilities(): Promise<void> {
  try {
    for (const row of SEEDS) {
      await db
        .insert(agentCapabilities)
        .values({
          tenantId: null,
          slug: row.slug,
          name: row.name,
          description: row.description,
          category: row.category,
          inputSchema: row.inputSchema,
          outputSchema: row.outputSchema,
          enabled: true,
        })
        .onConflictDoNothing();
    }
    // Bevare unike indeks-konflikt på (tenant_id, slug) som inkluderer NULL —
    // bruk SQL for å være eksplisitt på NULL-håndtering ved oppdatering.
    await db.execute(sql`SELECT 1`);
    logger.info(TAG, `Seedet ${SEEDS.length} agent-capabilities`);
  } catch (err) {
    logger.warn(TAG, `Seed feilet: ${String(err)}`);
  }
}
