// Task #2248 — Månedlig generering + utsending av plattform-faktura.
//
// Kjøres som del av runDailyTasks; idempotent via UNIQUE
// (tenant_id, period_start, period_end). Etter at en NY faktura er laget,
// varsler vi mottakerne i `site_settings.invoiceRecipients` (type=Faktura).

import { logger } from "../logger";
import {
  createInvoiceForPeriod,
  previousMonthRange,
  ensurePlatformBillingTables,
  markInvoiceNotified,
  recordInvoiceEvent,
  listKnownTenantIds,
} from "../services/platform-billing";
import { resolveFrontBrand } from "../services/front-brand";
import { db } from "../db";
import { siteSettings } from "@shared/schema/system";
import { eq } from "drizzle-orm";

const TAG = "PlatformBillingMonthly";

export interface MonthlyInvoiceRunResult {
  ranAt: string;
  skipped?: "out_of_window";
  tenants: Array<{
    tenantId: string;
    invoiceNumber: string;
    totalOre: number;
    created: boolean;
    notified: number;
    error?: string;
  }>;
}

interface InvoiceRecipient {
  name: string;
  email: string;
  type: "Faktura" | "Kvittering";
  enabled: boolean;
}

async function loadInvoiceRecipients(): Promise<InvoiceRecipient[]> {
  try {
    const [row] = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, "invoiceRecipients"))
      .limit(1);
    if (!row?.value) return [];
    const raw = typeof row.value === "string" ? row.value : JSON.stringify(row.value);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r: InvoiceRecipient) =>
      r && typeof r.email === "string" && r.email.includes("@") && r.enabled !== false && r.type === "Faktura",
    );
  } catch (err) {
    logger.warn(TAG, "Klarte ikke lese invoiceRecipients", { err: String(err) });
    return [];
  }
}

async function notifyRecipients(
  invoiceNumber: string,
  totalOre: number,
  kid: string | null,
  invoiceId: string,
): Promise<number> {
  const recipients = await loadInvoiceRecipients();
  if (recipients.length === 0) {
    await recordInvoiceEvent(invoiceId, "notify_skipped", "Ingen aktive faktura-mottakere konfigurert");
    return 0;
  }
  const brand = await resolveFrontBrand();
  const totalKr = (totalOre / 100).toLocaleString("nb-NO", { style: "currency", currency: "NOK" });
  const subject = `${brand.brandName} — Plattform-faktura ${invoiceNumber}`;
  const text = `Hei,\n\nNy plattform-faktura er klar:\n\n  Faktura:  ${invoiceNumber}\n  Beløp:    ${totalKr}\n  KID:      ${kid ?? "—"}\n\nÅpne admin → Faktura & abonnement for detaljer.\n\nMvh\n${brand.brandName}\n${brand.brandUrl}`;
  let sent = 0;
  try {
    const { sendGenericEmail } = await import("../email");
    for (const r of recipients) {
      try {
        const result = await sendGenericEmail({
          to: r.email,
          subject,
          text,
        });
        if (result.ok) sent++;
        else logger.warn(TAG, `Sending feilet for ${r.email}`, { error: result.error });
      } catch (err) {
        logger.warn(TAG, `Sending kastet for ${r.email}`, { err: String(err) });
      }
    }
  } catch (err) {
    logger.warn(TAG, "Klarte ikke laste e-post-modul", { err: String(err) });
  }
  if (sent > 0) {
    await markInvoiceNotified(invoiceId, recipients.slice(0, sent).map((r) => r.email));
  }
  return sent;
}

export async function processPlatformBillingMonthly(now: Date = new Date()): Promise<MonthlyInvoiceRunResult> {
  await ensurePlatformBillingTables();
  const dayOfMonth = now.getUTCDate();
  if (dayOfMonth > 3) {
    return { ranAt: now.toISOString(), skipped: "out_of_window", tenants: [] };
  }
  const { start, end } = previousMonthRange(now);
  const tenantIds = await listKnownTenantIds();
  const tenants: MonthlyInvoiceRunResult["tenants"] = [];
  for (const tenantId of tenantIds) {
    try {
      const result = await createInvoiceForPeriod(start, end, { now, tenantId });
      let notified = 0;
      if (result.created) {
        notified = await notifyRecipients(
          result.invoice.invoiceNumber,
          Number(result.invoice.totalOre),
          result.invoice.kid,
          result.invoice.id,
        );
      } else {
        logger.info(TAG, `Faktura ${result.invoice.invoiceNumber} (tenant=${tenantId}) allerede laget — hopper over.`);
      }
      tenants.push({
        tenantId,
        invoiceNumber: result.invoice.invoiceNumber,
        totalOre: Number(result.invoice.totalOre),
        created: result.created,
        notified,
      });
    } catch (err) {
      logger.error(TAG, `Klarte ikke generere månedlig plattform-faktura for tenant=${tenantId}`, { err: String(err) });
      tenants.push({
        tenantId,
        invoiceNumber: "",
        totalOre: 0,
        created: false,
        notified: 0,
        error: String(err),
      });
    }
  }
  return { ranAt: now.toISOString(), tenants };
}
