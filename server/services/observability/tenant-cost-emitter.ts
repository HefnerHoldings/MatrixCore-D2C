// Task #2866 — Unified per-tenant cost-emitter.
//
// Skriver én rad i `tenant_cost_events` pr. kostbar handling. Best-
// effort: kaster ALDRI feil videre — observability skal aldri blokkere
// kritisk vei. Brukes av AI cost-tracker, e-post-dispatcher, SMS-sender,
// object-storage-uploads og storefront-API-middleware.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import {
  tenantCostEvents,
  TENANT_COST_UNIT_PRICE_ORE,
  type InsertTenantCostEvent,
  type TenantCostCategory,
} from "@shared/schema";
import { logger } from "../../logger";

const TAG = "TenantCostEmitter";

// USD → NOK kurs brukt for AI-kost. Vi unngår å spørre ECB-tabellen pr.
// event (best-effort + hot-path). Operatører kan justere via env.
const USD_TO_NOK_RATE = Number(process.env.TENANT_COST_USD_TO_NOK ?? "10.5");

export interface RecordTenantCostInput {
  tenantId?: string | null;
  organizationId?: string | null;
  frontId?: string | null;
  category: TenantCostCategory;
  subCategory?: string | null;
  quantity?: number;
  unit?: string;
  // Hvis caller allerede vet kost (eks. AI), bruk den. Ellers regner vi.
  amountOre?: number | null;
  costUsd?: number | null;
  refType?: string | null;
  refId?: string | null;
  metadata?: Record<string, unknown> | null;
  occurredAt?: Date;
}

function computeAmountOre(input: RecordTenantCostInput): number {
  if (typeof input.amountOre === "number") return Math.max(0, Math.round(input.amountOre));
  if (typeof input.costUsd === "number") {
    return Math.max(0, Math.round(input.costUsd * USD_TO_NOK_RATE * 100));
  }
  const qty = Math.max(0, input.quantity ?? 0);
  switch (input.category) {
    case "email":
    case "sms": {
      const unit = TENANT_COST_UNIT_PRICE_ORE[input.category];
      return Math.round(qty * unit);
    }
    case "storage": {
      // qty = bytes. Pris: 0.5 øre / MB / måned-ekvivalent. Vi lagrer
      // hver upload som engangs-kost basert på MB (operatør kan dele
      // ut over tid hvis ønskelig).
      const mb = qty / (1024 * 1024);
      return Math.max(1, Math.round(mb * 0.5));
    }
    case "api": {
      // Task #2866 — API-kost beregnes IKKE pr. event, men aggregert
      // ved rollup-tid (CEIL(SUM(quantity)/1000.0) pr. dag) for å
      // bevare 100% volum-troskap. Vi lagrer derfor amount_ore=0 i
      // events-tabellen og lar rollup-SQL-en regne ut beløpet.
      return 0;
    }
    case "bandwidth": {
      // qty = bytes. 50 øre pr. GB.
      const gb = qty / (1024 * 1024 * 1024);
      return Math.max(0, Math.round(gb * 50));
    }
    default:
      return 0;
  }
}

// Task #2866 — Hjelper for object-storage-uploads. Henter file-size fra
// GCS-metadata og emitter både `storage` (bytes) og `bandwidth` (bytes
// for selve upload-trafikken). Kalles fra `trySetObjectEntityAclPolicy`
// når caller har tenant-kontekst. Best-effort: feiler aldri kall-stedet.
// Task #2866 — Helper som tar et /objects/-path og henter faktisk
// filstørrelse fra GCS metadata før vi emitter cost-event. Brukes i
// submit-handlers (review/return/video-review) hvor klienten har
// fullført PUT-en og refererer til et eksisterende objekt. Idempotent
// via (tenantId, refType='object_upload_confirmed', refId=objectPath):
// hopper over hvis vi allerede har skrevet kost for samme objekt.
export async function recordObjectStorageCostByPathBestEffort(input: {
  tenantId: string | null | undefined;
  organizationId?: string | null;
  frontId?: string | null;
  objectPath: string;
  refType?: string | null;
  subCategory?: string | null;
}): Promise<void> {
  if (!input.tenantId || !input.objectPath || !input.objectPath.startsWith("/objects/")) return;
  try {
    const refType = input.refType ?? "object_upload_confirmed";
    const refId = input.objectPath;
    const existsRow = await db.execute<{ exists: boolean }>(sql`
      SELECT EXISTS (
        SELECT 1 FROM tenant_cost_events
        WHERE tenant_id = ${input.tenantId}
          AND ref_type = ${refType}
          AND ref_id = ${refId}
      ) AS exists
    `);
    if (existsRow.rows[0]?.exists) return;

    const { ObjectStorageService } = await import(
      "../../replit_integrations/object_storage/objectStorage"
    );
    const svc = new ObjectStorageService();
    const file = await svc.getObjectEntityFile(input.objectPath);
    const [meta] = await file.getMetadata();
    const sizeRaw = (meta as { size?: string | number }).size;
    const sizeBytes = typeof sizeRaw === "string" ? Number(sizeRaw) : Number(sizeRaw ?? 0);
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return;
    await recordTenantCost({
      tenantId: input.tenantId,
      organizationId: input.organizationId ?? null,
      frontId: input.frontId ?? null,
      category: "storage",
      subCategory: input.subCategory ?? "object_upload",
      quantity: sizeBytes,
      unit: "bytes",
      refType,
      refId,
    });
  } catch (err) {
    logger.warn(TAG, "recordObjectStorageCostByPath failed", {
      objectPath: input.objectPath,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function recordObjectUploadCostBestEffort(input: {
  tenantId: string | null | undefined;
  organizationId?: string | null;
  frontId?: string | null;
  fileSizeBytes: number;
  refType?: string | null;
  refId?: string | null;
  subCategory?: string | null;
}): Promise<void> {
  if (!input.tenantId || !Number.isFinite(input.fileSizeBytes) || input.fileSizeBytes <= 0) return;
  await recordTenantCost({
    tenantId: input.tenantId,
    organizationId: input.organizationId ?? null,
    frontId: input.frontId ?? null,
    category: "storage",
    subCategory: input.subCategory ?? "object_upload",
    quantity: input.fileSizeBytes,
    unit: "bytes",
    refType: input.refType ?? null,
    refId: input.refId ?? null,
  });
}

export async function recordTenantCost(input: RecordTenantCostInput): Promise<void> {
  try {
    if (!input.tenantId) {
      // Ikke logg som warn — mange systemer kjører fortsatt
      // uattribuert. Vi skipper bare skrivingen.
      return;
    }
    const amountOre = computeAmountOre(input);
    const row: InsertTenantCostEvent = {
      tenantId: input.tenantId,
      organizationId: input.organizationId ?? null,
      frontId: input.frontId ?? null,
      category: input.category,
      subCategory: input.subCategory ?? null,
      quantity: input.quantity ?? 0,
      unit: input.unit ?? "count",
      amountOre,
      currency: "NOK",
      refType: input.refType ?? null,
      refId: input.refId ?? null,
      metadata: (input.metadata as InsertTenantCostEvent["metadata"]) ?? null,
      occurredAt: input.occurredAt ?? new Date(),
    };
    await db.insert(tenantCostEvents).values(row);
  } catch (err) {
    logger.warn(TAG, "recordTenantCost failed", {
      category: input.category,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
