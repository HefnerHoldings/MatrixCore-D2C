// Task #2498 — årlig batch-utstedelse av norske skattefradrag-kvitteringer.
//
// Norge: §6-50 krever at frivillige organisasjoner rapporterer gaver til
// Skatteetaten årlig (frist 1. februar for forrige år). Vi kjører en
// idempotent jobb som:
//
//   1. No-op'er utenfor januar (Europe/Oslo).
//   2. Henter alle tenants med `settings.nonProfit = true`.
//   3. For hver tenant: finner unike donorer (customerId) med
//      confirmed + tax-deductible donasjoner i forrige år, og kaller
//      `issueTaxReceiptForCustomer` (idempotent via unique-index).
//   4. Bygger Skatteetaten-XML for tenant og logger til console + audit.
//      Selve innsendingen er manuell i MVP — admin kan laste ned XML
//      fra UI-en.
//
// Idempotens: `issueTaxReceiptForCustomer` returnerer
// already_issued ved gjenkjøring, så vi kan trygt kalle hver dag i
// januar uten dobbel-utstedelse.

import { logger } from "../logger";
import * as membershipStore from "../storage/membership";
import {
  issueTaxReceiptForCustomer,
  buildSkatteetatenXmlExport,
} from "../services/membership/donor";

// Hent Oslo-lokal år/måned. Vi bruker Intl med en-CA (gir ISO-format
// "YYYY-MM-DD") så vi unngår TZ-confusion. UTC-baserte beregninger er
// FEIL ved nyttår — kl 00:30 1. jan Oslo er det fortsatt 31. des UTC,
// så `getUTCFullYear() - 1` ville returnert 2-år-tilbake i stedet for
// fjoråret. Code-review blocker.
function osloDateParts(now: Date = new Date()): { year: number; month: string; dayKey: string } {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Oslo",
    year: "numeric", month: "2-digit", day: "2-digit",
  });
  const parts = fmt.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const year = parseInt(get("year"), 10);
  const month = get("month");
  const day = get("day");
  return { year, month, dayKey: `${year}-${month}-${day}` };
}

let lastRunDay = "";

export async function processAnnualTaxReceiptsJob(now: Date = new Date()): Promise<{
  ran: boolean;
  reason?: string;
  tenantsProcessed?: number;
  receiptsIssued?: number;
}> {
  const { year: osloYear, month: osloMonth, dayKey } = osloDateParts(now);
  if (osloMonth !== "01") {
    return { ran: false, reason: "outside_january_window" };
  }
  // Én kjøring per kalenderdag (Oslo-tid) er rikelig — jobben er
  // idempotent, men vi sparer DB-trafikk.
  if (dayKey === lastRunDay) {
    return { ran: false, reason: "already_ran_today" };
  }

  const targetYear = osloYear - 1; // Forrige inntekstår, Oslo-lokal.
  const tenants = await membershipStore.listNonProfitTenants();
  let tenantsProcessed = 0;
  let receiptsIssued = 0;

  for (const tenant of tenants) {
    try {
      const settings = (tenant.settings ?? {}) as Record<string, unknown>;
      const orgNumber = typeof settings.orgNumber === "string" ? settings.orgNumber : null;
      if (!orgNumber) {
        logger.warn("MembershipTaxReceipts", "tenant mangler orgNumber, hopper over",
          { tenantId: tenant.id });
        continue;
      }

      const donors = await membershipStore.listDonorsWithConfirmedDonationsInYear(tenant.id, targetYear);
      let issuedForTenant = 0;
      for (const donor of donors) {
        try {
          const res = await issueTaxReceiptForCustomer({
            tenantId: tenant.id,
            customerId: donor.customerId,
            recipientName: donor.donorName ?? "Anonym giver",
            recipientEmail: donor.donorEmail,
            year: targetYear,
          });
          if (res.issued) issuedForTenant++;
        } catch (err) {
          logger.warn("MembershipTaxReceipts", "issue feilet for donor", {
            tenantId: tenant.id, customerId: donor.customerId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      // Bygg XML-snapshot for tenant — logges men sendes ikke automatisk.
      // Admin laster ned via /api/admin/membership/donor/skatteetaten-export.
      const receipts = await membershipStore.listTaxReceipts(tenant.id, targetYear);
      const xml = buildSkatteetatenXmlExport({
        tenantId: tenant.id,
        organizationNumber: orgNumber,
        year: targetYear,
        receipts: receipts.map((r) => ({
          recipientName: r.recipientName,
          totalAmountOre: r.totalAmountOre,
          receiptNumber: r.receiptNumber,
        })),
      });
      // Persistert snapshot — slik at admin senere kan laste ned akkurat
      // den XML-en som ble produsert av denne kjøringen.
      const artifact = await membershipStore.saveTaxReportArtifact({
        tenantId: tenant.id,
        year: targetYear,
        receiptCount: receipts.length,
        totalAmountOre: receipts.reduce((s, r) => s + (r.totalAmountOre ?? 0), 0),
        source: "scheduler",
        xml,
      });
      logger.info("MembershipTaxReceipts", "tenant ferdig", {
        tenantId: tenant.id, year: targetYear,
        donors: donors.length, issuedForTenant, totalReceipts: receipts.length,
        xmlBytes: xml.length, artifactId: artifact.id,
      });
      tenantsProcessed++;
      receiptsIssued += issuedForTenant;
    } catch (err) {
      logger.error("MembershipTaxReceipts", "tenant prosessering feilet", {
        tenantId: tenant.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  lastRunDay = dayKey;
  return { ran: true, tenantsProcessed, receiptsIssued };
}
