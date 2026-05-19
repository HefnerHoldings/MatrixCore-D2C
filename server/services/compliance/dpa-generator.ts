// Task #2865 — Per-tenant DPA-generator.
//
// Renderer en samlet databehandleravtale for én tenant ved å slå sammen
// alle aktive provider-DPA-er med tenant-detaljer (juridisk navn, org-nr,
// data-residency-region, kontakt). Auto-genereres ved tenant-onboarding
// (kall `ensureTenantDpaDocument`) og kan re-rendres når som helst fra
// admin (Compliance-skjermen). Resultatet lagres som markdown så den kan
// vises i admin og lastes ned uten ekstra rendering-pipeline.

import { db } from "../../db";
import { dpaTemplates, dpaAcceptances, tenants, organizations } from "@shared/schema";
import { and, desc, eq } from "drizzle-orm";
import { getTenantResidency } from "./residency";

export interface RenderedDpa {
  tenantId: string;
  generatedAt: string;
  region: string;
  markdown: string;
  providerCount: number;
}

export async function renderTenantDpa(tenantId: string): Promise<RenderedDpa> {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant) throw new Error(`tenant_not_found:${tenantId}`);
  const orgRows = await db
    .select()
    .from(organizations)
    .where(eq(organizations.tenantId, tenantId))
    .limit(5);
  const region = await getTenantResidency(tenantId);

  // Hent alle distinkte aktive DPA-er (én per provider, høyeste versjon).
  const allTemplates = await db
    .select()
    .from(dpaTemplates)
    .where(eq(dpaTemplates.isActive, true))
    .orderBy(desc(dpaTemplates.version));
  const latestByProvider = new Map<string, typeof allTemplates[number]>();
  for (const t of allTemplates) {
    if (!latestByProvider.has(t.provider)) latestByProvider.set(t.provider, t);
  }

  // Hent signaturer for denne tenanten for å markere status pr. provider.
  const accs = await db
    .select()
    .from(dpaAcceptances)
    .where(eq(dpaAcceptances.tenantId, tenantId));
  const accByTemplate = new Map(accs.map((a) => [a.templateId, a]));

  const lines: string[] = [];
  lines.push(`# Databehandleravtale — ${tenant.name}`);
  lines.push("");
  lines.push(`Generert: ${new Date().toISOString()}`);
  lines.push(`Tenant-id: \`${tenant.id}\``);
  if (orgRows.length > 0) {
    lines.push("");
    lines.push(`## Behandlings-ansvarlig`);
    for (const o of orgRows) {
      lines.push(`- ${o.legalName ?? o.name}${o.orgNumber ? ` (org. nr. ${o.orgNumber})` : ""}`);
    }
  }
  lines.push("");
  lines.push(`## Data-residency`);
  lines.push(`Tenantens PII lagres i region **${region}**.`);
  lines.push("");
  lines.push(`## Databehandler`);
  lines.push(`MatrixCORE (Hefner Holdings) er databehandler for tenanten og leverer e-handels- og innholdsplattform som SaaS.`);
  lines.push("");
  lines.push(`## Under-databehandlere`);
  lines.push("");
  lines.push("Følgende leverandører brukes som under-databehandlere. Hver enkelt avtale gjelder uavhengig av om tenanten faktisk har aktivert integrasjonen.");
  lines.push("");

  const providers = Array.from(latestByProvider.values()).sort((a, b) => a.provider.localeCompare(b.provider));
  for (const tpl of providers) {
    const sig = accByTemplate.get(tpl.id);
    const status = sig ? `Signert ${new Date(sig.acceptedAt).toISOString().slice(0, 10)} av ${sig.acceptedByName ?? sig.acceptedByEmail ?? "ukjent"}` : "Ikke signert";
    lines.push(`### ${tpl.title}`);
    lines.push(`- Leverandør: \`${tpl.provider}\` (v${tpl.version})`);
    lines.push(`- Region: ${tpl.dataRegion}`);
    lines.push(`- Status for ${tenant.name}: **${status}**`);
    const subs = Array.isArray(tpl.subprocessors) ? tpl.subprocessors as Array<{ name: string; country: string; purpose: string }> : [];
    if (subs.length > 0) {
      for (const s of subs) lines.push(`  - ${s.name} (${s.country}) — ${s.purpose}`);
    }
    lines.push("");
    lines.push(tpl.bodyMd);
    lines.push("");
  }

  lines.push("---");
  lines.push("");
  lines.push(`*Denne avtalen er auto-generert. Send inn nye signaturer fra MatrixCORE → Compliance.*`);

  return {
    tenantId,
    generatedAt: new Date().toISOString(),
    region,
    markdown: lines.join("\n"),
    providerCount: providers.length,
  };
}

// Lagrer rendret DPA-markdown i privat object-storage under
// `compliance/dpa/{tenantId}.md` (samme bucket som DSR-eksportene
// bruker via `PRIVATE_OBJECT_DIR`). Idempotent — overskriver samme key.
// Returnerer `objectPath` som kan signed-URL-es via samme helper som
// DSR-eksport, eller `null` i dev/test uten konfigurert storage.
export async function persistTenantDpaDocument(
  tenantId: string,
  doc: RenderedDpa,
): Promise<{ objectPath: string | null }> {
  const dir = process.env.PRIVATE_OBJECT_DIR;
  if (!dir) return { objectPath: null };
  try {
    const { objectStorageClient } = await import("../../replit_integrations/object_storage");
    const objectKey = `compliance/dpa/${tenantId}.md`;
    const fullPath = `${dir.endsWith("/") ? dir : dir + "/"}${objectKey}`;
    const trimmed = fullPath.startsWith("/") ? fullPath.slice(1) : fullPath;
    const slash = trimmed.indexOf("/");
    const bucket = objectStorageClient.bucket(trimmed.slice(0, slash));
    const file = bucket.file(trimmed.slice(slash + 1));
    await file.save(Buffer.from(doc.markdown, "utf8"), {
      contentType: "text/markdown; charset=utf-8",
      resumable: false,
      metadata: {
        cacheControl: "private, max-age=0",
        metadata: {
          source: "dpa_generator",
          tenantId,
          providerCount: String(doc.providerCount),
          generatedAt: doc.generatedAt,
        },
      },
    });
    return { objectPath: `/objects/${objectKey}` };
  } catch {
    return { objectPath: null };
  }
}

// Idempotent — kalt fra tenant-onboarding (multi-tenant-bootstrap).
// Rendrer DPA og persister i privat object-storage.
export async function ensureTenantDpaDocument(
  tenantId: string,
): Promise<RenderedDpa & { objectPath: string | null }> {
  const doc = await renderTenantDpa(tenantId);
  const { objectPath } = await persistTenantDpaDocument(tenantId, doc);
  return { ...doc, objectPath };
}
