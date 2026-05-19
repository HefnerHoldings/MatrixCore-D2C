// Task #2755 — DPA (Data Processing Agreement) håndtering.
//
// Seed-er en kjent liste over DPA-maler for integrasjonene MatrixCORE
// bruker pr. i dag (Stripe, Resend, Twilio, Anthropic, OpenAI, Vipps,
// Klarna, PostNord, Bring, Tripletex, TikTok, WooCommerce). Hver mal er
// kort — den henviser til leverandørens offentlige DPA og slår fast hva
// MatrixCORE behandler på vegne av tenanten.
//
// `requireDpaAcceptance(tenantId, provider)` brukes av connector-aktive-
// rings-flytene: kaster `DpaMissingError` hvis tenanten ikke har en
// gyldig acceptance for siste aktive versjon.

import { db } from "../../db";
import { dpaTemplates, dpaAcceptances } from "@shared/schema";
import { and, desc, eq } from "drizzle-orm";
import { logger } from "../../logger";

const TAG = "ComplianceDpa";

export class DpaMissingError extends Error {
  constructor(public provider: string, public templateVersion: number) {
    super(`DPA acceptance required for provider=${provider} v${templateVersion}`);
    this.name = "DpaMissingError";
  }
}

interface SeedTemplate {
  provider: string;
  title: string;
  bodyMd: string;
  dataRegion: "EU" | "US" | "global";
  subprocessors: Array<{ name: string; country: string; purpose: string }>;
}

const SEED_TEMPLATES: SeedTemplate[] = [
  {
    provider: "stripe",
    title: "Databehandleravtale — Stripe Payments",
    dataRegion: "global",
    subprocessors: [{ name: "Stripe Payments Europe Ltd", country: "IE", purpose: "Betalingsbehandling" }],
    bodyMd: `MatrixCORE bruker Stripe som under-databehandler for kortbetalinger. Stripes egen DPA gjelder mellom Tenant og Stripe direkte. MatrixCORE lagrer kun en payment-intent-referanse og kortets BIN/last4 — aldri full PAN. Henvisning: https://stripe.com/legal/dpa`,
  },
  {
    provider: "vipps",
    title: "Databehandleravtale — Vipps MobilePay",
    dataRegion: "EU",
    subprocessors: [{ name: "Vipps MobilePay AS", country: "NO", purpose: "Betalingsbehandling" }],
    bodyMd: `Vipps prosesserer betalingsdata for tenant i Norge/EU. MatrixCORE lagrer kun ordre-referanse og status. Vipps' DPA-vedlegg gjelder direkte mellom Tenant og Vipps.`,
  },
  {
    provider: "klarna",
    title: "Databehandleravtale — Klarna",
    dataRegion: "EU",
    subprocessors: [{ name: "Klarna Bank AB", country: "SE", purpose: "Betalingsbehandling + kredittsjekk" }],
    bodyMd: `Klarna er selvstendig behandlings-ansvarlig for kredittsjekk. MatrixCORE deler kun ordrelinjer og kunde-identifikator. Henvisning til Klarnas DPA gjelder.`,
  },
  {
    provider: "resend",
    title: "Databehandleravtale — Resend (e-post)",
    dataRegion: "US",
    subprocessors: [{ name: "Resend Inc", country: "US", purpose: "Transaksjonell e-post" }],
    bodyMd: `Resend leverer transaksjonell e-post på vegne av tenant. SCC + Resend DPA dekker EU→US-overføringen. MatrixCORE sender kun mottaker-e-post, navn og bestilte mal-variabler.`,
  },
  {
    provider: "twilio",
    title: "Databehandleravtale — Twilio (SMS)",
    dataRegion: "global",
    subprocessors: [{ name: "Twilio Ireland Ltd", country: "IE", purpose: "SMS-utsendelse" }],
    bodyMd: `Twilio leverer SMS-verifisering og varsler. EU-region brukes for nordiske mottakere. MatrixCORE sender kun mottakers telefonnummer og meldingstekst.`,
  },
  {
    provider: "anthropic",
    title: "Databehandleravtale — Anthropic (Claude)",
    dataRegion: "US",
    subprocessors: [{ name: "Anthropic PBC", country: "US", purpose: "LLM-inferens (AI-innhold)" }],
    bodyMd: `MatrixCORE sender prompt + utvalgt kontekst til Claude. PII-skrubbing skjer før call. SCC + Anthropic Zero-Retention-policy aktivert.`,
  },
  {
    provider: "openai",
    title: "Databehandleravtale — OpenAI (GPT-4o)",
    dataRegion: "US",
    subprocessors: [{ name: "OpenAI LLC", country: "US", purpose: "LLM-inferens" }],
    bodyMd: `MatrixCORE bruker OpenAI for utvalgte AI-funksjoner. SCC + OpenAI API-DPA dekker overføring. Zero-data-retention aktivert.`,
  },
  {
    provider: "postnord",
    title: "Databehandleravtale — PostNord",
    dataRegion: "EU",
    subprocessors: [{ name: "PostNord AB", country: "SE", purpose: "Pakkelevering" }],
    bodyMd: `PostNord mottar mottakers navn, adresse og telefon for levering. EU-region.`,
  },
  {
    provider: "bring",
    title: "Databehandleravtale — Bring",
    dataRegion: "EU",
    subprocessors: [{ name: "Bring AS", country: "NO", purpose: "Pakkelevering" }],
    bodyMd: `Bring mottar mottakers navn, adresse og telefon for levering.`,
  },
  {
    provider: "tripletex",
    title: "Databehandleravtale — Tripletex (regnskap)",
    dataRegion: "EU",
    subprocessors: [{ name: "Tripletex AS", country: "NO", purpose: "Regnskap" }],
    bodyMd: `Tripletex mottar fakturalinjer og kunde-data for bokføring. Norsk hosting.`,
  },
  {
    provider: "tiktok",
    title: "Databehandleravtale — TikTok Ads",
    dataRegion: "global",
    subprocessors: [{ name: "TikTok Information Technologies UK Ltd", country: "GB/IE", purpose: "Annonsering + CAPI" }],
    bodyMd: `TikTok mottar hashede kunde-identifikatorer for konvertering-events (CAPI). Bruker eu-region for nordiske kunder. Henvisning til TikTok DPA.`,
  },
  {
    provider: "woocommerce",
    title: "Databehandleravtale — WooCommerce-integrasjon",
    dataRegion: "global",
    subprocessors: [{ name: "Tenant-kontrollert WooCommerce-host", country: "Tenant-avhengig", purpose: "E-handel" }],
    bodyMd: `Tenant er selv eier av WooCommerce-instansen. MatrixCORE synker produkter/ordrer via tenantens egne API-nøkler. Ingen ekstern under-databehandler.`,
  },
];

let seeded = false;

export async function seedDpaTemplates(): Promise<void> {
  if (seeded) return;
  try {
    for (const tpl of SEED_TEMPLATES) {
      const [existing] = await db.select().from(dpaTemplates).where(
        and(eq(dpaTemplates.provider, tpl.provider), eq(dpaTemplates.isActive, true)),
      ).orderBy(desc(dpaTemplates.version)).limit(1);
      if (existing) continue;
      await db.insert(dpaTemplates).values({
        provider: tpl.provider,
        title: tpl.title,
        version: 1,
        bodyMd: tpl.bodyMd,
        subprocessors: tpl.subprocessors,
        dataRegion: tpl.dataRegion,
        isActive: true,
        createdBy: "system:seed",
      });
    }
    seeded = true;
    logger.info(TAG, "DPA templates seeded");
  } catch (err) {
    logger.error(TAG, "seedDpaTemplates failed", { error: String(err) });
  }
}

export async function listActiveTemplates(): Promise<Array<{
  id: string; provider: string; title: string; version: number;
  dataRegion: string; effectiveAt: Date; subprocessors: unknown;
  bodyMd: string;
}>> {
  const rows = await db.select().from(dpaTemplates).where(eq(dpaTemplates.isActive, true)).orderBy(dpaTemplates.provider);
  return rows.map((r) => ({
    id: r.id,
    provider: r.provider,
    title: r.title,
    version: r.version,
    dataRegion: r.dataRegion,
    effectiveAt: r.effectiveAt,
    subprocessors: r.subprocessors,
    bodyMd: r.bodyMd,
  }));
}

export async function getActiveTemplateForProvider(provider: string) {
  const [row] = await db.select().from(dpaTemplates).where(
    and(eq(dpaTemplates.provider, provider), eq(dpaTemplates.isActive, true)),
  ).orderBy(desc(dpaTemplates.version)).limit(1);
  return row ?? null;
}

export async function listAcceptancesForTenant(tenantId: string) {
  return db.select().from(dpaAcceptances).where(eq(dpaAcceptances.tenantId, tenantId));
}

export async function acceptDpa(input: {
  tenantId: string; templateId: string;
  acceptedByUserId?: string; acceptedByName?: string;
  acceptedByEmail?: string; acceptedByRole?: string;
  ip?: string; userAgent?: string;
}): Promise<{ id: string; alreadyAccepted: boolean }> {
  const [tpl] = await db.select().from(dpaTemplates).where(eq(dpaTemplates.id, input.templateId)).limit(1);
  if (!tpl) throw new Error("template_not_found");
  const [existing] = await db.select().from(dpaAcceptances).where(and(
    eq(dpaAcceptances.tenantId, input.tenantId),
    eq(dpaAcceptances.templateId, input.templateId),
  )).limit(1);
  if (existing) return { id: existing.id, alreadyAccepted: true };
  const [row] = await db.insert(dpaAcceptances).values({
    tenantId: input.tenantId,
    templateId: input.templateId,
    provider: tpl.provider,
    templateVersion: tpl.version,
    templateTitle: tpl.title,
    acceptedByUserId: input.acceptedByUserId,
    acceptedByName: input.acceptedByName,
    acceptedByEmail: input.acceptedByEmail,
    acceptedByRole: input.acceptedByRole,
    ip: input.ip,
    userAgent: input.userAgent,
  }).returning();
  return { id: row.id, alreadyAccepted: false };
}

// Task #2780 — In-memory ring buffer over connector-aktiveringer som ble
// blokkert fordi tenanten ikke har signert DPA-en. Brukes av Compliance-
// skjermen for å vise hvilke flyter som sist ble stoppet, så admin kan
// dypelinkje rett til riktig signering. Pr. tenant, maks N rader.
interface BlockedActivation {
  tenantId: string;
  provider: string;
  templateVersion: number;
  flow: string;          // f.eks. "install", "activate", "test"
  connectorId?: string;
  connectorKind?: string;
  blockedAt: string;     // ISO
  actorUserId?: string | null;
}
const BLOCKED_MAX_PER_TENANT = 20;
const blockedByTenant = new Map<string, BlockedActivation[]>();

export function recordBlockedActivation(input: Omit<BlockedActivation, "blockedAt"> & { blockedAt?: string }): void {
  const entry: BlockedActivation = {
    ...input,
    blockedAt: input.blockedAt ?? new Date().toISOString(),
  };
  const list = blockedByTenant.get(input.tenantId) ?? [];
  list.unshift(entry);
  if (list.length > BLOCKED_MAX_PER_TENANT) list.length = BLOCKED_MAX_PER_TENANT;
  blockedByTenant.set(input.tenantId, list);
}

export function listRecentBlockedActivations(tenantId: string): BlockedActivation[] {
  return blockedByTenant.get(tenantId)?.slice() ?? [];
}

/**
 * Sjekker at tenanten har akseptert siste aktive versjon av DPA-en for
 * en gitt provider. Kaster `DpaMissingError` hvis ikke. Brukes ved
 * connector-aktivering.
 */
export async function requireDpaAcceptance(tenantId: string, provider: string): Promise<void> {
  const tpl = await getActiveTemplateForProvider(provider);
  if (!tpl) return; // ingen mal definert → ingen krav (loggføres)
  const [acc] = await db.select().from(dpaAcceptances).where(and(
    eq(dpaAcceptances.tenantId, tenantId),
    eq(dpaAcceptances.templateId, tpl.id),
  )).limit(1);
  if (!acc) {
    throw new DpaMissingError(provider, tpl.version);
  }
}
